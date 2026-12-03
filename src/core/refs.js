// Rewriting the cell references in a formula's text: the fill handle shifts them, inserting
// and deleting rows or columns moves them. Everything else in the text is left as typed.

import { tokenize } from './formula.js';
import { ADDR_RE, colIdx, colName } from './util.js';

const isOp = (t, v) => t && t.t === 'op' && t.v === v;

// the address a token stands for: {c, r, pc, pr} (column, row, and whether $ pins them), or null.
// A bare word is an address when it isn't a name; as a range end either case is an address.
function addrOf(toks, j, names) {
  const t = toks[j];
  if (!t) return null;
  if (t.t === 'ref') {
    const m = /^(\$?)([A-Za-z]{1,2})(\$?)(\d+)$/.exec(t.s);
    return { c: colIdx(m[2].toUpperCase()), r: +m[4] - 1, pc: !!m[1], pr: !!m[3] };
  }
  if (t.t !== 'id' || isOp(toks[j + 1], '(') || names.has(t.v)) return null;
  const w = isOp(toks[j - 1], ':') || isOp(toks[j + 1], ':') ? t.v.toUpperCase() : t.v;
  if (!ADDR_RE.test(w)) return null;
  const m = /^([A-Z]+)(\d+)$/.exec(w);
  return { c: colIdx(m[1]), r: +m[2] - 1, pc: false, pr: false };
}
const text = (a, p) => (a.pc ? '$' : '') + colName(p[0]) + (a.pr ? '$' : '') + (p[1] + 1);

// fn(c, r, a, role) -> [c, r], or null for a reference that no longer exists (#REF!).
// `a` says which parts are $-pinned; `role` is set for a range end: {c, r} each 'lo' or 'hi',
// saying which side of the range this end is on in each direction. A range whose ends cross
// after mapping is gone too. Text that doesn't tokenize is returned unchanged.
export function rewriteRefs(src, names, fn) {
  let toks;
  try { toks = tokenize(src); } catch (e) { return src; }
  let out = '', at = 0;
  const put = (from, to, s) => { out += src.slice(at, from) + s; at = to; };
  for (let j = 0; j < toks.length; j++) {
    const a = addrOf(toks, j, names);
    if (!a) continue;
    const t = toks[j];
    if (isOp(toks[j + 1], ':')) {
      const b = addrOf(toks, j + 2, names);
      if (b) {
        const ra = { c: a.c <= b.c ? 'lo' : 'hi', r: a.r <= b.r ? 'lo' : 'hi' };
        const rb = { c: ra.c === 'lo' ? 'hi' : 'lo', r: ra.r === 'lo' ? 'hi' : 'lo' };
        if (a.c === b.c) rb.c = 'hi';
        if (a.r === b.r) rb.r = 'hi';
        const pa = fn(a.c, a.r, a, ra), pb = fn(b.c, b.r, b, rb), tb = toks[j + 2];
        const lo = (p, q, i, role) => role[i ? 'r' : 'c'] === 'lo' ? p[i] <= q[i] : q[i] <= p[i];
        const ok = pa && pb && pa[0] >= 0 && pa[1] >= 0 && pb[0] >= 0 && pb[1] >= 0 && lo(pa, pb, 0, ra) && lo(pa, pb, 1, ra);
        put(t.i, tb.i + tb.s.length, ok ? text(a, pa) + ':' + text(b, pb) : '#REF!');
        j += 2; continue;
      }
    }
    const p = fn(a.c, a.r, a, null);
    put(t.i, t.i + t.s.length, p && p[0] >= 0 && p[1] >= 0 ? text(a, p) : '#REF!');
  }
  return out + src.slice(at);
}
