// Inserting and deleting rows and columns, as in Excel: the cells after the change move, and
// every formula's references follow them. No DOM, so it can be tested in Node.

import { rewriteRefs } from './refs.js';
import { mk, splitKey } from './util.js';

// axis 'row' or 'col'; at: 0-based index. n > 0 inserts n before `at`; n < 0 deletes -n from `at`.
// Returns {sheet, lastMatch}, both new objects.
//  - insert: references at or after `at` move, $-pinned ones too, so a range spanning `at` grows;
//  - delete: references to deleted cells become #REF!, a range losing an end shrinks to the
//    cells that remain, and a range that is entirely deleted becomes #REF!.
export function shiftSheet(sheet, lastMatch, axis, at, n, names = new Map()) {
  const i = axis === 'row' ? 1 : 0, side = i ? 'r' : 'c';
  const move = v => n > 0 ? (v >= at ? v + n : v) : v < at ? v : v >= at - n ? v + n : null;
  const mapCell = (c, r) => { const p = [c, r], v = move(p[i]); if (v == null) return null; p[i] = v; return p; };
  const mapRef = (c, r, a, role) => {
    const p = [c, r]; let v = move(p[i]);
    if (v == null && role) v = role[side] === 'lo' ? at : at - 1;   // a deleted range end moves to the nearest kept cell
    if (v == null) return null;
    p[i] = v; return p;
  };
  const mapKey = k => {       // "B7", or an equation id "B7~2", or a hidden variable "B7.s1"
    const m = /^([A-Z]+\d+)(.*)$/.exec(k); if (!m) return k;
    const p = mapCell(...splitKey(m[1]));
    return p ? mk(...p) + m[2] : null;
  };
  const out = {};
  for (const [k, c] of Object.entries(sheet)) {
    const k2 = mapKey(k); if (!k2) continue;
    const c2 = { ...c };
    if (c.formula) c2.formula = rewriteRefs(c.formula, names, mapRef);
    out[k2] = c2;
  }
  const lm = {};
  for (const [e, v] of Object.entries(lastMatch || {})) { const e2 = mapKey(e), v2 = mapKey(v); if (e2 && v2) lm[e2] = v2; }
  return { sheet: out, lastMatch: lm };
}
