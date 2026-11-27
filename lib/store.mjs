import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export class AppError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export const fail = (condition, message, status = 400) => { if (condition) throw new AppError(message, status); };
export function peak(intervals) {
  const events = intervals.flatMap(x => [[x.start, 1], [x.end, -1]]).sort((a,b) => a[0]-b[0] || a[1]-b[1]);
  let count = 0, maximum = 0;
  for (const [,delta] of events) { count += delta; maximum = Math.max(maximum, count); }
  return maximum;
}

const schema = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../db/schema.sql'), 'utf8');
const numbered = sql => { let n = 0; return sql.replace(/\?/g, () => `$${++n}`); };
const WRITER_LOCK = 7371;
// An interview occupies whole 30-minute slots: 11:00-11:45 blocks 11:00-12:00.
// These SQL expressions give the occupied window (start rounded down, end rounded up).
export const SLOT_MS = 1800000;
const OCC_START = `(start/${SLOT_MS})*${SLOT_MS}`;
const OCC_END = `(("end"+${SLOT_MS - 1})/${SLOT_MS})*${SLOT_MS}`;
const occupiedStart = ms => Math.floor(ms / SLOT_MS) * SLOT_MS;
const occupiedEnd = ms => Math.ceil(ms / SLOT_MS) * SLOT_MS;

// Production / hosted: a real PostgreSQL server (for example Supabase) through `pg`.
async function openPostgres(url) {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(20, Number); // BIGINT -> number (all values here are safe integers)
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  const runner = client => async (sql, params = []) => (await client.query(numbered(sql), params)).rows;
  return {
    query: runner(pool),
    exec: sql => pool.query(sql),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // Serialises writers, replacing SQLite's BEGIN IMMEDIATE, so capacity checks cannot race.
        await client.query('SELECT pg_advisory_xact_lock($1)', [WRITER_LOCK]);
        const value = await fn(runner(client));
        await client.query('COMMIT');
        return value;
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch {}
        throw error;
      } finally { client.release(); }
    },
    close: () => pool.end()
  };
}

// Local development, demo and tests: PGlite, an in-process PostgreSQL (dev dependency).
async function openLocal(location) {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite(location === ':memory:' ? undefined : location, { parsers: { 20: value => Number(value) } });
  await db.waitReady;
  const runner = target => async (sql, params = []) => (await target.query(numbered(sql), params)).rows;
  return {
    query: runner(db),
    exec: sql => db.exec(sql),
    transaction: fn => db.transaction(tx => fn(runner(tx))),
    close: () => db.close()
  };
}

export async function createStore(target) {
  const isPostgres = /^postgres(ql)?:\/\//.test(target);
  const adapter = isPostgres ? await openPostgres(target) : await openLocal(target);
  await adapter.exec(schema);

  const ops = q => {
    const all = (sql, ...p) => q(sql, p);
    const one = async (sql, ...p) => (await q(sql, p))[0];
    const run = async (sql, ...p) => { await q(sql, p); };
    const audit = (actor, action, target, detail = {}) => run('INSERT INTO audit(actor,action,target,detail,created) VALUES(?,?,?,?,?)', actor.id, action, target, JSON.stringify(detail), Date.now());
    const user = id => one('SELECT id,email,name,role,status,created FROM users WHERE id=?', id);
    const capacity = async () => (await one('SELECT capacity FROM settings WHERE id=1')).capacity;
    // Session and its user in one round trip; user has the same shape as user().
    const sessionUser = async (key, now) => {
      const r = await one('SELECT s.token,s.user_id,s.csrf,s.expires,u.id,u.email,u.name,u.role,u.status,u.created FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?', key, now);
      if (!r) return { sess: undefined, user: null };
      const { id, email, name, role, status, created, ...sess } = r;
      return { sess, user: { id, email, name, role, status, created } };
    };
    return { all, one, run, audit, user, capacity, sessionUser };
  };
  const base = ops(adapter.query);
  const transaction = fn => adapter.transaction(q => fn(ops(q)));

  const approved = actor => fail(!actor || actor.status !== 'approved', 'Your account is waiting for approval or is unavailable.', 403);
  const admin = actor => { approved(actor); fail(actor.role !== 'admin', 'Administrator access required.', 403); };

  async function validateWindow(c, input, excluding = '') {
    const start = Number(input.start), end = Number(input.end);
    fail(!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end <= start || end - start > 12 * 3600000, 'Choose a valid interview duration of up to 12 hours.');
    fail(start % 900000 !== 0 || end % 900000 !== 0, 'Choose times in 15-minute increments.');
    const uid = input.user_id, candidate = await c.user(uid);
    fail(!candidate || candidate.status !== 'approved', 'Select an approved candidate.');
    if (input.status === 'scheduled') {
      const from = occupiedStart(start), to = occupiedEnd(end);
      const overlaps = await c.all(`SELECT user_id, ${OCC_START} AS occ_start, ${OCC_END} AS occ_end FROM interviews WHERE deleted=0 AND status='scheduled' AND id!=? AND ${OCC_START}<? AND ${OCC_END}>?`, excluding, to, from);
      fail(overlaps.some(x => x.user_id === uid), 'This candidate already has an interview during that time.', 409);
      const clipped = overlaps.map(x => ({ start: Math.max(x.occ_start, from), end: Math.min(x.occ_end, to) }));
      fail(peak([...clipped, { start: from, end: to }]) > await c.capacity(), 'This time slot is full. Please contact the admin before adding this interview.', 409);
    }
    return { start, end };
  }

  async function save(actor, input, id = null) {
    approved(actor);
    return transaction(async c => {
      const old = id ? await c.one('SELECT * FROM interviews WHERE id=?', id) : null;
      fail(id && (!old || old.deleted), 'Interview not found.', 404);
      fail(old && actor.role !== 'admin' && old.user_id !== actor.id, 'You cannot edit this interview.', 403);
      fail(old && input.revision !== old.revision, 'This interview changed. Refresh and try again.', 409);
      const uid = actor.role === 'admin' ? (input.user_id || old?.user_id || actor.id) : actor.id;
      const company = String(input.company || '').trim(), round = String(input.round || '').trim(), notes = String(input.notes || '').trim();
      const status = input.status || 'scheduled';
      fail(company.length < 1 || company.length > 120 || round.length < 1 || round.length > 80 || notes.length > 2000, 'Enter a company and round; keep notes under 2,000 characters.');
      fail(!['scheduled', 'completed', 'cancelled'].includes(status), 'Invalid interview status.');
      const { start, end } = await validateWindow(c, { ...input, user_id: uid, status }, id || '');
      fail(!old && start < Date.now(), 'New interviews must start in the future.');
      fail(old && status === 'scheduled' && start < Date.now() && (start !== old.start || end !== old.end || old.status !== 'scheduled'), 'Choose a future time when scheduling or rescheduling.');
      const iid = id || randomUUID();
      if (old) await c.run('UPDATE interviews SET user_id=?,company=?,round=?,start=?,"end"=?,status=?,notes=?,revision=revision+1,updated=? WHERE id=?', uid, company, round, start, end, status, notes, Date.now(), iid);
      else await c.run('INSERT INTO interviews(id,user_id,company,round,start,"end",status,notes,updated) VALUES(?,?,?,?,?,?,?,?,?)', iid, uid, company, round, start, end, status, notes, Date.now());
      await c.audit(actor, old ? (old.start !== start || old.end !== end ? 'rescheduled' : 'updated') : 'added', iid, { before: old, after: { user_id: uid, company, round, start, end, status, notes } });
      return c.one('SELECT * FROM interviews WHERE id=?', iid);
    });
  }

  return {
    one: base.one, all: base.all, run: base.run, user: base.user, capacity: base.capacity, sessionUser: base.sessionUser,
    admin, approved, save, transaction,
    close: () => adapter.close(),
    login(profile, adminEmails = []) {
      return transaction(async c => {
        let u = await c.one('SELECT * FROM users WHERE sub=?', profile.sub);
        if (!u) {
          const id = randomUUID(), isAdmin = adminEmails.includes(profile.email.toLowerCase());
          await c.run('INSERT INTO users(id,sub,email,name,role,status,created) VALUES(?,?,?,?,?,?,?)', id, profile.sub, profile.email, String(profile.name || profile.email).slice(0, 100), isAdmin ? 'admin' : 'candidate', isAdmin ? 'approved' : 'pending', Date.now());
          u = { id };
        }
        return c.user(u.id);
      });
    },
    async list(actor) {
      approved(actor);
      const own = actor.role === 'admin';
      return base.all(`SELECT i.*,u.name,u.email FROM interviews i JOIN users u ON u.id=i.user_id WHERE i.deleted=0 ${own ? '' : 'AND i.user_id=?'} ORDER BY i.start`, ...(own ? [] : [actor.id]));
    },
    async availability(actor, start, end) {
      approved(actor);
      fail(!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 32 * 86400000, 'Choose a date range of up to 31 days.');
      // `mine` marks the caller's own interviews (a candidate cannot hold two at once, so their own slots read as booked); nothing else about others is revealed.
      return base.all(`SELECT ${OCC_START} AS start, ${OCC_END} AS "end", (user_id=?) AS mine FROM interviews WHERE deleted=0 AND status='scheduled' AND ${OCC_START}<? AND ${OCC_END}>?`, actor.id, end, start);
    },
    async remove(actor, id, revision) {
      approved(actor);
      return transaction(async c => {
        const old = await c.one('SELECT * FROM interviews WHERE id=? AND deleted=0', id);
        fail(!old, 'Interview not found.', 404);
        fail(actor.role !== 'admin' && old.user_id !== actor.id, 'You cannot remove this interview.', 403);
        fail(revision !== old.revision, 'This interview changed. Refresh and try again.', 409);
        await c.run('UPDATE interviews SET deleted=1,revision=revision+1,updated=? WHERE id=?', Date.now(), id);
        await c.audit(actor, 'removed', id, { before: old });
      });
    },
    async restore(actor, id) {
      admin(actor);
      return transaction(async c => {
        const old = await c.one('SELECT * FROM interviews WHERE id=? AND deleted=1', id);
        fail(!old, 'Removed interview not found.', 404);
        await validateWindow(c, old, id);
        await c.run('UPDATE interviews SET deleted=0,revision=revision+1,updated=? WHERE id=?', Date.now(), id);
        await c.audit(actor, 'restored', id);
      });
    },
    async changeCapacity(actor, value) {
      admin(actor);
      fail(!Number.isInteger(value) || value < 1 || value > 100, 'Capacity must be between 1 and 100.');
      return transaction(async c => {
        const previous = await c.capacity();
        await c.run('UPDATE settings SET capacity=? WHERE id=1', value);
        await c.audit(actor, 'capacity changed', 'settings', { before: previous, after: value });
        return { capacity: value };
      });
    },
    async changeUser(actor, id, input) {
      admin(actor);
      return transaction(async c => {
        const u = await c.user(id);
        fail(!u, 'Candidate not found.', 404);
        fail(u.role === 'admin', 'Administrator accounts cannot be changed here.');
        const status = input.status || u.status, name = String(input.name ?? u.name).trim();
        fail(!['pending', 'approved', 'rejected', 'blocked', 'removed'].includes(status) || !name || name.length > 100, 'Invalid user details.');
        await c.run('UPDATE users SET name=?,status=? WHERE id=?', name, status, id);
        if (status !== 'approved') await c.run('DELETE FROM sessions WHERE user_id=?', id);
        if (status === 'removed') await c.run('UPDATE interviews SET deleted=1,revision=revision+1 WHERE user_id=? AND deleted=0', id);
        await c.audit(actor, 'user updated', id, { before: u, after: { name, status } });
        return c.user(id);
      });
    },
    async updateProfile(actor, name) {
      approved(actor);
      const clean = String(name ?? '').trim();
      fail(!clean || clean.length > 100, 'Enter a name of up to 100 characters.');
      return transaction(async c => {
        const before = await c.user(actor.id);
        await c.run('UPDATE users SET name=? WHERE id=?', clean, actor.id);
        await c.audit(actor, 'profile updated', actor.id, { before: before.name, after: clean });
        return c.user(actor.id);
      });
    },
    async accountSummary(actor) {
      approved(actor);
      const u = await base.user(actor.id);
      const rows = await base.all(`SELECT status, COUNT(*) AS n, SUM(CASE WHEN status='scheduled' AND "end">? THEN 1 ELSE 0 END) AS upcoming FROM interviews WHERE user_id=? AND deleted=0 GROUP BY status`, Date.now(), actor.id);
      const count = status => Number(rows.find(r => r.status === status)?.n || 0);
      return { name: u.name, email: u.email, role: u.role, status: u.status, created: u.created, upcoming: Number(rows.find(r => r.status === 'scheduled')?.upcoming || 0), completed: count('completed'), cancelled: count('cancelled') };
    },
    async exportData(actor) {
      approved(actor);
      const u = await base.user(actor.id);
      const interviews = await base.all('SELECT company,round,start,"end",status,notes,revision,updated FROM interviews WHERE user_id=? AND deleted=0 ORDER BY start', actor.id);
      return { exported_at: Date.now(), account: { name: u.name, email: u.email, role: u.role, status: u.status, created: u.created }, interviews };
    },
    async revokeAllSessions(actor) {
      approved(actor);
      return transaction(async c => {
        await c.run('DELETE FROM sessions WHERE user_id=?', actor.id);
        await c.audit(actor, 'sessions revoked', actor.id);
        return { ok: true };
      });
    },
    async adminData(actor) {
      admin(actor);
      const active = await base.all(`SELECT ${OCC_START} AS start, ${OCC_END} AS "end" FROM interviews WHERE deleted=0 AND status='scheduled' AND ${OCC_END}>?`, Date.now());
      return {
        users: await base.all('SELECT id,name,email,role,status,created FROM users ORDER BY created DESC'),
        audit: await base.all('SELECT a.*,u.name AS actor_name FROM audit a LEFT JOIN users u ON u.id=a.actor ORDER BY a.id DESC LIMIT 150'),
        trash: await base.all('SELECT i.*,u.name FROM interviews i JOIN users u ON u.id=i.user_id WHERE i.deleted=1 ORDER BY i.updated DESC LIMIT 100'),
        overCapacity: peak(active) > await base.capacity()
      };
    }
  };
}
