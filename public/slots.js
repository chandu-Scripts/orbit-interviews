// Pure helpers shared by the browser UI and the tests (no DOM access).
export const SLOT_MS = 1800000;       // 30-minute slots
export const FIRST_SLOT_MIN = 0;      // first slot starts at 12:00 am (00:00) IST
export const SLOT_COUNT = 48;         // the whole day: 12:00 am to 11:30 pm, the last slot ends at midnight

// Maximum number of simultaneous intervals inside [start, end).
export function peakIn(intervals, start, end) {
  const events = intervals.filter(x => x.start < end && x.end > start)
    .flatMap(x => [[Math.max(x.start, start), 1], [Math.min(x.end, end), -1]])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let n = 0, max = 0;
  for (const [, d] of events) { n += d; max = Math.max(n, max); }
  return max;
}

// 'past' wins over 'booked': a past slot can no longer be booked either way.
// An interval flagged `mine` (the viewer's own interview) always reads as booked: nobody can hold two interviews at once.
export function slotState(start, intervals, capacity, now) {
  if (start < now) return 'past';
  if (intervals.some(x => x.mine && x.start < start + SLOT_MS && x.end > start)) return 'booked';
  return peakIn(intervals, start, start + SLOT_MS) >= capacity ? 'booked' : 'available';
}

export const dayStart = day => Date.parse(`${day}T00:00:00+05:30`);

export function daySlots(day, intervals, capacity, now) {
  const base = dayStart(day);
  return Array.from({ length: SLOT_COUNT }, (_, i) => {
    const start = base + (FIRST_SLOT_MIN + i * 30) * 60000;
    return { start, state: slotState(start, intervals, capacity, now) };
  });
}

// Monday-first weeks for a month (month is 1-12). Cells are 'YYYY-MM-DD' strings or null padding.
export function monthGrid(year, month) {
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const pad = n => String(n).padStart(2, '0');
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${year}-${pad(month)}-${pad(i + 1)}`)];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

// The window an interview occupies on the grid: start rounded down, end rounded up to the half hour.
export const occupiedWindow = (start, end) => ({ start: Math.floor(start / SLOT_MS) * SLOT_MS, end: Math.ceil(end / SLOT_MS) * SLOT_MS });

// Availability includes the interview being edited; drop its own occupied window so it does not block itself.
export function withoutOwn(intervals, start, end) {
  const own = occupiedWindow(start, end);
  const same = x => x.start === own.start && x.end === own.end;
  const mine = intervals.findIndex(x => same(x) && x.mine); // with capacity > 1 drop the viewer's own interval, not another candidate's
  const i = mine >= 0 ? mine : intervals.findIndex(same);
  return i < 0 ? intervals : [...intervals.slice(0, i), ...intervals.slice(i + 1)];
}

// Number of consecutive available slots starting at `index`; stops at the end of the day (the 11:30 pm slot has a run of at most 1).
export function freeRun(slots, index) {
  let n = 0;
  for (let i = index; i >= 0 && i < slots.length && slots[i].state === 'available'; i++) n++;
  return n;
}

// Duration choices in minutes; an existing odd duration (for example 75) is kept as an extra option.
export function durationOptions(current = 0) {
  const base = [30, 45, 60, 90, 120];
  return current && !base.includes(current) ? [...base, current].sort((a, b) => a - b) : base;
}

export const durationLabel = m => m < 60 ? `${m}m` : m % 30 === 0 ? `${m / 60}h` : `${Math.floor(m / 60)}h ${m % 60}m`;
