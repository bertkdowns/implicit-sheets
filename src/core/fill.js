// Filling, as when dragging a spreadsheet's fill handle: copy a cell to others, shifting
// its formula's relative references. No DOM, so it can be tested in Node.

import { rewriteRefs } from './refs.js';
import { colName, splitKey } from './util.js';

// Shift every relative address in a formula by dc columns and dr rows. Names stay put (they
// work like Excel's named cells); $ pins a column or a row. A reference pushed off the sheet
// becomes #REF!, so the cell shows an error, as in Excel.
export const shiftFormula = (src, dc, dr, names = new Map()) =>
  rewriteRefs(src, names, (c, r, a) => [c + (a.pc ? 0 : dc), r + (a.pr ? 0 : dr)]);

// The cell that filling from `from` would put at `to`, or null for an empty cell.
// A formula is copied shifted, as a free cell; a number keeps its fixed / optimised spec;
// text is copied as text. Value and formula cells don't copy their name: names must be unique.
export function filledCell(sheet, from, to, names) {
  const c = sheet[from];
  if (!c) return null;
  const [c0, r0] = splitKey(from), [c1, r1] = splitKey(to);
  if (c.formula) return { formula: shiftFormula(c.formula, c1 - c0, r1 - r0, names), fixed: false };
  if (typeof c.value === 'number') {
    const out = { value: c.value, fixed: !!c.fixed };
    if (c.opt) out.opt = { ...c.opt };
    return out;
  }
  return c.name ? { name: c.name } : null;
}

// The cells a drag from `from` to `to` fills: a run along whichever axis moved further, as in Excel.
export function fillTargets(from, to) {
  const [c0, r0] = splitKey(from), [c1, r1] = splitKey(to), out = [];
  if (Math.abs(r1 - r0) >= Math.abs(c1 - c0)) for (let r = Math.min(r0, r1); r <= Math.max(r0, r1); r++) { if (r !== r0) out.push(colName(c0) + (r + 1)); }
  else for (let c = Math.min(c0, c1); c <= Math.max(c0, c1); c++) { if (c !== c0) out.push(colName(c) + (r0 + 1)); }
  return out;
}
// Double-clicking the fill handle fills down as far as the column beside it has cells
// (the left one, else the right one), as in Excel. Returns the last row's address, or null.
export function fillDownEnd(sheet, from, rows) {
  const [c, r] = splitKey(from);
  for (const nc of [c - 1, c + 1]) {
    if (nc < 0) continue;
    let end = r;
    while (end + 1 < rows && sheet[colName(nc) + (end + 2)]) end++;
    if (end > r) return colName(c) + (end + 1);
  }
  return null;
}
