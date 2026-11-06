import test from 'node:test';
import assert from 'node:assert/strict';
import { peakIn, slotState, daySlots, monthGrid, dayStart, SLOT_MS } from '../public/slots.js';

const h = (day, hh, mm = 0) => dayStart(day) + (hh * 60 + mm) * 60000;

test('monthGrid is Monday-first and covers every day exactly once',()=>{
  const weeks=monthGrid(2026,11); // 1 Nov 2026 is a Sunday
  assert.equal(weeks[0].findIndex(Boolean),6);assert.equal(weeks[0][6],'2026-11-01');
  const days=weeks.flat().filter(Boolean);assert.equal(days.length,30);assert.equal(days.at(-1),'2026-11-30');
  assert.ok(weeks.every(w=>w.length===7));assert.equal(weeks.length,6); // 6 leading blanks + 30 days = 36 cells, padded to 42
  assert.equal(new Set(days).size,30);
});
test('monthGrid handles leap years and months that start on Monday',()=>{
  assert.equal(monthGrid(2028,2).flat().filter(Boolean).length,29);
  assert.equal(monthGrid(2027,2).flat().filter(Boolean).length,28);
  const feb2027=monthGrid(2027,2); // 1 Feb 2027 is a Monday: no leading padding, exactly four weeks
  assert.equal(feb2027[0][0],'2027-02-01');assert.equal(feb2027.length,4);
});
test('slotState: available, booked at capacity 1 and 2, partial overlap, adjacent, and past',()=>{
  const day='2030-01-15',now=h(day,0),t=h(day,11);
  const booked=[{start:h(day,11),end:h(day,11,45)}];
  assert.equal(slotState(t,[],1,now),'available');
  assert.equal(slotState(t,booked,1,now),'booked');
  assert.equal(slotState(h(day,11,30),booked,1,now),'booked');           // partial overlap blocks the whole slot
  assert.equal(slotState(h(day,12),booked,1,now),'available');           // adjacent is free
  assert.equal(slotState(t,booked,2,now),'available');                   // capacity 2: one booking leaves room
  assert.equal(slotState(t,[...booked,{start:h(day,11),end:h(day,12)}],2,now),'booked');
  assert.equal(slotState(t,booked,1,h(day,11,10)),'past');               // past wins over booked
});
test('daySlots returns 24 half-hour slots from 08:00 IST',()=>{
  const day='2030-01-15',slots=daySlots(day,[],1,0);
  assert.equal(slots.length,24);assert.equal(slots[0].start,h(day,8));assert.equal(slots.at(-1).start,h(day,19,30));
  assert.ok(slots.every((s,i)=>i===0||s.start-slots[i-1].start===SLOT_MS));
  assert.ok(slots.every(s=>s.state==='available'));
});
test('peakIn counts simultaneous intervals only',()=>{
  assert.equal(peakIn([{start:0,end:10},{start:10,end:20}],0,20),1);
  assert.equal(peakIn([{start:0,end:20},{start:5,end:15}],0,20),2);
});
