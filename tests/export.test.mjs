import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, interviewsCsv, istIso } from '../lib/export.mjs';

test('csvCell quotes special characters and neutralises formula injection',()=>{
  assert.equal(csvCell('plain'),'plain');
  assert.equal(csvCell('a,b'),'"a,b"');
  assert.equal(csvCell('say "hi"'),'"say ""hi"""');
  assert.equal(csvCell('line\nbreak'),'"line\nbreak"');
  for(const bad of ['=1+1','+1','-1','@SUM(A1)'])assert.ok(csvCell(bad).startsWith("'"),bad);
});
test('times export as IST ISO-8601',()=>{
  assert.equal(istIso(Date.parse('2026-11-07T04:30:00Z')),'2026-11-07T10:00:00+05:30');
  const csv=interviewsCsv([{company:'=cmd',round:'R1',start:Date.parse('2026-11-07T04:30:00Z'),end:Date.parse('2026-11-07T05:15:00Z'),status:'scheduled',notes:'n',updated:Date.parse('2026-11-06T00:00:00Z')}]);
  assert.match(csv,/^Company,Round,Start \(IST\)/);assert.match(csv,/'=cmd,R1,2026-11-07T10:00:00\+05:30,2026-11-07T10:45:00\+05:30/);
});
