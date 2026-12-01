// Solve driver: picks Newton or POUNCE per block, in block order; runs the optimiser when the
// sheet has an objective and decision variables.

import { model, sheet } from '../core/state.js';
import { finite, isAux } from '../core/util.js';
import { computeResiduals, getVal, initAux, setVal, solveNewton } from './numerics.js';
import { optimise, sensitivities } from './optimise.js';
import { loadPounce, pounce, solvePounce } from './pounce.js';

// mode: "auto" | "newton" | "pounce"
export function runSolve(mode) {
  const M = model, t0 = performance.now();
  for (const k of M.freeVars) if (!isAux(k)) { const c = sheet[k]; if (!finite(c.value)) c.value = 1; }
  M.whole = null; M.opt = null; M.sens = null;
  const square = !M.unmatchedEqs.length && !M.unmatchedVars.length;
  const objOk = M.objective && !M.nodes[M.objective].err;
  if (objOk && M.decision.length && square) {
    if (mode !== 'newton' && pounce.state !== 'ready') loadPounce();     // lazy: reduced space now, POUNCE when loaded
    // the optimiser's inner solves go block by block; "pounce" whole-sheet mode is the full-space optimiser itself
    const inner = mode === 'pounce' ? 'auto' : mode;
    M.opt = optimise(M, mode, () => solveSquare(M, inner));
    if (!M.opt.blockStatus) solveSquare(M, inner); else M.blockStatus = M.opt.blockStatus;
  } else solveSquare(M, mode);
  if (objOk && square && (!M.opt || M.opt.ok) && M.blockStatus.every(s => s && s.ok)) {
    const keep = M.blockStatus, inner = mode === 'pounce' ? 'auto' : mode;
    M.sens = sensitivities(M, () => solveSquare(M, inner), M.opt && M.opt.ok ? M.opt.activeHint : []);
    M.blockStatus = keep;
  }
  computeResiduals(M);
  M.solved = true; M.solveMs = performance.now() - t0;
}

// the square solve: every block in order (or the whole sheet through POUNCE); returns the statuses
export function solveSquare(M, mode) {
  for (const k of M.freeVars) if (!isAux(k)) { const c = sheet[k]; if (!finite(c.value)) c.value = 1; }
  const ready = pounce.state === 'ready';
  const wantsPounce = mode === 'pounce' || (mode === 'auto' && M.blocks.some(b => b.hasComp));
  if (wantsPounce && !ready) loadPounce();          // lazy: solve with Newton now, re-solve when loaded
  M.blockStatus = []; M.whole = null;
  if (mode === 'pounce' && ready && M.blocks.length) {
    initAux(M, M.freeVars);
    const eqIdx = M.blocks.flatMap(b => b.eqs), keys = M.blocks.flatMap(b => b.vars.map(v => M.freeVars[v]));
    const st = solvePounce(M, eqIdx, keys);
    M.whole = st; M.blockStatus = M.blocks.map(() => st);
  } else {
    M.blocks.forEach((b, i) => {
      const keys = b.vars.map(v => M.freeVars[v]);
      initAux(M, keys);
      let st;
      if (mode === 'auto' && b.hasComp && ready) st = solvePounce(M, b.eqs, keys);
      else {
        const before = keys.map(getVal);
        st = solveNewton(M, b.eqs, keys);
        if (!st.ok && mode === 'auto') {
          if (ready) {
            keys.forEach((k, j) => setVal(k, before[j]));
            const p = solvePounce(M, b.eqs, keys);
            st = p.ok ? { ...p, msg: 'Newton failed; POUNCE solved it' } : { ...p, msg: `Newton: ${st.msg}; POUNCE: ${p.msg}` };
          } else loadPounce();
        }
      }
      M.blockStatus[i] = st;
    });
  }
  return M.blockStatus;
}
