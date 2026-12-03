/** Text for spreadsheets. Values that a spreadsheet would run as a formula get a ' in front. */
export const toCsv = (rows: (string | number)[][]) => rows.map(r => r.map(c => { const t = String(c); return '"' + (/^[=+\-@\t\r]/.test(t) && !/^[-+]?\d/.test(t) ? "'" + t : t).replace(/"/g, '""') + '"'; }).join(',')).join('\n');
