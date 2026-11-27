import test from 'node:test';
import assert from 'node:assert/strict';
import { bookingMessage, waLink } from '../public/notify.js';

const HEAD = 'Hi Chandu, I have booked an interview slot on Orbit.';
const ist = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - 19800000; // IST wall clock -> epoch ms
const base = { name: 'Riya S', company: 'Acme', round: 'Technical' };

test('bookingMessage: exact text with and without notes', () => {
  const start = ist(2026, 12, 18, 10, 0), end = ist(2026, 12, 18, 11, 0);
  const lines = [HEAD, 'Name: Riya S', 'Company: Acme', 'Round: Technical', 'Date: Fri, 18 Dec 2026', 'Time: 10:00 am - 11:00 am IST', 'Duration: 1 hour'];
  assert.equal(bookingMessage({ ...base, start, end }), lines.join('\n'));
  assert.equal(bookingMessage({ ...base, start, end, notes: '   ' }), lines.join('\n'));
  assert.equal(bookingMessage({ ...base, start, end, notes: ' Bring ID ' }), [...lines, 'Notes: Bring ID'].join('\n'));
});

test('bookingMessage: duration wording and pm times', () => {
  const start = ist(2026, 12, 18, 14, 30);
  const cases = [[30, '30 minutes'], [45, '45 minutes'], [60, '1 hour'], [75, '1 hour 15 minutes'], [90, '1 hour 30 minutes'], [120, '2 hours']];
  for (const [m, label] of cases) {
    const msg = bookingMessage({ ...base, start, end: start + m * 60000 });
    assert.ok(msg.endsWith(`Duration: ${label}`), msg);
    assert.ok(msg.includes('Time: 2:30 pm - '), msg);
  }
  assert.ok(bookingMessage({ ...base, start, end: start + 45 * 60000 }).includes('Time: 2:30 pm - 3:15 pm IST'));
});

test('bookingMessage: 11:30 pm booking ending at midnight keeps the IST start date', () => {
  const start = ist(2026, 12, 18, 23, 30), end = ist(2026, 12, 19, 0, 0);
  const msg = bookingMessage({ ...base, start, end });
  assert.ok(msg.includes('Date: Fri, 18 Dec 2026'));
  assert.ok(msg.includes('Time: 11:30 pm - 12:00 am IST'));
  assert.ok(msg.endsWith('Duration: 30 minutes'));
});

test('bookingMessage: notes are truncated to 200 characters with an ellipsis', () => {
  const start = ist(2026, 12, 18, 10, 0), end = start + 3600000;
  const exact = bookingMessage({ ...base, start, end, notes: 'x'.repeat(200) });
  assert.ok(exact.endsWith(`Notes: ${'x'.repeat(200)}`));
  const long = bookingMessage({ ...base, start, end, notes: 'y'.repeat(500) }).split('\n').pop();
  assert.equal(long, `Notes: ${'y'.repeat(199)}…`);
  assert.equal(long.length - 'Notes: '.length, 200);
});

test('waLink: encodes special characters, newlines and non-ASCII', () => {
  const text = 'A&B #1 100%\nline2 తెలుగు 🚀';
  const url = waLink('919876543210', text);
  assert.ok(url.startsWith('https://wa.me/919876543210?text='));
  const q = url.split('?text=')[1];
  assert.ok(!/[&# \n]/.test(q));
  assert.ok(q.includes('A%26B%20%231%20100%25%0Aline2'));
  assert.equal(decodeURIComponent(q), text);
  const msg = bookingMessage({ ...base, company: 'Café 🚀 & Co #1', start: ist(2026, 12, 18, 10, 0), end: ist(2026, 12, 18, 11, 0), notes: '100% sure\nsecond line' });
  assert.equal(decodeURIComponent(waLink('919876543210', msg).split('?text=')[1]), msg);
});

test('waLink: number handling', () => {
  assert.equal(waLink('919876543210', 'hi'), 'https://wa.me/919876543210?text=hi');
  assert.equal(waLink('+91 98765 43210', 'hi'), 'https://wa.me/919876543210?text=hi');
  // waLink only strips non-digits; the India 91 prefix for 10-digit numbers is added server-side (see http.test.mjs).
  assert.equal(waLink('9876543210', 'hi'), 'https://wa.me/9876543210?text=hi');
  for (const bad of [null, undefined, '', 'abc', '123', '1'.repeat(16)]) assert.equal(waLink(bad, 'hi'), 'https://wa.me/?text=hi');
});
