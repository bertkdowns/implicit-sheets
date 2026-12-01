// Evaluating equations and the built-in damped Newton solver.

import { evalAst } from '../core/formula.js';
import { auxVals, sheet } from '../core/state.js';
import { isVarKind } from '../core/structure.js';
import { cellOrder, finite, isAux } from '../core/util.js';

export const getVal = k => isAux(k) ? auxVals[k] : sheet[k].value;
export const setVal = (k, v) => { if (isAux(k)) auxVals[k] = v; else sheet[k].value = v; };
export function makeGetter(M, ov) {
  return k => {
    if (ov && k in ov) return ov[k];
    const n = M.nodes[k];
    if (!n) return 0;
    if (n.kind === 'aux') return auxVals[k] ?? NaN;
    if (isVarKind(n)) { const v = sheet[k].value; return finite(v) ? v : NaN; }
    return NaN;
  };
}
// returns [a, b]; the equation is a = b. A complementarity pair u ⊥ v uses the
// Fischer–Burmeister form u + v = sqrt(u² + v²), which holds iff u ≥ 0, v ≥ 0, u·v = 0.
export function evalEq(q, get) {
  const n = q.node;
  if (q.kind === 'formula') return [get(q.home), evalAst(n.ast, get)];
  if (q.kind === 'comp') { const u = evalAst(n.u, get), v = evalAst(n.v, get); return [u + v, Math.sqrt(u * u + v * v + 1e-24)]; }
  return [evalAst(n.lhs, get), evalAst(n.rhs, get)];
}
export function linsolve(A, b) {
  const n = b.length; A = A.map(r => r.slice()); b = b.slice();
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    if (!(Math.abs(A[p][i]) > 1e-300)) return null;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; if (!f) continue; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
  return x;
}
export function solveNewton(M, eqIdxs, keys) {
  const eqs = eqIdxs.map(e => M.eqs[e]), n = keys.length;
  let x = keys.map(getVal);
  const ov = {};
  const raw = x => { keys.forEach((k, i) => ov[k] = x[i]); const g = makeGetter(M, ov); return eqs.map(q => evalEq(q, g)); };
  const F = (x, sc) => raw(x).map(([a, b], i) => (a - b) / sc[i]);
  const nrm = r => r.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  let it = 0, norm = Infinity;
  const finish = (ok, msg) => { keys.forEach((k, i) => setVal(k, x[i])); return { ok, iters: it, msg, solver: 'newton' }; };
  for (; it <= 100; it++) {
    const sc = raw(x).map(([a, b]) => { const s = Math.max(Math.abs(a), Math.abs(b)); return isFinite(s) && s > 1e-300 ? s : 1; });
    const r = F(x, sc); norm = nrm(r);
    if (!isFinite(norm)) return finish(false, 'residual not finite');
    if (norm < 1e-11) return finish(true);
    const J = Array.from({ length: n }, () => Array(n).fill(0));
    for (let j = 0; j < n; j++) {
      const h = 1e-7 * Math.max(Math.abs(x[j]), 1e-6), xp = x.slice(); xp[j] += h;
      const rp = F(xp, sc); for (let i = 0; i < n; i++) J[i][j] = (rp[i] - r[i]) / h;
    }
    const dx = linsolve(J, r.map(v => -v));
    if (!dx) return finish(false, 'singular Jacobian');
    let alpha = 1, accepted = false;
    for (let ls = 0; ls < 40; ls++) {
      const xn = x.map((v, i) => v + alpha * dx[i]), nn = nrm(F(xn, sc));
      if (isFinite(nn) && nn < norm * (1 - 1e-4 * alpha)) { x = xn; accepted = true; break; }
      alpha /= 2;
    }
    if (!accepted) return finish(false, 'line search stalled');
  }
  return finish(false, 'iteration limit');
}
// hidden variables start consistent with the current point (so the active branch is the obvious one)
export function initAux(M, keys) {
  for (const k of keys.filter(isAux).sort(cellOrder)) {
    const meta = M.nodes[k].meta, v = meta.init(makeGetter(M));
    auxVals[k] = finite(v) ? v : 0;
  }
}
export function scaledResidual(M, e, g) {
  const [a, b] = evalEq(M.eqs[e], g), s = Math.max(Math.abs(a), Math.abs(b));
  return (a - b) / (isFinite(s) && s > 1e-300 ? s : 1);
}
export function computeResiduals(M) {
  const g = makeGetter(M);
  M.resid = M.eqs.map((q, e) => { const [a, b] = evalEq(q, g); return { a, b, r: scaledResidual(M, e, g) }; });
  // objective value and inequality slack (h ≤ 0 holds)
  const on = M.objective && M.nodes[M.objective];
  M.objVal = on && !on.err ? evalAst(on.ast, g) : NaN;
  M.ineqVal = {};
  for (const k of M.ineqs) {
    const n = M.nodes[k]; if (n.err) continue;
    const a = evalAst(n.lhs, g), b = evalAst(n.rhs, g), h = n.op === '>=' ? b - a : a - b, s = Math.max(Math.abs(a), Math.abs(b));
    M.ineqVal[k] = { a, b, h, r: h / (isFinite(s) && s > 1e-12 ? s : 1) };
  }
}
