// Sheet files: the JSON format used by Export and Import. No DOM, so it can be tested in Node.

export const FORMAT = 'implicit-sheet';
export const VERSION = 2;    // 2: decision variables (cell.opt = {lo?, hi?})

export function toFile({ sheet, lastMatch = {}, mode, view }) {
  const out = { format: FORMAT, version: VERSION, sheet, lastMatch };
  if (mode) out.mode = mode;
  if (view) out.view = view;
  return JSON.stringify(out, null, 1);
}

// Returns {sheet, lastMatch, mode?, view?} or throws an Error with a message fit for the user.
export function fromFile(text) {
  let d;
  try { d = JSON.parse(text); } catch (e) { throw new Error('Not a sheet file (invalid JSON)'); }
  if (!d || typeof d !== 'object' || d.format !== FORMAT) throw new Error('Not an Implicit Sheet file');
  if (typeof d.version !== 'number' || d.version > VERSION) throw new Error(`Unsupported sheet file version ${d.version}`);
  if (!d.sheet || typeof d.sheet !== 'object' || Array.isArray(d.sheet)) throw new Error('Sheet file has no cells');
  const sheet = {};
  for (const [k, c] of Object.entries(d.sheet)) {
    if (!/^[A-Z]+[0-9]+$/.test(k) || !c || typeof c !== 'object') throw new Error(`Bad cell ${k} in sheet file`);
    const cell = {};
    if (typeof c.name === 'string') cell.name = c.name;
    if (typeof c.formula === 'string') cell.formula = c.formula;
    if (typeof c.value === 'number' && Number.isFinite(c.value)) cell.value = c.value;
    if (typeof c.fixed === 'boolean') cell.fixed = c.fixed;
    if (c.opt && typeof c.opt === 'object' && cell.value != null) {
      cell.opt = {};
      for (const b of ['lo', 'hi']) if (typeof c.opt[b] === 'number' && Number.isFinite(c.opt[b])) cell.opt[b] = c.opt[b];
      cell.fixed = true;
    }
    sheet[k] = cell;
  }
  const lastMatch = d.lastMatch && typeof d.lastMatch === 'object' ? d.lastMatch : {};
  const res = { sheet, lastMatch };
  if (typeof d.mode === 'string') res.mode = d.mode;
  if (d.view && typeof d.view === 'object') res.view = d.view;
  return res;
}

// A file name like "pipe-heater-2026-12-02.json", from the sheet's A1 title if it has one.
export function fileName(sheet, date = new Date()) {
  const title = (sheet.A1 && !sheet.A1.formula && sheet.A1.value == null && sheet.A1.name) || 'implicit-sheet';
  const slug = title.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'implicit-sheet';
  const ymd = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  return `${slug}-${ymd}.json`;
}
