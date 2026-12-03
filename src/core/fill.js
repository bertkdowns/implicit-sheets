// Filling, as when dragging a spreadsheet's fill handle: copy a cell to others, shifting
// its formula's relative references. No DOM, so it can be tested in Node.

import { tokenize } from './formula.js';
import { ADDR_RE, colIdx, colName, splitKey } from './util.js';

// Shift every relative address in a formula by dc columns and dr rows. Names stay put (they
// work like Excel's named cells); $ pins a column or a row. A reference pushed off the sheet
// becomes #REF!, so the cell shows an error, as in Excel. Text that doesn't tokenize is left alone.
export function shiftFormula(src, dc, dr, names = new Map()) {
  let toks;
  try { toks = tokenize(src); } catch (e) { return src; }
  const isOp = (t, v) => t && t.t === 'op' && t.v === v;
  let out = '', at = 0;
  toks.forEach((t, j) => {
    let addr = null;      // [colPinned, col, rowPinned, row]
    if (t.t === 'ref') {
      const m = /^(\$?)([A-Za-z]{1,2})(\$?)(\d+)$/.exec(t.s);
      addr = [!!m[1], m[2], !!m[3], m[4]];
    } else if (t.t === 'id' && !isOp(toks[j + 1], '(') && !names.has(t.v)) {
      // a bare word is an address when it isn't a name; in a range either case is an address
      const inRange = isOp(toks[j - 1], ':') || isOp(toks[j + 1], ':');
      const w = inRange ? t.v.toUpperCase() : t.v;
      if (ADDR_RE.test(w)) { const m = /^([A-Z]+)(\d+)$/.exec(w); addr = [false, m[1], false, m[2]]; }
    }
    if (!addr) return;
    const [cp, col, rp, row] = addr;
    const c = colIdx(col.toUpperCase()) + (cp ? 0 : dc), r = +row - 1 + (rp ? 0 : dr);
    const rep = c < 0 || r < 0 ? '#REF!' : (cp ? '$' : '') + colName(c) + (rp ? '$' : '') + (r + 1);
    out += src.slice(at, t.i) + rep; at = t.i + t.s.length;
  });
  return out + src.slice(at);
}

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
