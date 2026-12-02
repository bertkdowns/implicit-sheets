// Structural analysis: cells -> equations and unknowns, maximum matching,
// Dulmage–Mendelsohn decomposition, and block triangularisation (Tarjan).

import { expandRanges, parseCached, refsOf, resolve } from './formula.js';
import { lowerCell } from './lowering.js';
import { lastMatch, setLastMatch, sheet } from './state.js';
import { ADDR_RE, cellOrder, dollar, finite, handleOf, isAux } from './util.js';

export function kindOf(c) {
  if (!c) return null;
  if (c.formula && c.formula.trim()) {
    const p = parseCached(c.formula.trim());
    if (p.err) return 'error';
    return { eq: 'constraint', obj: 'objective', ineq: 'ineq' }[p.ast.t] || 'formula';
  }
  if (finite(c.value)) return 'number';
  if (c.name && c.name.trim()) return 'label';
  return null;
}
export const isVarKind = n => n && (n.kind === 'number' || n.kind === 'formula');
export const isUnknownKind = n => isVarKind(n) || (n && n.kind === 'aux');
// cells that hold an equation-like formula (their non-smooth parts become hidden equations)
const HAS_EXPR = new Set(['formula', 'constraint', 'objective', 'ineq']);
// the cells a range contributes: numbers and formulas (and broken formulas, so the error shows)
const IN_RANGE = new Set(['number', 'formula', 'error']);
// a decision variable: a fixed cell the optimiser may change, within optional bounds
export const isDecision = c => !!(c && c.fixed && c.opt);

export function buildModel(fixedOverride, dry) {
  const warnings = new Set();
  // names: the first word of the name field of every value/formula cell
  const names = new Map(), dupNames = new Set(), handles = {};
  for (const k of Object.keys(sheet).sort(cellOrder)) {
    const c = sheet[k], kd = kindOf(c);
    if (!kd || kd === 'label') continue;
    const h = handleOf(c.name); if (!h) continue;
    handles[k] = h;
    if (names.has(h)) { dupNames.add(h); warnings.add(`Name ${h} is used by ${names.get(h)} and ${k}; ${names.get(h)} wins`); }
    else names.set(h, k);
  }
  // a name that looks like an address hides that address; it stays reachable with $
  const shadowed = new Set([...names.keys()].filter(h => ADDR_RE.test(h) && names.get(h) !== h));
  shadowed.forEach(h => warnings.add(`Name ${h} (cell ${names.get(h)}) hides cell ${h}; refer to that cell as ${dollar(h)}`));
  const nodes = {};
  for (const k of Object.keys(sheet)) {
    const c = sheet[k], kd = kindOf(c);
    if (!kd) continue;
    if (kd === 'label' || kd === 'number') { nodes[k] = { kind: kd }; continue; }
    const src = c.formula.trim(), p = parseCached(src);
    // ranges keep only cells with a value or a formula (blank and text cells are skipped, as in Excel)
    const flat = a => expandRanges(a, r => IN_RANGE.has(kindOf(sheet[r])));
    if (p.err) { nodes[k] = { kind: 'error', msg: p.err }; continue; }
    try {
      if (kd === 'formula') {
        const disp = resolve(p.ast, names), lw = lowerCell(k, [flat(disp)]);
        nodes[k] = { kind: 'formula', src, disp, ast: lw.out[0], aux: lw.aux, auxEqs: lw.eqs };
      } else if (kd === 'objective') {
        const disp = resolve(p.ast.x, names), lw = lowerCell(k, [flat(disp)]);
        nodes[k] = { kind: 'objective', sense: p.ast.sense, src, disp, ast: lw.out[0], aux: lw.aux, auxEqs: lw.eqs };
      } else if (kd === 'ineq') {
        const dl = resolve(p.ast.lhs, names), dr = resolve(p.ast.rhs, names), lw = lowerCell(k, [flat(dl), flat(dr)]);
        nodes[k] = { kind: 'ineq', op: p.ast.op, src, dispL: dl, dispR: dr, lhs: lw.out[0], rhs: lw.out[1], aux: lw.aux, auxEqs: lw.eqs };
      } else {
        const dl = resolve(p.ast.lhs, names), dr = resolve(p.ast.rhs, names), lw = lowerCell(k, [flat(dl), flat(dr)]);
        nodes[k] = { kind: 'constraint', src, dispL: dl, dispR: dr, lhs: lw.out[0], rhs: lw.out[1], aux: lw.aux, auxEqs: lw.eqs };
      }
    } catch (e) { nodes[k] = { kind: 'error', msg: e.message }; }
  }
  const cellKeys = Object.keys(nodes).sort(cellOrder);
  const eqRefSets = n => {
    const own = new Set();
    if (n.ast) refsOf(n.ast, own); else { refsOf(n.lhs, own); refsOf(n.rhs, own); }
    const aux = n.auxEqs.map(ae => { const s = new Set(); if (ae.kind === 'comp') { refsOf(ae.u, s); refsOf(ae.v, s); } else { refsOf(ae.lhs, s); refsOf(ae.rhs, s); } return s; });
    return { own, aux };
  };
  for (const k of cellKeys) { const n = nodes[k]; if (n.aux) n.aux.forEach(a => nodes[a.key] = { kind: 'aux', meta: a, owner: k }); }
  for (const k of cellKeys) {
    const n = nodes[k];
    if (!HAS_EXPR.has(n.kind)) continue;
    const { own, aux } = eqRefSets(n);
    for (const set of [own, ...aux]) for (const r of set) {
      const rn = nodes[r];
      if (!rn) warnings.add(`${k} refers to empty ${r} (treated as 0)`);
      else if (!isUnknownKind(rn)) n.err = `refers to ${rn.kind} cell ${r}`;
    }
    if (n.err) n.aux.forEach(a => delete nodes[a.key]);
  }
  // optimisation: one objective, any number of inequalities, decision variables marked on fixed cells
  let objective = null;
  const ineqs = [];
  for (const k of cellKeys) {
    const n = nodes[k];
    if (n.err) continue;
    if (n.kind === 'objective') { if (objective) n.err = `only one objective allowed (${objective} is the objective)`; else objective = k; }
    if (n.kind === 'ineq') ineqs.push(k);
  }
  const decision = cellKeys.filter(k => isVarKind(nodes[k]) && isDecision(sheet[k]));
  const isFixed = k => (fixedOverride && k in fixedOverride) ? fixedOverride[k] : !!sheet[k].fixed;
  const freeVars = Object.keys(nodes).filter(k => nodes[k].kind === 'aux' || (isVarKind(nodes[k]) && !isFixed(k))).sort(cellOrder);
  const vIdx = new Map(freeVars.map((k, i) => [k, i]));
  const eqs = [];
  const addEq = (id, kind, node, refSet, home, owner) => {
    const inc = new Set(refSet); if (home) inc.add(home);
    eqs.push({ id, kind, node, home, owner, refs: [...refSet], inc: [...inc], adj: [...inc].filter(r => vIdx.has(r)).map(r => vIdx.get(r)) });
  };
  for (const k of cellKeys) {
    const n = nodes[k];
    if (!HAS_EXPR.has(n.kind) || n.err) continue;
    const { own, aux } = eqRefSets(n);
    if (n.kind === 'formula' || n.kind === 'constraint') addEq(k, n.kind, n, own, n.kind === 'formula' ? k : null, k);
    n.auxEqs.forEach((ae, i) => addEq(`${k}~${i + 1}`, ae.kind, ae, aux[i], null, k));
  }
  const E = eqs.length, V = freeVars.length;
  const eqIndex = new Map(eqs.map((q, e) => [q.id, e]));
  const varAdj = Array.from({ length: V }, () => []);
  eqs.forEach((q, e) => q.adj.forEach(v => varAdj[v].push(e)));

  // ---- maximum matching (Kuhn), seeded so equations stay "home" where they can
  const matchE = Array(E).fill(-1), matchV = Array(V).fill(-1);
  const pair = (e, v) => { matchE[e] = v; matchV[v] = e; };
  eqs.forEach((q, e) => { if (q.home && vIdx.has(q.home)) pair(e, vIdx.get(q.home)); });
  eqs.forEach((q, e) => {
    if (matchE[e] >= 0) return;
    const pv = lastMatch[q.id];
    if (pv && vIdx.has(pv)) { const v = vIdx.get(pv); if (matchV[v] < 0 && q.adj.includes(v)) pair(e, v); }
  });
  let seen;
  const augment = e => {
    for (const v of eqs[e].adj) if (!seen[v] && matchV[v] < 0) { seen[v] = 1; pair(e, v); return true; }
    for (const v of eqs[e].adj) if (!seen[v]) { seen[v] = 1; if (augment(matchV[v])) { pair(e, v); return true; } }
    return false;
  };
  for (let e = 0; e < E; e++) if (matchE[e] < 0) { seen = new Uint8Array(V); augment(e); }

  // ---- Dulmage–Mendelsohn coarse decomposition
  const eqPart = Array(E).fill('well'), varPart = Array(V).fill('well');
  let st = [];
  for (let e = 0; e < E; e++) if (matchE[e] < 0) { eqPart[e] = 'over'; st.push(e); }
  while (st.length) {
    const e = st.pop();
    for (const v of eqs[e].adj) if (varPart[v] !== 'over') {
      varPart[v] = 'over'; const e2 = matchV[v];
      if (e2 >= 0 && eqPart[e2] !== 'over') { eqPart[e2] = 'over'; st.push(e2); }
    }
  }
  st = [];
  for (let v = 0; v < V; v++) if (matchV[v] < 0) { varPart[v] = 'under'; st.push(v); }
  while (st.length) {
    const v = st.pop();
    for (const e of varAdj[v]) if (eqPart[e] !== 'under') {
      eqPart[e] = 'under'; const v2 = matchE[e];
      if (v2 >= 0 && varPart[v2] !== 'under') { varPart[v2] = 'under'; st.push(v2); }
    }
  }

  // ---- block triangularisation (Tarjan SCC; emission order = solve order)
  const blocks = [], idx = Array(E).fill(-1), low = Array(E).fill(0), on = Array(E).fill(false), stack = [];
  let counter = 0;
  const strong = e => {
    idx[e] = low[e] = counter++; stack.push(e); on[e] = true;
    for (const v of eqs[e].adj) {
      if (v === matchE[e]) continue;
      const e2 = matchV[v]; if (e2 < 0) continue;
      if (idx[e2] < 0) { strong(e2); low[e] = Math.min(low[e], low[e2]); }
      else if (on[e2]) low[e] = Math.min(low[e], idx[e2]);
    }
    if (low[e] === idx[e]) {
      const comp = []; let w;
      do { w = stack.pop(); on[w] = false; comp.push(w); } while (w !== e);
      comp.sort((a, b) => cellOrder(freeVars[matchE[a]], freeVars[matchE[b]]));
      blocks.push({ eqs: comp, vars: comp.map(x => matchE[x]), hasComp: comp.some(x => eqs[x].kind === 'comp') });
    }
  };
  for (let e = 0; e < E; e++) if (matchE[e] >= 0 && idx[e] < 0) strong(e);
  const blockOfEq = Array(E).fill(-1);
  blocks.forEach((b, i) => b.eqs.forEach(e => blockOfEq[e] = i));

  const unmatchedEqs = [...Array(E).keys()].filter(e => matchE[e] < 0);
  const unmatchedVars = [...Array(V).keys()].filter(v => matchV[v] < 0);
  const nVars = cellKeys.filter(k => isVarKind(nodes[k])).length;
  const nAux = freeVars.filter(isAux).length;

  if (!dry) { const lm = {}; eqs.forEach((q, e) => { if (matchE[e] >= 0) lm[q.id] = freeVars[matchE[e]]; }); setLastMatch(lm); }
  return { nodes, names, handles, dupNames, shadowed, freeVars, vIdx, eqs, eqIndex, varAdj, matchE, matchV, eqPart, varPart, blocks, blockOfEq,
           unmatchedEqs, unmatchedVars, nVars, nAux, objective, ineqs, decision,
           warnings: [...warnings], blockStatus: [], resid: [], opt: null };
}

// fixed cells touching an over-determined equation: freeing any one removes one excess equation
export function overCandidates(M) {
  const s = new Set();
  M.eqs.forEach((q, e) => { if (M.eqPart[e] === 'over') q.inc.forEach(k => { if (isVarKind(M.nodes[k]) && sheet[k] && sheet[k].fixed) s.add(k); }); });
  return [...s].sort(cellOrder);
}
// free cells in the under-determined part: fixing any one removes one degree of freedom
export function underCandidates(M) { return M.freeVars.filter((k, v) => M.varPart[v] === 'under' && !isAux(k)); }
