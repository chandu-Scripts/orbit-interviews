// Helpers for "Download my data". Times are exported as ISO-8601 with the IST offset.
const IST_MS = 19800000;
export const istIso = ms => new Date(Number(ms) + IST_MS).toISOString().replace(/\.\d{3}Z$/, '+05:30');

// Quote CSV cells, and neutralise spreadsheet formula injection (=, +, -, @, tab, CR) by prefixing a quote.
export function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function interviewsCsv(interviews) {
  const header = ['Company', 'Round', 'Start (IST)', 'End (IST)', 'Status', 'Notes', 'Last updated (IST)'];
  const rows = interviews.map(i => [i.company, i.round, istIso(i.start), istIso(i.end), i.status, i.notes, istIso(i.updated)]);
  return [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function exportJson(data) {
  return JSON.stringify({
    exported_at: istIso(data.exported_at),
    account: { ...data.account, created: istIso(data.account.created) },
    interviews: data.interviews.map(i => ({ ...i, start: istIso(i.start), end: istIso(i.end), updated: istIso(i.updated) }))
  }, null, 2);
}
