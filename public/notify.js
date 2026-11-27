// Pure helpers for the booking WhatsApp message (no DOM; shared with tests).
const TZ = 'Asia/Kolkata';
const dateFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const dateText = ms => { const p = Object.fromEntries(dateFmt.formatToParts(ms).map(x => [x.type, x.value])); return `${p.weekday}, ${p.day} ${p.month} ${p.year}`; };
const timeFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true });

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const durationWords = m => {
  const h = Math.floor(m / 60), r = m % 60;
  return [h && plural(h, 'hour'), r && plural(r, 'minute')].filter(Boolean).join(' ') || '0 minutes';
};

export function bookingMessage({ name, company, round, start, end, notes }) {
  const lines = [
    'Hi Chandu, I have booked an interview slot on Orbit.',
    `Name: ${name}`,
    `Company: ${company}`,
    `Round: ${round}`,
    `Date: ${dateText(start)}`,
    `Time: ${timeFmt.format(start)} - ${timeFmt.format(end)} IST`,
    `Duration: ${durationWords(Math.round((end - start) / 60000))}`
  ];
  const note = String(notes ?? '').trim();
  if (note) lines.push(`Notes: ${note.length > 200 ? note.slice(0, 199) + '…' : note}`);
  return lines.join('\n');
}

export function waLink(number, text) {
  const digits = String(number ?? '').replace(/\D/g, '');
  const ok = digits.length >= 10 && digits.length <= 15;
  return `https://wa.me/${ok ? digits : ''}?text=${encodeURIComponent(text)}`;
}
