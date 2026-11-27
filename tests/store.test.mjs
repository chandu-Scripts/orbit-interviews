import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, peak } from '../lib/store.mjs';

async function fixture(t) {
  const s=await createStore(':memory:');t.after(()=>s.close());
  const admin=await s.login({sub:'admin',email:'admin@example.test',name:'Admin'},['admin@example.test']);
  const users=[];
  for(const x of ['a','b','c']){const u=await s.login({sub:x,email:`${x}@example.test`,name:x});users.push(await s.changeUser(admin,u.id,{status:'approved'}));}
  const start=Math.ceil((Date.now()+86400000)/1800000)*1800000;
  const booking=(u,offset=0,duration=60)=>({user_id:u.id,company:'Company',round:'Technical',start:start+offset*60000,end:start+(offset+duration)*60000,status:'scheduled'});
  return {s,admin,users,start,booking};
}
test('interval sweep counts concurrent interviews, not total intersections',()=>{
  assert.equal(peak([{start:0,end:10},{start:10,end:20},{start:0,end:20}]),2);
});
test('first login is pending; only configured admin starts approved',async t=>{
  const {s,admin}=await fixture(t),pending=await s.login({sub:'new',email:'new@example.test',name:'New'});
  assert.equal(pending.status,'pending');assert.equal(admin.role,'admin');await assert.rejects(()=>s.list(pending),/approval/);
});
test('capacity one rejects shorter and shifted overlaps, accepts adjacent bookings',async t=>{
  const {s,admin,users:[a,b],booking}=await fixture(t);await s.save(admin,booking(a));
  await assert.rejects(()=>s.save(admin,booking(b,0,30)),/slot is full/);
  await assert.rejects(()=>s.save(admin,booking(b,30,30)),/slot is full/);
  await assert.doesNotReject(()=>s.save(admin,booking(b,60,30)));
});
test('capacity two permits two simultaneous interviews, blocks third',async t=>{
  const {s,admin,users:[a,b,c],booking}=await fixture(t);await s.changeCapacity(admin,2);await s.save(admin,booking(a));await s.save(admin,booking(b,15,30));await assert.rejects(()=>s.save(admin,booking(c,30,60)),/slot is full/);
});
test('a spanning booking can intersect two nonoverlapping bookings at capacity two',async t=>{
  const {s,admin,users:[a,b,c],booking}=await fixture(t);await s.changeCapacity(admin,2);await s.save(admin,booking(a,0,30));await s.save(admin,booking(b,30,30));await assert.doesNotReject(()=>s.save(admin,booking(c,0,60)));
});
test('same candidate cannot overlap even with spare capacity',async t=>{
  const {s,admin,users:[a],booking}=await fixture(t);await s.changeCapacity(admin,3);await s.save(a,booking(a));await assert.rejects(()=>s.save(a,booking(a,15,30)),/already has an interview/);
});
test('candidate cannot list, update, delete or transfer another candidate entry',async t=>{
  const {s,admin,users:[a,b],booking}=await fixture(t);const first=await s.save(a,booking(a));assert.equal((await s.list(b)).length,0);
  await assert.rejects(()=>s.save(b,{...first,company:'changed'},first.id),/cannot edit/);
  await assert.rejects(()=>s.remove(b,first.id,first.revision),/cannot remove/);
  const other=await s.save(b,booking(a,60));assert.equal(other.user_id,b.id);
  await assert.rejects(()=>s.changeCapacity(a,2),/Administrator/);
  await assert.rejects(()=>s.adminData(a),/Administrator/);
});
test('failed reschedule preserves original booking; stale edits are rejected',async t=>{
  const {s,admin,users:[a,b],booking}=await fixture(t);const first=await s.save(a,booking(a));await s.save(b,booking(b,60));
  await assert.rejects(()=>s.save(a,{...first,...booking(a,60)},first.id),/slot is full/);
  assert.equal((await s.list(a))[0].start,first.start);
  const changed=await s.save(a,{...first,notes:'Updated'},first.id);assert.equal(changed.revision,2);
  await assert.rejects(()=>s.save(a,{...first,notes:'Stale'},first.id),/changed/);
});
test('cancel and remove release capacity; restore rechecks availability',async t=>{
  const {s,admin,users:[a,b],booking}=await fixture(t);const first=await s.save(a,booking(a));await s.remove(a,first.id,first.revision);const other=await s.save(b,booking(b));await assert.rejects(()=>s.restore(admin,first.id),/slot is full/);
  await s.save(b,{...other,status:'cancelled'},other.id);await s.restore(admin,first.id);assert.equal((await s.list(a)).length,1);
});
test('capacity reductions preserve entries and flag conflicts',async t=>{
  const {s,admin,users:[a,b],booking}=await fixture(t);await s.changeCapacity(admin,2);await s.save(a,booking(a));await s.save(b,booking(b));await s.changeCapacity(admin,1);assert.equal((await s.list(admin)).length,2);assert.equal((await s.adminData(admin)).overCapacity,true);
});
test('blocking revokes sessions and removing user releases entries',async t=>{
  const {s,admin,users:[a,b],booking}=await fixture(t);await s.save(a,booking(a));await s.run('INSERT INTO sessions VALUES(?,?,?,?)','token',a.id,'csrf',Date.now()+1000);await s.changeUser(admin,a.id,{status:'blocked'});assert.equal((await s.all('SELECT * FROM sessions')).length,0);await assert.rejects(async()=>s.list(await s.user(a.id)),/approval/);await s.changeUser(admin,a.id,{status:'removed'});assert.equal((await s.list(admin)).length,0);await assert.doesNotReject(()=>s.save(b,booking(b)));assert.ok((await s.adminData(admin)).audit.length>0);
});
test('availability reveals only intervals, never candidate details',async t=>{
  const {s,users:[a,b],booking,start}=await fixture(t);await s.save(a,booking(a));const rows=await s.availability(b,start,start+86400000);assert.deepEqual(Object.keys(rows[0]).sort(),['end','mine','start']);
  assert.equal(rows[0].mine,false);                                                                    // b did not book it
  assert.equal((await s.availability(a,start,start+86400000))[0].mine,true);                           // a did
});
test('invalid dates, durations, statuses and capacity fail validation',async t=>{
  const {s,admin,users:[a],booking}=await fixture(t);const valid=booking(a);
  for(const change of [{end:valid.start},{start:NaN},{start:valid.start+1000},{end:valid.start+13*3600000},{status:'invented'},{company:''}])await assert.rejects(()=>s.save(a,{...valid,...change}));
  for(const n of [0,101,1.5,'2'])await assert.rejects(()=>s.changeCapacity(admin,n));
});
test('concurrent bookings never exceed capacity',async t=>{
  const {s,users:[a,b,c],booking}=await fixture(t);
  const results=await Promise.allSettled([s.save(a,booking(a)),s.save(b,booking(b)),s.save(c,booking(c))]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
});
test('a 45-minute booking blocks its whole 30-minute slots (11:00-11:45 blocks until 12:00)',async t=>{
  const {s,admin,users:[a,b],booking,start}=await fixture(t);await s.save(admin,booking(a,0,45));
  await assert.rejects(()=>s.save(admin,booking(b,45,15)),/slot is full/);
  await assert.rejects(()=>s.save(admin,booking(b,30,30)),/slot is full/);
  await assert.doesNotReject(()=>s.save(admin,booking(b,60,30)));
  const rows=await s.availability(b,start,start+86400000);
  assert.deepEqual(rows.map(r=>[r.start-start,r.end-start]).sort((x,y)=>x[0]-y[0]),[[0,3600000],[3600000,5400000]]);
});
test('profile rename trims, validates, audits, and works for admins and candidates',async t=>{
  const {s,admin,users:[a]}=await fixture(t);
  assert.equal((await s.updateProfile(a,'  New Name  ')).name,'New Name');
  assert.equal((await s.updateProfile(admin,'Boss')).name,'Boss');
  for(const bad of ['','   ','x'.repeat(101),null])await assert.rejects(()=>s.updateProfile(a,bad),/up to 100/);
  const pending=await s.login({sub:'p',email:'p@example.test',name:'P'});
  await assert.rejects(()=>s.updateProfile(pending,'Nope'),/approval/);
  assert.ok((await s.adminData(admin)).audit.some(x=>x.action==='profile updated'));
});
test('account summary and export contain only the actor\'s own, non-removed entries',async t=>{
  const {s,admin,users:[a,b],booking}=await fixture(t);
  const keep=await s.save(a,booking(a,0,30));const gone=await s.save(a,booking(a,60,30));await s.remove(a,gone.id,gone.revision);
  await s.save(a,{...booking(a,120,30),status:'completed'});await s.save(b,booking(b,180,30));
  const sum=await s.accountSummary(a);
  assert.deepEqual([sum.upcoming,sum.completed,sum.cancelled],[1,1,0]);assert.equal(sum.email,'a@example.test');
  const exp=await s.exportData(a);assert.equal(exp.interviews.length,2);assert.ok(exp.interviews.every(i=>i.company==='Company'));
  assert.equal(Object.keys(exp.account).sort().join(),'created,email,name,role,status');
  assert.equal((await s.accountSummary(admin)).upcoming,0);
});
test('revoking all sessions removes only that user\'s sessions',async t=>{
  const {s,users:[a,b]}=await fixture(t);
  for(const [tok,u] of [['t1',a],['t2',a],['t3',b]])await s.run('INSERT INTO sessions VALUES(?,?,?,?)',tok,u.id,'csrf',Date.now()+60000);
  await s.revokeAllSessions(a);
  assert.deepEqual((await s.all('SELECT token FROM sessions')).map(x=>x.token),['t3']);
});
