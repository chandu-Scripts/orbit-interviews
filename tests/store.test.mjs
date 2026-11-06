import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, peak } from '../lib/store.mjs';

function fixture(t) {
  const s=createStore(':memory:');t.after(()=>s.db.close());
  const admin=s.login({sub:'admin',email:'admin@example.test',name:'Admin'},['admin@example.test']);
  const users=['a','b','c'].map(x=>{const u=s.login({sub:x,email:`${x}@example.test`,name:x});return s.changeUser(admin,u.id,{status:'approved'});});
  const start=Math.ceil((Date.now()+86400000)/900000)*900000;
  const booking=(u,offset=0,duration=60)=>({user_id:u.id,company:'Company',round:'Technical',start:start+offset*60000,end:start+(offset+duration)*60000,status:'scheduled'});
  return {s,admin,users,start,booking};
}
test('interval sweep counts concurrent interviews, not total intersections',()=>{
  assert.equal(peak([{start:0,end:10},{start:10,end:20},{start:0,end:20}]),2);
});
test('first login is pending; only configured admin starts approved',t=>{
  const {s,admin}=fixture(t),pending=s.login({sub:'new',email:'new@example.test',name:'New'});
  assert.equal(pending.status,'pending');assert.equal(admin.role,'admin');assert.throws(()=>s.list(pending),/approval/);
});
test('capacity one rejects shorter and shifted overlaps, accepts adjacent bookings',t=>{
  const {s,admin,users:[a,b],booking}=fixture(t);s.save(admin,booking(a));
  assert.throws(()=>s.save(admin,booking(b,0,30)),/slot is full/);
  assert.throws(()=>s.save(admin,booking(b,30,30)),/slot is full/);
  assert.doesNotThrow(()=>s.save(admin,booking(b,60,30)));
});
test('capacity two permits two simultaneous interviews, blocks third',t=>{
  const {s,admin,users:[a,b,c],booking}=fixture(t);s.changeCapacity(admin,2);s.save(admin,booking(a));s.save(admin,booking(b,15,30));assert.throws(()=>s.save(admin,booking(c,30,60)),/slot is full/);
});
test('a spanning booking can intersect two nonoverlapping bookings at capacity two',t=>{
  const {s,admin,users:[a,b,c],booking}=fixture(t);s.changeCapacity(admin,2);s.save(admin,booking(a,0,30));s.save(admin,booking(b,30,30));assert.doesNotThrow(()=>s.save(admin,booking(c,0,60)));
});
test('same candidate cannot overlap even with spare capacity',t=>{
  const {s,admin,users:[a],booking}=fixture(t);s.changeCapacity(admin,3);s.save(a,booking(a));assert.throws(()=>s.save(a,booking(a,15,30)),/already has an interview/);
});
test('candidate cannot list, update, delete or transfer another candidate entry',t=>{
  const {s,admin,users:[a,b],booking}=fixture(t);const first=s.save(a,booking(a));assert.equal(s.list(b).length,0);
  assert.throws(()=>s.save(b,{...first,company:'changed'},first.id),/cannot edit/);
  assert.throws(()=>s.remove(b,first.id,first.revision),/cannot remove/);
  const other=s.save(b,booking(a,60));assert.equal(other.user_id,b.id);
  assert.throws(()=>s.changeCapacity(a,2),/Administrator/);
  assert.throws(()=>s.adminData(a),/Administrator/);
});
test('failed reschedule preserves original booking; stale edits are rejected',t=>{
  const {s,admin,users:[a,b],booking}=fixture(t);const first=s.save(a,booking(a));s.save(b,booking(b,60));
  assert.throws(()=>s.save(a,{...first,...booking(a,60)},first.id),/slot is full/);
  assert.equal(s.list(a)[0].start,first.start);
  const changed=s.save(a,{...first,notes:'Updated'},first.id);assert.equal(changed.revision,2);
  assert.throws(()=>s.save(a,{...first,notes:'Stale'},first.id),/changed/);
});
test('cancel and remove release capacity; restore rechecks availability',t=>{
  const {s,admin,users:[a,b],booking}=fixture(t);const first=s.save(a,booking(a));s.remove(a,first.id,first.revision);const other=s.save(b,booking(b));assert.throws(()=>s.restore(admin,first.id),/slot is full/);
  s.save(b,{...other,status:'cancelled'},other.id);s.restore(admin,first.id);assert.equal(s.list(a).length,1);
});
test('capacity reductions preserve entries and flag conflicts',t=>{
  const {s,admin,users:[a,b],booking}=fixture(t);s.changeCapacity(admin,2);s.save(a,booking(a));s.save(b,booking(b));s.changeCapacity(admin,1);assert.equal(s.list(admin).length,2);assert.equal(s.adminData(admin).overCapacity,true);
});
test('blocking revokes sessions and removing user releases entries',t=>{
  const {s,admin,users:[a,b],booking}=fixture(t);s.save(a,booking(a));s.run('INSERT INTO sessions VALUES(?,?,?,?)','token',a.id,'csrf',Date.now()+1000);s.changeUser(admin,a.id,{status:'blocked'});assert.equal(s.all('SELECT * FROM sessions').length,0);assert.throws(()=>s.list(s.user(a.id)),/approval/);s.changeUser(admin,a.id,{status:'removed'});assert.equal(s.list(admin).length,0);assert.doesNotThrow(()=>s.save(b,booking(b)));assert.ok(s.adminData(admin).audit.length>0);
});
test('availability reveals only intervals, never candidate details',t=>{
  const {s,users:[a,b],booking,start}=fixture(t);s.save(a,booking(a));const rows=s.availability(b,start,start+86400000);assert.deepEqual(Object.keys(rows[0]).sort(),['end','start']);
});
test('invalid dates, durations, statuses and capacity fail validation',t=>{
  const {s,admin,users:[a],booking}=fixture(t);const valid=booking(a);
  for(const change of [{end:valid.start},{start:NaN},{start:valid.start+1000},{end:valid.start+13*3600000},{status:'invented'},{company:''}])assert.throws(()=>s.save(a,{...valid,...change}));
  for(const n of [0,101,1.5,'2'])assert.throws(()=>s.changeCapacity(admin,n));
});
