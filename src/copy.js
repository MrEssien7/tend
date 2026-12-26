// A person's own copy of everything they wrote, as a spreadsheet file. Pure.
const cell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // a spreadsheet would run it as a formula
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

export function toCsv({ plants, checks, previous }) {
  const rows = [['Plant', 'Kind', 'Room', 'Days between checks', 'Notes', 'Checked', 'Result', 'Note']];
  for (const p of plants) {
    const about = [p.name, p.species, p.room, p.check_interval_days, p.notes];
    const mine = [...checks, ...previous.map((c) => ({ ...c, note: 'in its last home' }))].filter((c) => c.plant_id === p.id).sort((a, b) => new Date(a.checked_at) - new Date(b.checked_at));
    if (!mine.length) rows.push([...about, '', '', '']);
    for (const c of mine) rows.push([...about, new Date(c.checked_at).toLocaleString('en-CA'), c.result === 'watered' ? 'Dry, watered' : 'Moist, left', c.note]);
  }
  // Plants you gave away belong to somebody else now, but the days you checked them are still yours.
  const have = new Set(plants.map((p) => p.id));
  for (const c of checks.filter((k) => !have.has(k.plant_id)).sort((a, b) => new Date(a.checked_at) - new Date(b.checked_at))) {
    rows.push(['A plant you gave away', '', '', '', '', new Date(c.checked_at).toLocaleString('en-CA'), c.result === 'watered' ? 'Dry, watered' : 'Moist, left', c.note]);
  }
  return `\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
