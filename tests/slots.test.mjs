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
test('daySlots returns 48 half-hour slots covering the whole IST day',()=>{
  const day='2030-01-15',slots=daySlots(day,[],1,0);
  assert.equal(slots.length,48);assert.equal(slots[0].start,h(day,0));assert.equal(slots.at(-1).start,h(day,23,30));
  assert.equal(slots.at(-1).start+SLOT_MS,dayStart('2030-01-16')); // the last slot ends exactly at the next midnight
  assert.ok(slots.every((s,i)=>i===0||s.start-slots[i-1].start===SLOT_MS));
  assert.ok(slots.every(s=>s.state==='available'));
});
test('peakIn counts simultaneous intervals only',()=>{
  assert.equal(peakIn([{start:0,end:10},{start:10,end:20}],0,20),1);
  assert.equal(peakIn([{start:0,end:20},{start:5,end:15}],0,20),2);
});

import { occupiedWindow, withoutOwn, freeRun, durationOptions, durationLabel } from '../public/slots.js';
test('occupiedWindow rounds start down and end up to the half hour',()=>{
  const day='2030-01-15';
  assert.deepEqual(occupiedWindow(h(day,11),h(day,11,45)),{start:h(day,11),end:h(day,12)});
  assert.deepEqual(occupiedWindow(h(day,10,45),h(day,11,15)),{start:h(day,10,30),end:h(day,11,30)});
  assert.deepEqual(occupiedWindow(h(day,9),h(day,10)),{start:h(day,9),end:h(day,10)});
});
test('withoutOwn removes only the interview\'s own occupied window',()=>{
  const day='2030-01-15',own=[h(day,11),h(day,11,45)];
  const intervals=[{start:h(day,11),end:h(day,12)},{start:h(day,14),end:h(day,15)}];
  assert.deepEqual(withoutOwn(intervals,...own),[{start:h(day,14),end:h(day,15)}]);
  assert.equal(withoutOwn(intervals,h(day,16),h(day,17)).length,2);                       // no match: unchanged
  const twin=[...intervals,{start:h(day,11),end:h(day,12)}];                               // capacity 2: another identical window stays
  assert.equal(withoutOwn(twin,...own).filter(x=>x.start===h(day,11)).length,1);
  // once its own window is removed, the interview can be rescheduled into its own slots
  const now=h(day,0),slots=daySlots(day,withoutOwn(intervals,...own),1,now);
  assert.equal(slots.find(s=>s.start===h(day,11)).state,'available');
  assert.equal(daySlots(day,intervals,1,now).find(s=>s.start===h(day,11)).state,'booked');
});
test('freeRun counts consecutive available slots from an index',()=>{
  const day='2030-01-15',now=h(day,0),slots=daySlots(day,[{start:h(day,10),end:h(day,10,30)}],1,now);
  const at=t=>slots.findIndex(s=>s.start===h(day,...t));
  assert.equal(freeRun(slots,at([8])),4);        // 8:00, 8:30, 9:00, 9:30 then 10:00 is booked
  assert.equal(freeRun(slots,at([10])),0);
  assert.equal(freeRun(slots,at([23,30])),1);    // last slot of the grid: the run stops at the end of the day
  assert.equal(freeRun(slots,at([23])),2);
  assert.equal(freeRun(slots,at([0])),20);       // 00:00 up to the booked 10:00
  assert.equal(freeRun(slots,-1),0);
});
test('late-night slots: a booked 23:30 slot, a midnight-crossing booking, and capacity 2',()=>{
  const day='2030-01-15',now=h(day,0),next='2030-01-16';
  const late=[{start:h(day,23,30),end:dayStart(next)}];
  const slots=daySlots(day,late,1,now),at=t=>slots.findIndex(s=>s.start===h(day,...t));
  assert.equal(slots.at(-1).state,'booked');assert.equal(slots.at(-2).state,'available');
  assert.equal(freeRun(slots,at([23])),1);       // 23:00 is free but 23:30 is booked
  assert.equal(daySlots(day,late,2,now).at(-1).state,'available'); // capacity 2: one booking leaves room
  assert.equal(daySlots(day,[...late,{...late[0]}],2,now).at(-1).state,'booked');
  // 23:30-00:30 (IST) occupies the last slot of this day and the first slot of the next
  const cross=[{start:h(day,23,30),end:dayStart(next)+SLOT_MS}];
  assert.equal(daySlots(day,cross,1,now).at(-1).state,'booked');
  assert.equal(daySlots(next,cross,1,now)[0].state,'booked');assert.equal(daySlots(next,cross,1,now)[1].state,'available');
  // the first slot of a day is bookable and past-aware
  assert.equal(slotState(h(day,0),[],1,h(day,0)),'available');assert.equal(slotState(h(day,0),[],1,h(day,0,1)),'past');
});
test('durationOptions keeps odd existing durations and labels read well',()=>{
  assert.deepEqual(durationOptions(),[30,45,60,90,120]);
  assert.deepEqual(durationOptions(60),[30,45,60,90,120]);
  assert.deepEqual(durationOptions(75),[30,45,60,75,90,120]);
  assert.deepEqual([30,45,60,75,90,120,150].map(durationLabel),['30m','45m','1h','1h 15m','1.5h','2h','2.5h']);
});

test('own interview reads as booked for its owner even when capacity has room; others still see it available',()=>{
  const day='2030-01-15',now=h(day,0),ten=h(day,10);
  const mine=[{start:ten,end:ten+SLOT_MS,mine:true}],theirs=[{start:ten,end:ten+SLOT_MS,mine:false}];
  assert.equal(slotState(ten,mine,2,now),'booked');       // A: 1 of 2 filled, but A already has 10:00
  assert.equal(slotState(ten,theirs,2,now),'available');  // B: 1 of 2 filled, room left
  assert.equal(slotState(ten,[...theirs,{start:ten,end:ten+SLOT_MS,mine:false}],2,now),'booked'); // 2 of 2: full for everyone
  assert.equal(slotState(ten,mine,2,ten+1),'past');       // past still wins
  assert.equal(slotState(ten+SLOT_MS,mine,2,now),'available'); // the next slot is unaffected
});

test('a 45-minute own interview blocks both of its half-hour slots only',()=>{
  const day='2030-01-15',now=h(day,0),w=occupiedWindow(h(day,10),h(day,10,45)); // 10:00-11:00 occupied window
  const states=daySlots(day,[{...w,mine:true}],2,now);
  const at=(hh,mm=0)=>states.find(x=>x.start===h(day,hh,mm)).state;
  assert.deepEqual([at(9,30),at(10),at(10,30),at(11)],['available','booked','booked','available']);
});

test("withoutOwn frees the viewer own interval, not another candidate one, when capacity is 2",()=>{
  const day='2030-01-15',own=[h(day,11),h(day,11,45)],w=occupiedWindow(...own),now=h(day,0);
  const intervals=[{...w,mine:false},{...w,mine:true}];
  const left=withoutOwn(intervals,...own);
  assert.equal(left.length,1);assert.equal(left[0].mine,false);        // the other candidate's interval stays
  assert.equal(slotState(h(day,11),left,2,now),'available');           // own slot is free to pick again (1 of 2)
  const reversed=withoutOwn([{...w,mine:true},{...w,mine:false}],...own);
  assert.equal(reversed.length,1);assert.equal(reversed[0].mine,false);
});
