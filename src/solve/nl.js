// AMPL .nl export
// Square system → NLP for POUNCE. Fixed cells and variables outside the block are inlined as
// constants. The WebAssembly build refuses declared complementarity pairs, so each u ⊥ v is
// written as bounds u, v ≥ 0 plus a penalty objective Σ u·v (minimised to zero at a solution).
//
// opts (optimisation): { objective: {ast, sense: 'min'|'max'}, ineqs: [{lhs, rhs, op: '<='|'>='}],
//   bounds: {key: {lo, hi}}, rho }. The objective replaces the dummy one; the complementarity
// penalty is then added with weight rho (subtracted when maximising).

import { expandRange } from '../core/formula.js';
import { R } from '../core/lowering.js';

import { finite, isAux } from '../core/util.js';
import { getVal, makeGetter } from './numerics.js';

export const NL_UNARY = { SQRT: 'o39', EXP: 'o44', LN: 'o43', LOG10: 'o42', SIN: 'o41', COS: 'o46', TAN: 'o38', ASIN: 'o51', ACOS: 'o53', ATAN: 'o49' };
export const NL_BIN = { '+': 'o0', '-': 'o1', '*': 'o2', '/': 'o3', '^': 'o5' };
export function writeNL(M, eqIdxs, keys, opts = {}) {
  const vi = new Map(keys.map((k, i) => [k, i])), get = makeGetter(M);
  const num = v => { if (!finite(v)) throw new Error('non-finite constant'); return 'n' + String(v); };
  function ex(n, out, used) {
    switch (n.t) {
      case 'num': out.push(num(n.v)); return;
      case 'ref': {
        if (vi.has(n.r)) { const i = vi.get(n.r); out.push('v' + i); used.add(i); return; }
        const v = get(n.r); if (!finite(v)) throw new Error(`${n.r} has no value`); out.push(num(v)); return;
      }
      case 'neg': out.push('o16'); ex(n.x, out, used); return;
      case 'bin': out.push(NL_BIN[n.op]); ex(n.l, out, used); ex(n.r, out, used); return;
      case 'fn': {
        const nm = n.name;
        if (NL_UNARY[nm]) { out.push(NL_UNARY[nm]); ex(n.args[0], out, used); return; }
        if (nm === 'PI') { out.push(num(Math.PI)); return; }
        if (nm === 'POWER') { out.push('o5'); ex(n.args[0], out, used); ex(n.args[1], out, used); return; }
        if (nm === 'LOG') {
          if (n.args.length === 1) { out.push('o42'); ex(n.args[0], out, used); return; }
          out.push('o3', 'o43'); ex(n.args[0], out, used); out.push('o43'); ex(n.args[1], out, used); return;
        }
        if (nm === 'SUM' || nm === 'AVERAGE') {
          const items = [];
          for (const a of n.args) { if (a.t === 'range') expandRange(a.a, a.b).forEach(k => items.push(R(k))); else items.push(a); }
          if (nm === 'AVERAGE') out.push('o3');
          if (!items.length) out.push('n0');
          for (let i = 1; i < items.length; i++) out.push('o0');
          items.forEach(a => ex(a, out, used));
          if (nm === 'AVERAGE') out.push(num(Math.max(items.length, 1)));
          return;
        }
        throw new Error(`${nm} cannot be exported`);
      }
      default: throw new Error(`cannot export ${n.t}`);
    }
  }
  const cons = [], comps = [];
  for (const e of eqIdxs) {
    const q = M.eqs[e];
    if (q.kind === 'comp') { comps.push(q); continue; }
    const out = [], used = new Set();
    out.push('o1');
    if (q.kind === 'formula') { ex(R(q.home), out, used); ex(q.node.ast, out, used); }
    else { ex(q.node.lhs, out, used); ex(q.node.rhs, out, used); }
    cons.push({ out, used: [...used].sort((a, b) => a - b), type: '4 0' });
  }
  const nEq = cons.length;
  for (const q of opts.ineqs || []) {
    const out = ['o1'], used = new Set();
    ex(q.lhs, out, used); ex(q.rhs, out, used);
    cons.push({ out, used: [...used].sort((a, b) => a - b), type: q.op === '>=' ? '2 0' : '1 0' });
  }
  const n = keys.length, m = cons.length, user = opts.objective, hasObj = comps.length > 0 || !!user;
  const obj = [], objUsed = new Set();
  const penalty = () => {
    for (let i = 1; i < comps.length; i++) obj.push('o0');
    for (const q of comps) { obj.push('o2'); ex(q.node.u, obj, objUsed); ex(q.node.v, obj, objUsed); }
  };
  if (user) {
    if (comps.length) { obj.push(user.sense === 'max' ? 'o1' : 'o0'); ex(user.ast, obj, objUsed); obj.push('o2', num(opts.rho || 1)); penalty(); }
    else ex(user.ast, obj, objUsed);
  } else if (comps.length) penalty();
  else obj.push('n0');
  const nzJ = cons.reduce((s, c) => s + c.used.length, 0), gList = [...objUsed].sort((a, b) => a - b);
  const L = [];
  L.push('g3 1 1 0\t# implicit sheet');
  L.push(` ${n} ${m} 1 0 ${nEq}\t# vars, constraints, objectives, ranges, eqns`);
  L.push(` ${m} ${hasObj ? 1 : 0}\t# nonlinear constraints, objectives`);
  L.push(' 0 0\t# network constraints');
  L.push(` ${n} ${hasObj ? n : 0} ${hasObj ? n : 0}\t# nonlinear vars in constraints, objectives, both`);
  L.push(' 0 0 0 1\t# linear network vars; functions; arith, flags');
  L.push(' 0 0 0 0 0\t# discrete vars');
  L.push(` ${nzJ} ${gList.length}\t# nonzeros in Jacobian, gradients`);
  L.push(' 0 0\t# max name lengths');
  L.push(' 0 0 0 0 0\t# common exprs');
  cons.forEach((c, i) => { L.push(`C${i}`); L.push(...c.out); });
  L.push(`O0 ${user && user.sense === 'max' ? 1 : 0}`); L.push(...obj);
  L.push(`x${n}`); keys.forEach((k, i) => { const v = getVal(k); L.push(`${i} ${finite(v) ? v : 1}`); });
  if (m) { L.push('r'); cons.forEach(c => L.push(c.type)); }
  L.push('b');
  keys.forEach(k => {
    const meta = isAux(k) ? M.nodes[k].meta : opts.bounds && opts.bounds[k];
    if (!meta) L.push('3');
    else if (meta.lo == null && meta.hi == null) L.push('3');
    else if (meta.lo == null) L.push(`1 ${meta.hi}`);
    else if (meta.hi == null) L.push(`2 ${meta.lo}`);
    else if (meta.hi === Infinity || meta.hi == null) L.push(`2 ${meta.lo}`);
    else L.push(`0 ${meta.lo} ${meta.hi}`);
  });
  if (n > 1) {
    const colCount = Array(n).fill(0);
    cons.forEach(c => c.used.forEach(j => colCount[j]++));
    L.push(`k${n - 1}`);
    let acc = 0; for (let j = 0; j < n - 1; j++) { acc += colCount[j]; L.push(String(acc)); }
  }
  cons.forEach((c, i) => { L.push(`J${i} ${c.used.length}`); c.used.forEach(j => L.push(`${j} 0`)); });
  if (gList.length) { L.push(`G0 ${gList.length}`); gList.forEach(j => L.push(`${j} 0`)); }
  return L.join('\n') + '\n';
}
