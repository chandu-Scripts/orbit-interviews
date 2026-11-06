import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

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
export function createStore(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, sub TEXT UNIQUE NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'candidate', status TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS interviews(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), company TEXT NOT NULL, round TEXT NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, status TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1, updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS interviews_window ON interviews(start,end);
    CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1), capacity INTEGER NOT NULL);
    INSERT OR IGNORE INTO settings VALUES(1,1);
    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), csrf TEXT NOT NULL, expires INTEGER NOT NULL);
  `);
  const one = (sql,...p) => db.prepare(sql).get(...p);
  const all = (sql,...p) => db.prepare(sql).all(...p);
  const run = (sql,...p) => db.prepare(sql).run(...p);
  const transaction = fn => { db.exec('BEGIN IMMEDIATE'); try { const v=fn(); db.exec('COMMIT'); return v; } catch(e) { db.exec('ROLLBACK'); throw e; } };
  const audit = (actor, action, target, detail={}) => run('INSERT INTO audit(actor,action,target,detail,created) VALUES(?,?,?,?,?)', actor.id,action,target,JSON.stringify(detail),Date.now());
  const user = id => one('SELECT id,email,name,role,status,created FROM users WHERE id=?',id);
  const capacity = () => one('SELECT capacity FROM settings WHERE id=1').capacity;
  const approved = actor => fail(!actor || actor.status !== 'approved', 'Your account is waiting for approval or is unavailable.',403);
  const admin = actor => { approved(actor); fail(actor.role !== 'admin','Administrator access required.',403); };
  function validateWindow(actor, input, excluding='') {
    const start=Number(input.start), end=Number(input.end);
    fail(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<=start||end-start>12*3600000,'Choose a valid interview duration of up to 12 hours.');
    fail(start % 900000 !== 0 || end % 900000 !== 0, 'Choose times in 15-minute increments.');
    const uid=input.user_id;
    fail(!user(uid) || user(uid).status !== 'approved','Select an approved candidate.');
    if(input.status==='scheduled') {
      const overlaps=all("SELECT * FROM interviews WHERE deleted=0 AND status='scheduled' AND id!=? AND start<? AND end>?",excluding,end,start);
      fail(overlaps.some(x=>x.user_id===uid),'This candidate already has an interview during that time.',409);
      const clipped=overlaps.map(x=>({start:Math.max(x.start,start),end:Math.min(x.end,end)}));
      fail(peak([...clipped,{start,end}])>capacity(),'This time slot is full. Please contact the admin before adding this interview.',409);
    }
    return {start,end};
  }
  function save(actor, input, id=null) {
    approved(actor);
    return transaction(()=>{
      const old=id?one('SELECT * FROM interviews WHERE id=?',id):null;
      fail(id && (!old || old.deleted),'Interview not found.',404);
      fail(old && actor.role!=='admin' && old.user_id!==actor.id,'You cannot edit this interview.',403);
      fail(old && input.revision!==old.revision,'This interview changed. Refresh and try again.',409);
      const uid=actor.role==='admin'?(input.user_id || old?.user_id || actor.id):actor.id;
      const company=String(input.company||'').trim(), round=String(input.round||'').trim(), notes=String(input.notes||'').trim();
      const status=input.status||'scheduled';
      fail(company.length<1||company.length>120||round.length<1||round.length>80||notes.length>2000,'Enter a company and round; keep notes under 2,000 characters.');
      fail(!['scheduled','completed','cancelled'].includes(status),'Invalid interview status.');
      const {start,end}=validateWindow(actor,{...input,user_id:uid,status},id||'');
      fail(!old && start<Date.now(),'New interviews must start in the future.');
      fail(old && status==='scheduled' && start<Date.now() && (start!==old.start||end!==old.end||old.status!=='scheduled'),'Choose a future time when scheduling or rescheduling.');
      const iid=id||randomUUID();
      if(old) run('UPDATE interviews SET user_id=?,company=?,round=?,start=?,end=?,status=?,notes=?,revision=revision+1,updated=? WHERE id=?',uid,company,round,start,end,status,notes,Date.now(),iid);
      else run('INSERT INTO interviews(id,user_id,company,round,start,end,status,notes,updated) VALUES(?,?,?,?,?,?,?,?,?)',iid,uid,company,round,start,end,status,notes,Date.now());
      audit(actor,old?(old.start!==start||old.end!==end?'rescheduled':'updated'):'added',iid,{before:old,after:{user_id:uid,company,round,start,end,status,notes}});
      return one('SELECT * FROM interviews WHERE id=?',iid);
    });
  }
  return {
    db,one,all,run,user,capacity,admin,approved,save,transaction,
    login(profile,adminEmails=[]) {
      return transaction(()=>{
        let u=one('SELECT * FROM users WHERE sub=?',profile.sub);
        if(!u) { const id=randomUUID(), isAdmin=adminEmails.includes(profile.email.toLowerCase()); run('INSERT INTO users(id,sub,email,name,role,status,created) VALUES(?,?,?,?,?,?,?)',id,profile.sub,profile.email,String(profile.name||profile.email).slice(0,100),isAdmin?'admin':'candidate',isAdmin?'approved':'pending',Date.now()); u=user(id); }
        return user(u.id);
      });
    },
    list(actor) { approved(actor); return all(`SELECT i.*,u.name,u.email FROM interviews i JOIN users u ON u.id=i.user_id WHERE i.deleted=0 ${actor.role==='admin'?'':'AND i.user_id=?'} ORDER BY start`,...(actor.role==='admin'?[]:[actor.id])); },
    availability(actor,start,end) { approved(actor); fail(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>32*86400000,'Choose a date range of up to 31 days.'); return all("SELECT start,end FROM interviews WHERE deleted=0 AND status='scheduled' AND start<? AND end>?",end,start); },
    remove(actor,id,revision) { approved(actor); return transaction(()=>{const old=one('SELECT * FROM interviews WHERE id=? AND deleted=0',id);fail(!old,'Interview not found.',404);fail(actor.role!=='admin'&&old.user_id!==actor.id,'You cannot remove this interview.',403);fail(revision!==old.revision,'This interview changed. Refresh and try again.',409);run('UPDATE interviews SET deleted=1,revision=revision+1,updated=? WHERE id=?',Date.now(),id);audit(actor,'removed',id,{before:old});}); },
    restore(actor,id) { admin(actor); return transaction(()=>{ const old=one('SELECT * FROM interviews WHERE id=? AND deleted=1',id);fail(!old,'Removed interview not found.',404);validateWindow(actor,old,id);run('UPDATE interviews SET deleted=0,revision=revision+1,updated=? WHERE id=?',Date.now(),id);audit(actor,'restored',id); }); },
    changeCapacity(actor,value) { admin(actor);fail(!Number.isInteger(value)||value<1||value>100,'Capacity must be between 1 and 100.');return transaction(()=>{const previous=capacity();run('UPDATE settings SET capacity=? WHERE id=1',value);audit(actor,'capacity changed','settings',{before:previous,after:value});return {capacity:value};}); },
    changeUser(actor,id,input) {admin(actor);return transaction(()=>{const u=user(id);fail(!u,'Candidate not found.',404);fail(u.role==='admin','Administrator accounts cannot be changed here.');const status=input.status||u.status,name=String(input.name??u.name).trim();fail(!['pending','approved','rejected','blocked','removed'].includes(status)||!name||name.length>100,'Invalid user details.');run('UPDATE users SET name=?,status=? WHERE id=?',name,status,id);if(status!=='approved')run('DELETE FROM sessions WHERE user_id=?',id);if(status==='removed'){run('UPDATE interviews SET deleted=1,revision=revision+1 WHERE user_id=? AND deleted=0',id);}audit(actor,'user updated',id,{before:u,after:{name,status}});return user(id);});},
    adminData(actor) {admin(actor); const active=all("SELECT start,end FROM interviews WHERE deleted=0 AND status='scheduled' AND end>?",Date.now());return {users:all('SELECT id,name,email,role,status,created FROM users ORDER BY created DESC'),audit:all('SELECT a.*,u.name AS actor_name FROM audit a LEFT JOIN users u ON u.id=a.actor ORDER BY a.id DESC LIMIT 150'),trash:all('SELECT i.*,u.name FROM interviews i JOIN users u ON u.id=i.user_id WHERE i.deleted=1 ORDER BY updated DESC LIMIT 100'),overCapacity:peak(active)>capacity()};}
  };
}
