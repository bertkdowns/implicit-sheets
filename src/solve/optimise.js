// Optimisation: an objective cell, decision variables (fixed cells marked `opt`, with optional
// bounds) and inequality cells.
//
// Structurally, decision variables count as fixed, so the sheet stays square and the usual
// block solve determines everything else. The optimiser then moves the decision variables:
//   - full space: the whole sheet goes to POUNCE as one NLP (equations, inequalities, objective);
//   - reduced space (fallback, no WebAssembly needed): an augmented-Lagrangian loop around a
//     projected BFGS search over the decision variables only, where every evaluation is the
//     ordinary square solve.
// Either way the final point is re-solved as a square system, so every equation holds exactly.
// Sensitivities (shadow prices, inequality multipliers, bound prices) come from finite
// differences of that square solve at the optimum, so they do not depend on which solver ran.

import { evalAst } from '../core/formula.js';
import { setLastNL, sheet } from '../core/state.js';
import { finite, isAux } from '../core/util.js';
import { writeNL } from './nl.js';
import { getVal, linsolve, makeGetter, setVal } from './numerics.js';
import { pounce, pounceCall } from './pounce.js';

export const OPT_OPTS = 'print_level 0\nmax_iter 3000\ntol 1e-8\nmax_wall_time 10\n';
const ACTIVE_TOL = 1e-6;      // scaled: an inequality this close to its limit is active

// ---------------------------------------------------------------- evaluation helpers
export function objectiveValue(M, g = makeGetter(M)) {
  const n = M.objective && M.nodes[M.objective];
  return n && !n.err ? evalAst(n.ast, g) : NaN;
}
// h ≤ 0 when the inequality holds; scale is used to judge "close"
export function ineqValue(M, k, g = makeGetter(M)) {
  const n = M.nodes[k], a = evalAst(n.lhs, g), b = evalAst(n.rhs, g);
  const h = n.op === '>=' ? b - a : a - b, s = Math.max(Math.abs(a), Math.abs(b));
  return { a, b, h, scale: isFinite(s) && s > 1e-12 ? s : 1 };
}
export const bounds = k => { const o = sheet[k].opt || {}; return { lo: finite(o.lo) ? o.lo : null, hi: finite(o.hi) ? o.hi : null }; };
const clip = (v, b) => Math.min(b.hi ?? Infinity, Math.max(b.lo ?? -Infinity, v));
const snapshot = M => M.freeVars.map(getVal);
const restore = (M, s) => M.freeVars.forEach((k, i) => setVal(k, s[i]));
const liveIneqs = M => M.ineqs.filter(k => !M.nodes[k].err);

// ---------------------------------------------------------------- driver
// solveSquare(M) solves the square system for the current decision values and returns the block statuses.
export function optimise(M, mode, solveSquare) {
  const t0 = performance.now(), dec = M.decision;
  dec.forEach(k => setVal(k, clip(getVal(k), bounds(k))));
  let res = null;
  if (mode !== 'newton' && pounce.state === 'ready') {
    res = optimisePounce(M, solveSquare);
    if (!res.ok) {
      const why = res.msg;
      res = optimiseReduced(M, solveSquare);
      if (!res.ok) res.msg += ` (POUNCE: ${why})`;
    }
  } else res = optimiseReduced(M, solveSquare);
  res.ms = performance.now() - t0;
  return res;
}

// ---------------------------------------------------------------- full space, POUNCE
function optimisePounce(M, solveSquare) {
  const eqIdx = M.blocks.flatMap(b => b.eqs);
  const keys = [...M.blocks.flatMap(b => b.vars.map(v => M.freeVars[v])), ...M.decision];
  const g0 = makeGetter(M), f0 = objectiveValue(M, g0), on = M.nodes[M.objective];
  const ineqs = liveIneqs(M).map(k => ({ lhs: M.nodes[k].lhs, rhs: M.nodes[k].rhs, op: M.nodes[k].op }));
  const bnd = Object.fromEntries(M.decision.map(k => [k, bounds(k)]));
  let nl;
  try { nl = writeNL(M, eqIdx, keys, { objective: { ast: on.ast, sense: on.sense }, ineqs, bounds: bnd, rho: 1e3 * Math.max(1, Math.abs(f0) || 1) }); }
  catch (e) { return { ok: false, solver: 'pounce', msg: 'export failed: ' + e.message }; }
  setLastNL(nl);
  const before = snapshot(M), decBefore = M.decision.map(getVal);
  const sum = pounceCall('pounce_load', [nl, '', '']);
  if (sum.error) return { ok: false, solver: 'pounce', msg: sum.error };
  const r = pounceCall('pounce_solve', [OPT_OPTS]);
  pounce.lastResult = r;
  if (r.error) return { ok: false, solver: 'pounce', msg: r.error };
  if (!r.success || !Array.isArray(r.x) || r.x.length !== keys.length) return { ok: false, solver: 'pounce', msg: r.status || 'failed' };
  keys.forEach((k, i) => setVal(k, isAux(k) ? Math.max(0, r.x[i]) : r.x[i]));
  // an interior-point optimum stops just short of an active bound: snap onto it
  M.decision.forEach(k => {
    const b = bounds(k), u = clip(getVal(k), b);
    const tol = 1e-5 * (b.lo != null && b.hi != null ? b.hi - b.lo : Math.max(Math.abs(u), 1));
    setVal(k, b.lo != null && u - b.lo < tol ? b.lo : b.hi != null && b.hi - u < tol ? b.hi : u);
  });
  // re-solve the square system at POUNCE's decision values: exact equations, exact complementarity
  const st = solveSquare(M);
  const g = makeGetter(M);
  const bad = liveIneqs(M).map(k => ineqValue(M, k, g)).filter(v => !(v.h / v.scale <= 1e-6));
  if (!st.every(s => s && s.ok) || bad.length) {
    restore(M, before); M.decision.forEach((k, i) => setVal(k, decBefore[i]));
    return { ok: false, solver: 'pounce', msg: bad.length ? 'inequalities violated after re-solve' : 'square re-solve failed' };
  }
  // inequality rows follow the equations in the .nl file; a nonzero multiplier marks an active one
  const nEq = eqIdx.filter(e => M.eqs[e].kind !== 'comp').length, lam = r.lambda || [];
  const activeHint = liveIneqs(M).filter((k, i) => Math.abs(lam[nEq + i] || 0) > 1e-9);
  return { ok: true, solver: 'pounce', iters: r.iterations, msg: r.status, blockStatus: st, activeHint };
}

// ---------------------------------------------------------------- reduced space
// Variables are scaled to z = u / su so that steps are comparable; the objective is divided by
// its starting magnitude, each inequality by its own.
function optimiseReduced(M, solveSquare) {
  const dec = M.decision, nd = dec.length, sense = M.nodes[M.objective].sense === 'max' ? -1 : 1;
  const B = dec.map(bounds);
  const su = dec.map((k, j) => { const b = B[j], u = Math.abs(getVal(k)); return b.lo != null && b.hi != null && b.hi > b.lo ? b.hi - b.lo : u > 1e-12 ? u : 1; });
  const zlo = B.map((b, j) => b.lo == null ? -Infinity : b.lo / su[j]), zhi = B.map((b, j) => b.hi == null ? Infinity : b.hi / su[j]);
  const proj = z => z.map((v, j) => Math.min(zhi[j], Math.max(zlo[j], v)));
  const iq = liveIneqs(M);
  let base = snapshot(M), evals = 0, lastSt = null;
  // evaluate at z: start from the last accepted point, solve the square system
  const evalAt = z => {
    restore(M, base); dec.forEach((k, j) => setVal(k, z[j] * su[j])); evals++;
    const st = solveSquare(M); lastSt = st;
    if (!st.every(s => s && s.ok)) return null;
    const g = makeGetter(M), f = objectiveValue(M, g);
    if (!isFinite(f)) return null;
    return { f: sense * f, h: iq.map(k => ineqValue(M, k, g)) };
  };
  let z = proj(dec.map((k, j) => getVal(k) / su[j]));
  const start = snapshot(M), z0 = z.slice();
  const e0 = evalAt(z);
  if (!e0) { restore(M, base); return { ok: false, solver: 'reduced', iters: 0, msg: 'the starting point does not solve' }; }
  base = snapshot(M);
  const fs = Math.max(Math.abs(e0.f), 1e-12), hs = e0.h.map(v => v.scale);
  let mu = iq.map(() => 0), rho = 10;
  const phiOf = e => {
    let p = e.f / fs;
    e.h.forEach((v, i) => { const t = Math.max(0, v.h / hs[i] + mu[i] / rho); p += rho / 2 * t * t - mu[i] * mu[i] / (2 * rho); });
    return p;
  };
  const viol = e => e.h.reduce((m, v, i) => Math.max(m, v.h / hs[i]), 0);
  const phi = zz => { const e = evalAt(zz); return e ? { p: phiOf(e), e } : null; };
  const grad = (zz, p0) => {
    const gr = [];
    for (let j = 0; j < nd; j++) {
      const h = 1e-5 * Math.max(1, Math.abs(zz[j]));
      const up = zz[j] + h <= zhi[j], dn = zz[j] - h >= zlo[j];
      const zp = zz.slice(), zm = zz.slice(); zp[j] += h; zm[j] -= h;
      if (up && dn) { const a = phi(zp), b = phi(zm); if (!a || !b) return null; gr.push((a.p - b.p) / (2 * h)); }
      else if (up) { const a = phi(zp); if (!a) return null; gr.push((a.p - p0) / h); }
      else { const b = phi(zm); if (!b) return null; gr.push((p0 - b.p) / h); }
    }
    return gr;
  };
  let iters = 0, cur = phi(z), msg = '';
  base = snapshot(M);
  const deadline = performance.now() + 8000;
  for (let outer = 0; outer < 25; outer++) {
    // inner: projected BFGS on phi
    let H = null, gcur = grad(z, cur.p);
    restore(M, base);
    if (!gcur) { msg = 'gradient failed'; break; }
    let done = false;
    for (let it = 0; it < 200; it++, iters++) {
      if (performance.now() > deadline) { msg = 'time limit'; break; }
      const pg = z.map((v, j) => Math.min(zhi[j], Math.max(zlo[j], v - gcur[j])) - v);
      if (pg.reduce((m, v) => Math.max(m, Math.abs(v)), 0) < 1e-6) { done = true; break; }
      const free = z.map((v, j) => !((v <= zlo[j] && gcur[j] > 0) || (v >= zhi[j] && gcur[j] < 0)));
      let d = H && z.map((_, i) => free[i] ? -H[i].reduce((s, h, j) => s + (free[j] ? h * gcur[j] : 0), 0) : 0);
      if (!d || d.reduce((s, v, i) => s + v * gcur[i], 0) >= 0) {
        // steepest descent, at most one scaled unit: the gradient's size says nothing about distance
        H = null; const gm = gcur.reduce((m, v, i) => free[i] ? Math.max(m, Math.abs(v)) : m, 0);
        d = z.map((_, i) => free[i] ? -gcur[i] / Math.max(1, gm) : 0);
      }
      let t = 1, next = null, zn = null;
      for (let ls = 0; ls < 40; ls++) {
        zn = proj(z.map((v, i) => v + t * d[i]));
        const dz = zn.map((v, i) => v - z[i]);
        if (dz.every(v => v === 0)) break;
        const c = phi(zn);
        if (c && c.p <= cur.p + 1e-4 * dz.reduce((s, v, i) => s + v * gcur[i], 0)) { next = c; break; }
        t /= 2;
      }
      if (!next) { if (H) { H = null; restore(M, base); continue; } done = true; break; }
      base = snapshot(M);
      const gn = grad(zn, next.p);
      restore(M, base);
      if (!gn) { z = zn; cur = next; msg = 'gradient failed'; break; }
      const s = zn.map((v, i) => v - z[i]), y = gn.map((v, i) => v - gcur[i]), sy = s.reduce((a, v, i) => a + v * y[i], 0);
      if (sy > 1e-14) {
        // first update: start from the scaled identity (s·y / y·y) I
        if (!H) { const yy = y.reduce((a, v) => a + v * v, 0); H = z.map((_, i) => z.map((_, j) => i === j ? sy / yy : 0)); }
        const Hy = H.map(r => r.reduce((a, h, j) => a + h * y[j], 0)), yHy = y.reduce((a, v, i) => a + v * Hy[i], 0);
        for (let i = 0; i < nd; i++) for (let j = 0; j < nd; j++) H[i][j] += ((sy + yHy) * s[i] * s[j]) / (sy * sy) - (Hy[i] * s[j] + s[i] * Hy[j]) / sy;
      }
      const small = Math.abs(cur.p - next.p) < 1e-14 * Math.max(1, Math.abs(cur.p));
      z = zn; cur = next; gcur = gn
      if (cur.e.f < -1e10 * fs) { msg = 'the objective looks unbounded (add bounds or constraints)'; break; }
      if (small) { done = true; break; }
    }
    if (!done && !msg) msg = 'iteration limit (is the objective bounded?)';
    if (msg) break;
    if (!iq.length) break;
    // outer: multiplier update
    const v = viol(cur.e);
    if (v < 1e-9 && mu.every((m, i) => m === 0 || Math.abs(cur.e.h[i].h / hs[i]) < 1e-7)) break;
    mu = mu.map((m, i) => Math.max(0, m + rho * cur.e.h[i].h / hs[i]));
    if (v > 1e-9) rho = Math.min(rho * 10, 1e10);
    cur = phi(z); base = snapshot(M);
    if (!cur) { msg = 'evaluation failed'; break; }
  }
  // finish at z with a clean square solve; on failure go back to where we started
  let fin = evalAt(z), st = lastSt;
  const v = fin ? viol(fin) : Infinity;
  const ok = !!fin && v <= 1e-6 && !msg;
  const violated = fin ? iq.filter((k, i) => fin.h[i].h / hs[i] > 1e-6).map(k => M.handles[k] || k) : [];
  if (!ok) { base = start; fin = evalAt(z0); st = lastSt; }
  const activeHint = ok ? iq.filter((k, i) => mu[i] > 0) : [];
  return { ok, solver: 'reduced', iters, evals, blockStatus: st, activeHint,
           msg: !fin ? 'final solve failed' : violated.length ? `infeasible: cannot satisfy ${violated.join(', ')} within the bounds` : msg ? `stopped: ${msg}` : 'converged' };
}

// ---------------------------------------------------------------- sensitivities
// At the current point (the optimum, or simply the solved sheet when nothing is optimised):
//   shadow[k]   d(objective)/d(input k), everything else re-solved and re-optimised to first order
//   mu[k]       how much the objective changes per unit of slack given to an active inequality k
//   bound[k]    d(objective)/d(bound) for a decision variable sitting on a bound
// KKT: s·∇f + Σ μ ∇h = 0 over the decision variables not on a bound (s = +1 min, −1 max, μ ≥ 0),
// then by the envelope theorem d(s·f*)/dp = s·∂f/∂p + Σ μ ∂h/∂p with decisions held.
export function sensitivities(M, solveSquare, activeHint = []) {
  if (!M.objective || M.nodes[M.objective].err) return null;
  const sense = M.nodes[M.objective].sense === 'max' ? -1 : 1, iq = liveIneqs(M);
  const base = snapshot(M);
  const g0 = makeGetter(M), f0 = objectiveValue(M, g0), h0 = iq.map(k => ineqValue(M, k, g0));
  if (!isFinite(f0)) return null;
  const active = iq.map((k, i) => { const r = Math.abs(h0[i].h / h0[i].scale); return r < ACTIVE_TOL || (activeHint.includes(k) && r < 1e-4); });
  const params = Object.keys(M.nodes).filter(k => (M.nodes[k].kind === 'number' || M.nodes[k].kind === 'formula') && sheet[k].fixed);
  // partial derivatives of f and the active h with respect to one fixed value, everything else re-solved
  const partial = k => {
    const v0 = getVal(k), h = 1e-6 * Math.max(Math.abs(v0), 1e-6), out = [];
    for (const sgn of [1, -1]) {
      restore(M, base); setVal(k, v0 + sgn * h);
      const st = solveSquare(M);
      if (!st.every(s => s && s.ok)) { setVal(k, v0); return null; }
      const g = makeGetter(M);
      out.push({ f: objectiveValue(M, g), h: iq.map((q, i) => active[i] ? ineqValue(M, q, g).h : 0) });
    }
    setVal(k, v0);
    return { f: (out[0].f - out[1].f) / (2 * h), h: out[0].h.map((v, i) => (v - out[1].h[i]) / (2 * h)) };
  };
  const D = {};
  for (const k of params) D[k] = partial(k);
  restore(M, base);
  // multipliers from the decision variables that are not on a bound
  const atBound = {};
  for (const k of M.decision) {
    const b = bounds(k), u = getVal(k), tol = 1e-9 * Math.max(1, Math.abs(u));
    if (b.lo != null && u <= b.lo + tol) atBound[k] = 'lo'; else if (b.hi != null && u >= b.hi - tol) atBound[k] = 'hi';
  }
  const freeDec = M.decision.filter(k => !atBound[k] && D[k]);
  const act = iq.map((_, i) => i).filter(i => active[i]);
  let mu = iq.map(() => 0);
  if (act.length && freeDec.length) {
    // least squares: min || s·∇f + G μ ||, G columns = ∇h of the active inequalities; then μ ≥ 0
    const A = act.map(i => act.map(j => freeDec.reduce((s, k) => s + D[k].h[i] * D[k].h[j], 0)));
    const b = act.map(i => -freeDec.reduce((s, k) => s + D[k].h[i] * sense * D[k].f, 0));
    act.forEach((_, a) => A[a][a] += 1e-12 * Math.max(1, A[a][a]));
    const x = linsolve(A, b);
    if (x) act.forEach((i, a) => mu[i] = Math.max(0, x[a]));
  }
  const total = k => D[k] ? D[k].f + sense * mu.reduce((s, m, i) => s + m * D[k].h[i], 0) : NaN;
  const shadow = {}, bound = {};
  for (const k of params) if (!M.decision.includes(k)) shadow[k] = total(k);
  for (const k of Object.keys(atBound)) bound[k] = total(k);
  const muOut = {};
  // relaxing h ≤ 0 to h ≤ ε changes s·f* by −μ·ε; report it for the objective itself
  iq.forEach((k, i) => { if (active[i]) muOut[k] = -sense * mu[i]; });
  const kktResid = freeDec.reduce((m, k) => Math.max(m, Math.abs(total(k))), 0);
  return { shadow, bound, mu: muOut, atBound, active: Object.fromEntries(iq.map((k, i) => [k, active[i]])), kktResid, f: f0 };
}
