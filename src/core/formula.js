// Formula language: tokenizer, parser, evaluator, and name resolution.

import { ADDR_RE, mk, splitKey } from './util.js';

export const FN = {
  SQRT: a => Math.sqrt(a[0]), EXP: a => Math.exp(a[0]), LN: a => Math.log(a[0]), LOG10: a => Math.log10(a[0]),
  LOG: a => a.length > 1 ? Math.log(a[0]) / Math.log(a[1]) : Math.log10(a[0]),
  SIN: a => Math.sin(a[0]), COS: a => Math.cos(a[0]), TAN: a => Math.tan(a[0]),
  ASIN: a => Math.asin(a[0]), ACOS: a => Math.acos(a[0]), ATAN: a => Math.atan(a[0]),
  PI: () => Math.PI, POWER: a => Math.pow(a[0], a[1]),
  SUM: a => a.reduce((s, x) => s + x, 0), AVERAGE: a => a.reduce((s, x) => s + x, 0) / a.length,
  // non-smooth: never evaluated directly, they are lowered to complementarity first
  MIN: a => Math.min(...a), MAX: a => Math.max(...a), ABS: a => Math.abs(a[0]), IF: () => NaN,
};
export function tokenize(s) {
  const toks = []; let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    const rest = s.slice(i); let m;
    // a $ makes an address explicit ($T$1, $T1, T$1)
    if ((m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(rest))) { toks.push({ t: 'num', v: parseFloat(m[0]), i, s: m[0] }); i += m[0].length; continue; }
    if ((m = /^(?:\$([A-Za-z]{1,2})\$?(\d+)|([A-Za-z]{1,2})\$(\d+))(?![A-Za-z0-9_(])/.exec(rest))) { toks.push({ t: 'ref', v: (m[1] || m[3]).toUpperCase() + (m[2] || m[4]), i, s: m[0] }); i += m[0].length; continue; }
    // a bare word: a function if followed by "(", otherwise a name, otherwise an address
    if ((m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest))) { toks.push({ t: 'id', v: m[0], i, s: m[0] }); i += m[0].length; continue; }
    const two = rest.slice(0, 2);
    if (two === '==' || two === '<=' || two === '>=') { toks.push({ t: 'op', v: two, i, s: two }); i += 2; continue; }
    if ('+-*/^(),:<>'.includes(ch)) { toks.push({ t: 'op', v: ch, i, s: ch }); i++; continue; }
    throw new Error(`Unexpected '${ch}'`);
  }
  return toks;
}
export function parseFormula(src) {
  const toks = tokenize(src); let p = 0;
  const isOp = v => toks[p] && toks[p].t === 'op' && toks[p].v === v;
  const eat = v => { if (!isOp(v)) throw new Error(`Expected '${v}'`); p++; };
  const expr = () => { let l = term(); while (isOp('+') || isOp('-')) { const op = toks[p++].v; l = { t: 'bin', op, l, r: term() }; } return l; };
  const term = () => { let l = unary(); while (isOp('*') || isOp('/')) { const op = toks[p++].v; l = { t: 'bin', op, l, r: unary() }; } return l; };
  const unary = () => { if (isOp('-')) { p++; return { t: 'neg', x: unary() }; } if (isOp('+')) { p++; return unary(); } return power(); };
  const power = () => { const b = primary(); if (isOp('^')) { p++; return { t: 'bin', op: '^', l: b, r: unary() }; } return b; };
  const arg = () => { const l = expr(); for (const op of ['<=', '>=', '<', '>']) if (isOp(op)) { p++; return { t: 'cmp', op, l, r: expr() }; } return l; };
  function primary() {
    const tk = toks[p]; if (!tk) throw new Error('Unexpected end of formula');
    if (tk.t === 'num') { p++; return { t: 'num', v: tk.v }; }
    // a range: two cells joined by ':' (A4:A8, $A$4:$A$8, a4:a8, or names: first:last), resolved later
    const endOf = t => t && (t.t === 'ref' ? { t: 'ref', r: t.v } : t.t === 'id' ? { t: 'word', w: t.v } : null);
    if ((tk.t === 'ref' || tk.t === 'id') && toks[p + 1] && toks[p + 1].t === 'op' && toks[p + 1].v === ':') {
      const a = endOf(tk), b = endOf(toks[p + 2]);
      if (!b || (toks[p + 3] && toks[p + 3].t === 'op' && toks[p + 3].v === '(')) throw new Error('Ranges need two cells, e.g. A4:A8');
      p += 3; return { t: 'range', ra: a, rb: b };
    }
    if (tk.t === 'ref') { p++; return { t: 'ref', r: tk.v }; }
    if (tk.t === 'id') {
      p++;
      const name = tk.v.toUpperCase();
      if (!isOp('(')) return { t: 'word', w: tk.v };      // resolved once the sheet's names are known
      if (OBJ_FN[name]) {
        eat('('); const x = expr(); eat(')');
        return { t: 'obj', sense: OBJ_FN[name], x };
      }
      if (!FN[name]) throw new Error(`Unknown function ${tk.v}`);
      eat('('); const args = [];
      if (!isOp(')')) { args.push(arg()); while (isOp(',')) { p++; args.push(arg()); } }
      eat(')'); return { t: 'fn', name, args };
    }
    if (isOp('(')) { p++; const e = expr(); eat(')'); return e; }
    throw new Error(`Unexpected '${tk.v}'`);
  }
  const lhs = expr();
  const end = () => { if (p < toks.length) throw new Error(`Unexpected '${toks[p].v}'`); };
  let out = lhs;
  if (isOp('==')) { p++; out = { t: 'eq', lhs, rhs: expr() }; }
  else for (const op of ['<=', '>=', '<', '>']) if (isOp(op)) { p++; out = { t: 'ineq', op: op[0] === '<' ? '<=' : '>=', lhs, rhs: expr() }; break; }
  end();
  // MINIMIZE(…) / MAXIMIZE(…) must be the whole formula
  if (out.t === 'obj') { if (hasObj(out.x)) throw new Error('Only one MINIMIZE/MAXIMIZE per formula'); }
  else if (hasObj(out.t === 'eq' || out.t === 'ineq' ? { t: 'bin', l: out.lhs, r: out.rhs } : out)) throw new Error('MINIMIZE/MAXIMIZE must be the whole formula');
  return out;
}
export const OBJ_FN = { MINIMIZE: 'min', MINIMISE: 'min', MAXIMIZE: 'max', MAXIMISE: 'max' };
function hasObj(n) {
  if (!n || typeof n !== 'object') return false;
  if (n.t === 'obj') return true;
  return hasObj(n.l) || hasObj(n.r) || hasObj(n.x) || (n.args || []).some(hasObj);
}
export function expandRange(a, b) {
  const [c1, r1] = splitKey(a), [c2, r2] = splitKey(b), out = [];
  for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) out.push(mk(c, r));
  return out;
}
export function refsOf(n, set) {
  if (n.t === 'ref') set.add(n.r);
  else if (n.t === 'range') expandRange(n.a, n.b).forEach(k => set.add(k));
  else if (n.t === 'bin' || n.t === 'cmp') { refsOf(n.l, set); refsOf(n.r, set); }
  else if (n.t === 'neg') refsOf(n.x, set);
  else if (n.t === 'fn') n.args.forEach(a => refsOf(a, set));
  return set;
}
export function evalAst(n, get) {
  switch (n.t) {
    case 'num': return n.v;
    case 'ref': return get(n.r);
    case 'range': case 'cmp': return NaN;
    case 'neg': return -evalAst(n.x, get);
    case 'bin': {
      const a = evalAst(n.l, get), b = evalAst(n.r, get);
      return n.op === '+' ? a + b : n.op === '-' ? a - b : n.op === '*' ? a * b : n.op === '/' ? a / b : Math.pow(a, b);
    }
    case 'fn': {
      const vals = [];
      for (const a of n.args) { if (a.t === 'range') expandRange(a.a, a.b).forEach(k => vals.push(get(k))); else vals.push(evalAst(a, get)); }
      return FN[n.name](vals);
    }
  }
}
// names -> cell addresses. A bare word is a name if the sheet defines it (names are
// case-sensitive), otherwise an uppercase address like B7; $B$7 is always the address.
export function resolve(n, names) {
  switch (n.t) {
    case 'word': {
      if (names.has(n.w)) return { t: 'ref', r: names.get(n.w) };
      if (ADDR_RE.test(n.w)) return { t: 'ref', r: n.w };
      if (FN[n.w.toUpperCase()]) throw new Error(`${n.w} is a function: write ${n.w}(…)`);
      if (ADDR_RE.test(n.w.toUpperCase())) throw new Error(`Unknown name ${n.w} (addresses are uppercase: ${n.w.toUpperCase()})`);
      throw new Error(`Unknown name ${n.w}`);
    }
    case 'neg': return { t: 'neg', x: resolve(n.x, names) };
    case 'bin': case 'cmp': return { ...n, l: resolve(n.l, names), r: resolve(n.r, names) };
    case 'obj': return { ...n, x: resolve(n.x, names) };
    case 'fn': return { ...n, args: n.args.map(a => resolve(a, names)) };
    case 'range': return { t: 'range', a: rangeEnd(n.ra, names), b: rangeEnd(n.rb, names) };
    default: return n;
  }
}
// a range end is a cell: a name, else an address in either case ($A$4 is always the address)
function rangeEnd(e, names) {
  if (e.t === 'ref') return e.r;
  if (names.has(e.w)) return names.get(e.w);
  if (ADDR_RE.test(e.w.toUpperCase())) return e.w.toUpperCase();
  throw new Error(`Unknown name ${e.w} in range`);
}
// Replace every range by the cells in it, as separate arguments, keeping only the cells
// keep(k) accepts. Like Excel, SUM(A1:A9) skips blank and text cells. Ranges are only
// allowed as function arguments, so they only ever appear in a function's argument list.
export function expandRanges(n, keep) {
  switch (n.t) {
    case 'neg': return { t: 'neg', x: expandRanges(n.x, keep) };
    case 'bin': case 'cmp': return { ...n, l: expandRanges(n.l, keep), r: expandRanges(n.r, keep) };
    case 'fn': return { ...n, args: n.args.flatMap(a => a.t === 'range' ? expandRange(a.a, a.b).filter(keep).map(r => ({ t: 'ref', r })) : [expandRanges(a, keep)]) };
    default: return n;
  }
}
export const astCache = new Map();
export function parseCached(src) {
  if (!astCache.has(src)) { try { astCache.set(src, { ast: parseFormula(src) }); } catch (e) { astCache.set(src, { err: e.message }); } }
  return astCache.get(src);
}
