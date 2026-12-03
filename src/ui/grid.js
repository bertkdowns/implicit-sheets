// The grid: building it, and what each column of each cell shows.

import { model, sel, sheet, view } from '../core/state.js';
import { refsOf } from '../core/formula.js';
import { isVarKind, overCandidates, underCandidates } from '../core/structure.js';
import { auxOwner, colName, dollar, esc, finite, fmt, handleOf, isAux, mk, splitKey } from '../core/util.js';

import { render } from './app.js';
import { FIELD_LABEL, FW, GROUPS, MIN_COLS, MIN_ROWS, ROWS, labelField, setGridSize, shown } from './config.js';
import { $, grid, toast } from './dom.js';
import { blockColor, disp, eqText } from './format.js';
import { save } from './persist.js';

// rows and columns needed: the saved minimum, plus one spare past the last used cell
export function gridSize() {
  let r = Math.max(MIN_ROWS, view.rows || 0), g = Math.max(MIN_COLS, view.cols || 0);
  for (const k of Object.keys(sheet)) { const [c, rr] = splitKey(k); r = Math.max(r, rr + 2); g = Math.max(g, c + 2); }
  return [r, g];
}
let builtFor = '';
export function buildGrid() {
  const [nr, ng] = gridSize(); setGridSize(nr, ng);
  const F = shown();
  builtFor = [nr, ng, F].join();
  let h = '<colgroup><col style="width:40px">';
  for (let g = 0; g < GROUPS; g++) F.forEach(f => h += `<col style="width:${FW[f]}px">`);
  h += '<col style="width:34px"></colgroup><thead><tr><th class="corner" rowspan="2"></th>';
  for (let g = 0; g < GROUPS; g++) h += `<th colspan="${F.length}" data-col="${g}">${colName(g)}</th>`;
  h += `<th class="addcol" rowspan="2"><button class="mini" data-add="col" title="Add a column at the right">+</button></th>`;
  h += '</tr><tr>';
  for (let g = 0; g < GROUPS; g++) F.forEach(f => h += `<th data-col="${g}">${FIELD_LABEL[f]}</th>`);
  h += '</tr></thead><tbody>';
  for (let r = 0; r < ROWS; r++) {
    h += `<tr><th class="rh" data-row="${r}">${r + 1}</th>`;
    for (let g = 0; g < GROUPS; g++) F.forEach(f => h += `<td id="${f[0]}-${mk(g, r)}" data-k="${mk(g, r)}" data-f="${f}"></td>`);
    h += '</tr>';
  }
  h += `<tr class="addrow"><th class="rh"></th><td colspan="${GROUPS * F.length}"><button class="mini" data-add="rows" title="Add 10 rows at the bottom">+ 10 rows</button></td></tr>`;
  grid.innerHTML = h + '</tbody>';
  grid.style.width = (40 + GROUPS * F.reduce((s, f) => s + FW[f], 0) + 34) + 'px';
}
export function renderViewToggles() {
  const items = [['name', 'Name'], ['value', 'Value'], ['formula', 'Formula'], ['resid', 'Residual'], ['diag', 'Diagnostics']];
  $('views').innerHTML = '<span class="lbl">Columns</span>' +
    items.map(([f, t]) => `<button class="tog${view[f] ? ' on' : ''}" data-v="${f}" aria-pressed="${view[f]}">${t}</button>`).join('') +
    `<span class="sep"></span><button class="tog${view.structure ? ' on' : ''}" data-v="structure" aria-pressed="${view.structure}" title="Colour cells by solve block">Structure</button>`;
  $('views').querySelectorAll('.tog').forEach(b => b.onclick = () => {
    const v = b.dataset.v;
    if (v !== 'structure' && view[v] && shown().length === 1) { toast('At least one column must stay visible'); return; }
    view[v] = !view[v];
    if (v !== 'structure') buildGrid();
    save(); render();
  });
}

export function views(k) {
  const V = baseViews(k), M = model, n = M.nodes[k], c = sheet[k] || {};
  V.resid = { cls: ['fresid'], html: '', title: '', style: '' };
  V.diag = { cls: ['fdiag'], html: '', title: '', style: '' };
  if (!n || n.kind === 'label') return V;
  if (n.kind === 'error' || n.err) { V.diag.cls.push('bad'); V.diag.html = esc(n.msg || n.err); V.diag.title = V.diag.html; return V; }
  if (n.kind === 'objective' || n.kind === 'ineq') { V.diag.html = optDiag(k, n); V.diag.cls.push(...optDiagCls(k, n)); V.diag.title = V.diag.html.replace(/<[^>]+>/g, ''); return V; }
  // which equation is this cell's business: the one that determines it, or its own
  let e = null;
  if (n.kind === 'constraint') e = M.eqIndex.get(k);
  else if (!c.fixed) { const me = M.matchV[M.vIdx.get(k)]; if (me >= 0) e = me; }
  else if (n.kind === 'formula') e = M.eqIndex.get(k);
  // residual column: scaled residual |a − b| / max(|a|, |b|)
  const r = e != null && M.solved ? M.resid[e] : null;
  if (r && isFinite(r.r)) {
    const ok = Math.abs(r.r) < 1e-8;
    V.resid.cls.push(ok ? 'ok' : 'bad');
    V.resid.html = (ok ? '✓ ' : '✗ ') + (r.r === 0 ? '0' : Math.abs(r.r).toExponential(0));
    V.resid.title = `Equation from ${M.eqs[e].owner}: ${fmt(r.a)} − ${fmt(r.b)} = ${fmt(r.a - r.b)} (relative ${r.r.toExponential(2)})`;
  }
  // diagnostics column: block membership, solver, and anything wrong
  const blockTxt = b => {
    const blk = M.blocks[b], s = M.blockStatus[b], size = blk.eqs.length, loop = size > 1 || M.eqs[blk.eqs[0]].refs.includes(M.freeVars[blk.vars[0]]);
    let t = `<span class="bdot" style="background:${loop ? blockColor(b) : 'var(--line)'}"></span>#${b + 1}${size > 1 ? ` · ${size}×${size}` : loop ? ' · self' : ''}`;
    if (s) t += s.ok ? ` · ${s.solver === 'pounce' ? '<span class="pc">POUNCE</span>' : 'Newton'} ${s.iters} it` : ` · ✗ ${esc(s.msg)}`;
    if (s && !s.ok) V.diag.cls.push('bad');
    return t;
  };
  if (n.kind === 'constraint') {
    const mv = M.matchE[e];
    if (mv >= 0) V.diag.html = blockTxt(M.blockOfEq[e]) + ` · sets ${esc(disp(M.freeVars[mv]))}`;
    else { V.diag.cls.push('bad'); V.diag.html = 'over-specified: no unknown left'; }
  } else if (c.fixed) {
    if (n.kind === 'formula') {
      const mv = M.matchE[e];
      if (mv >= 0) V.diag.html = `spec · its formula sets ${esc(disp(M.freeVars[mv]))}`;
      else { V.diag.cls.push('bad'); V.diag.html = 'over-specified: free a red-dashed cell'; }
    } else V.diag.html = 'input';
    if (c.opt) {
      const S = M.sens, at = S && S.atBound[k];
      if (!M.objective) { V.diag.cls.push('warn'); V.diag.html = 'optimised, but the sheet has no MINIMIZE/MAXIMIZE cell'; }
      else {
        V.diag.html = 'optimised' + (M.opt && !M.opt.ok ? ' · <span class="bad">not converged</span>' : '');
        if (at) V.diag.html += ` · at ${at === 'lo' ? 'lower' : 'upper'} bound · ∂obj/∂bound ${fmt(S.bound[k])}`;
      }
    } else if (M.sens && finite(M.sens.shadow[k])) V.diag.html += ` · ∂obj ${fmt(M.sens.shadow[k])}`;
  } else {
    const v = M.vIdx.get(k);
    if (e == null) { V.diag.cls.push('warn'); V.diag.html = 'no equation: fix this or an amber cell'; }
    else {
      V.diag.html = blockTxt(M.blockOfEq[e]);
      if (M.varPart[v] === 'over') { V.diag.cls.push('bad'); V.diag.html += ' · in over-specified part'; }
      if (M.varPart[v] === 'under') { V.diag.cls.push('warn'); V.diag.html += ' · in under-specified part'; }
    }
  }
  const empties = M.warnings.filter(w => w.startsWith(k + ' refers to empty'));
  if (empties.length) { V.diag.cls.push('warn'); V.diag.html += ' · ' + esc(empties.map(w => w.split(' ')[4]).join(', ')) + ' empty'; }
  V.diag.title = V.diag.html.replace(/<[^>]+>/g, '');
  return V;
}
export function baseViews(k) {
  const M = model, c = sheet[k] || {}, n = M.nodes[k];
  const V = { name: { cls: ['fname'], html: '', title: '', style: '' }, value: { cls: ['fval'], html: '', title: '', style: '' }, formula: { cls: ['fform'], html: '', title: '', style: '' } };
  if (c.name) {
    const h = handleOf(c.name);
    if (!n || n.kind === 'label') {
      const lf = labelField();
      if (lf) {
        V[lf].cls.push('label'); V[lf].html = esc(c.name);
        if (/^[A-Z][A-Z &+·-]+$/.test(c.name)) V[lf].cls.push('head');
        if (k === 'A1') V[lf].cls.push('title');
      }
    } else {
      if (!view.name) V.value.title = c.name;
      const desc = h ? c.name.trim().slice(h.length).trim() : c.name;
      V.name.html = h ? `<b>${esc(h)}</b> <span class="desc">${esc(desc)}</span>` : `<span class="desc">${esc(desc)}</span>`;
      V.name.title = h ? `Formulas refer to this cell as ${h}` : '';
      if (h && M.dupNames.has(h) && M.names.get(h) !== k) { V.name.cls.push('err'); V.name.title = `${h} is already used by ${M.names.get(h)}`; }
      else if (h && M.shadowed.has(h)) { V.name.cls.push('shadow'); V.name.title = `${h} looks like a cell address. Formulas mean this cell; reach cell ${h} as ${dollar(h)}`; }
    }
  }
  if (!n || n.kind === 'label') return V;
  if (n.kind === 'error' || n.err) {
    V.formula.cls.push('err'); V.formula.html = esc(c.formula); V.formula.title = n.msg || n.err;
    V.value.cls.push('err'); V.value.html = '#ERR'; V.value.title = n.msg || n.err;
    return V;
  }
  if (n.aux && n.aux.length) V.formula.cls.push('nonsmooth');
  if (n.kind === 'objective') {
    V.value.cls.push('num', 'objv');
    V.value.html = M.solved ? `<span class="v">${fmt(M.objVal)}</span>` : '—';
    V.formula.html = esc(c.formula);
    if (M.opt && !M.opt.ok) { V.value.cls.push('fail'); V.value.title = 'Optimisation failed: ' + M.opt.msg; }
    return V;
  }
  if (n.kind === 'ineq') {
    const r = M.ineqVal && M.ineqVal[k], act = M.sens && M.sens.active[k];
    V.value.cls.push('con');
    if (!M.solved || !r) V.value.html = '—';
    else if (act) { V.value.cls.push('ok', 'active'); V.value.html = '● active'; }
    else if (r.r <= 1e-8) { V.value.cls.push('ok'); V.value.html = '✓ slack ' + fmt(-r.h); }
    else { V.value.cls.push('bad'); V.value.html = '✗ off by ' + fmt(r.h); }
    V.formula.html = esc(c.formula);
    return V;
  }
  const e = M.eqIndex.get(k);
  if (n.kind === 'constraint') {
    const r = M.resid[e], mv = M.matchE[e];
    V.value.cls.push('con');
    if (!M.solved || !r) V.value.html = '—';
    else if (Math.abs(r.r) < 1e-8) { V.value.cls.push('ok'); V.value.html = '✓ holds'; }
    else { V.value.cls.push('bad'); V.value.html = 'off by ' + fmt(r.a - r.b); }
    V.formula.html = (mv >= 0 ? `<span class="tag">→${esc(disp(M.freeVars[mv]))}</span>` : `<span class="tag x">✗</span>`) + esc(c.formula);
    if (M.eqPart[e] === 'over') { V.value.cls.push('over'); V.formula.cls.push('over'); }
    return V;
  }
  // a variable cell
  V.value.cls.push('num');
  V.value.html = `<span class="v">${fmt(c.value)}</span>`;
  let active = null;
  if (c.fixed) V.value.cls.push(c.opt ? 'opt' : 'fixed');
  else {
    const v = M.vIdx.get(k), me = M.matchV[v];
    if (me < 0) V.value.cls.push('under');
    else {
      active = me;
      const b = M.blockOfEq[me], blk = M.blocks[b];
      if (blk.eqs.length > 1 || M.eqs[me].refs.includes(k)) { V.value.cls.push('loop'); V.value.style = `--bc:${blockColor(b)}`; }
      const bs = M.blockStatus[b]; if (bs && !bs.ok) { V.value.cls.push('fail'); V.value.title = 'Solve failed: ' + bs.msg; }
      if (M.varPart[v] === 'over') V.value.cls.push('over');
      if (M.varPart[v] === 'under') V.value.cls.push('under');
    }
  }
  // formula column: the equation that determines this cell is shown here in full ink;
  // a cell's own formula that now determines something else is greyed with →target.
  if (active != null && M.eqs[active].id !== k) {
    const q = M.eqs[active];
    V.formula.cls.push('moved');
    V.formula.html = `<span class="from">${esc(disp(q.owner))} ⟹</span>${esc(eqText(q))}`;
    V.formula.title = `Equation from ${q.owner}${q.kind !== 'formula' ? ' (lowered ' + (q.node.what || '') + ')' : ''}: ${eqText(q)}` + (n.kind === 'formula' ? `\nOwn formula (now inactive): = ${c.formula}` : '');
  } else if (n.kind === 'formula') {
    const mv = M.matchE[e];
    if (active === e) V.formula.html = esc(c.formula);
    // the formula still belongs to this cell, but it is shown only where it is in use
    else if (mv >= 0) { const t = disp(M.freeVars[mv]); V.formula.html = `<span class="tag">→ ${esc(t)}</span>`; V.formula.title = `This cell's formula (${c.formula}) now determines ${t}. Clear the value to bring it back.`; }
    else { V.formula.cls.push('ghost', 'over'); V.formula.html = `<span class="tag x">✗</span>${esc(c.formula)}`; V.value.cls.push('over'); V.formula.title = 'No unknown left for this equation (over-specified)'; }
  } else if (!c.fixed && active == null) {
    V.formula.cls.push('under'); V.formula.html = '<span class="hint">needs an equation, or fix it</span>';
  }
  if (c.opt) {
    const o = c.opt, rng = o.lo != null || o.hi != null ? ` ∈ [${o.lo != null ? fmt(o.lo) : '−∞'}, ${o.hi != null ? fmt(o.hi) : '∞'}]` : '';
    const tag = `<span class="tag opt">opt</span>`;
    if (n.kind === 'number') { V.formula.html = tag + `<span class="optr">${esc(rng.trim() || 'unbounded')}</span>`; V.formula.title = 'Decision variable: the optimiser chooses this value. Edit to change the bounds; clear to fix it again.'; }
    else V.formula.html = tag + V.formula.html;
    V.value.title = (V.value.title ? V.value.title + '\n' : '') + 'Optimised' + rng;
  }
  return V;
}
// diagnostics text for objective and inequality cells
function optDiag(k, n) {
  const M = model, O = M.opt, S = M.sens;
  if (n.kind === 'objective') {
    if (!M.decision.length) return `${n.sense === 'max' ? 'maximise' : 'minimise'} · nothing optimised yet: mark inputs <b>opt</b>`;
    if (!O) return 'not optimised: the sheet is not square';
    return `${n.sense === 'max' ? 'maximise' : 'minimise'} · ${O.ok ? `${O.solver === 'pounce' ? '<span class="pc">POUNCE</span>' : 'reduced space'} ${O.iters} it` : '✗ ' + esc(O.msg)}`;
  }
  if (!M.objective) return 'check only (no objective on the sheet)';
  if (S && S.active[k]) return `active · ∂obj/∂slack ${fmt(S.mu[k])}`;
  return 'inactive';
}
function optDiagCls(k, n) {
  const M = model;
  if (n.kind === 'objective') return M.opt && !M.opt.ok ? ['bad'] : !M.decision.length ? ['warn'] : [];
  const r = M.ineqVal && M.ineqVal[k];
  return r && r.r > 1e-8 ? ['bad'] : [];
}

export function relatedCells() {
  const M = model, out = { prec: new Set(), target: null }, k = sel.k, n = M.nodes[k];
  if (!n) return out;
  if (n.kind === 'objective' || n.kind === 'ineq') {
    const s = new Set(); if (n.ast) refsOf(n.ast, s); else { refsOf(n.lhs, s); refsOf(n.rhs, s); }
    s.forEach(r => out.prec.add(isAux(r) ? auxOwner(r) : r));
    return out;
  }
  let e = -1;
  if (isVarKind(n) && !sheet[k].fixed) e = M.matchV[M.vIdx.get(k)];
  else if (n.kind === 'constraint' && M.eqIndex.has(k)) e = M.eqIndex.get(k);
  if (e >= 0) M.eqs[e].inc.forEach(r => { const c = isAux(r) ? auxOwner(r) : r; if (c !== k) out.prec.add(c); });
  const own = M.eqIndex.get(k);
  if (own != null && M.matchE[own] >= 0) { let t = M.freeVars[M.matchE[own]]; if (isAux(t)) t = auxOwner(t); if (t !== k) out.target = t; }
  return out;
}

export function renderGrid() {
  const [nr, ng] = gridSize();
  if ([nr, ng, shown()].join() !== builtFor) buildGrid();
  const rel = relatedCells();
  const over = new Set(model.unmatchedEqs.length ? overCandidates(model) : []);
  const under = new Set(model.unmatchedVars.length ? underCandidates(model) : []);
  const [sg, sr] = splitKey(sel.k);
  grid.querySelectorAll('th[data-col]').forEach(th => th.classList.toggle('hl', +th.dataset.col === sg));
  grid.querySelectorAll('th[data-row]').forEach(th => th.classList.toggle('hl', +th.dataset.row === sr));
  const F = shown(), selBlock = view.structure ? structBlock(sel.k) : null;
  for (let r = 0; r < ROWS; r++) for (let g = 0; g < GROUPS; g++) {
    const k = mk(g, r), V = views(k);
    // structure view: every cell takes the colour of the block that solves it. Simultaneous
    // loops get a strong block colour, one-equation blocks a faint neutral, everything else dims.
    let sStyle = '', sCls = null, badge = '';
    if (view.structure) {
      const b = structBlock(k), n = model.nodes[k];
      if (b != null) {
        const blk = model.blocks[b], loop = blk.eqs.length > 1 || model.eqs[blk.eqs[0]].refs.includes(model.freeVars[blk.vars[0]]);
        sStyle = loop ? `background:color-mix(in srgb,${blockColor(b)} 26%,transparent);--bc:${blockColor(b)}` : `background:color-mix(in srgb,var(--muted) 9%,transparent);--bc:var(--muted)`;
        badge = `<span class="bnum">${b + 1}</span>`;
        if (selBlock != null && b === selBlock) sCls = 'inblock';
      } else if (n && (n.kind === 'label' || (isVarKind(n) && sheet[k].fixed))) sCls = 'dim';
    }
    F.forEach((f, i) => {
      const td = $(`${f[0]}-${k}`), v = V[f];
      if (i === 0) v.cls.push('gstart');
      if (sCls) v.cls.push(sCls);
      if (sStyle && !v.cls.includes('over') && !v.cls.includes('under')) v.style = (v.style ? v.style + ';' : '') + sStyle;
      if (badge && f === 'value') v.html = badge + v.html;
      if (k === sel.k) v.cls.push(f === sel.f ? 'sel' : 'rowsel');
      if (f === 'value') {
        if (rel.prec.has(k)) v.cls.push('prec');
        if (rel.target === k) v.cls.push('target');
        if (over.has(k)) v.cls.push('cand-over');
        if (under.has(k)) v.cls.push('cand-under');
      }
      td.className = v.cls.join(' ');
      // the fill handle: drag it to copy this cell down or across, as in Excel
      if (k === sel.k && f === sel.f && sheet[k]) v.html += '<span class="fillh" title="Drag to fill (relative references shift). Double-click: fill down beside the next column."></span>';
      td.innerHTML = v.html;
      td.title = v.title;
      td.style.cssText = v.style;
    });
  }
  // text overflows into the next cell only when that cell is empty, as in any spreadsheet
  grid.querySelectorAll('td.label').forEach(td => { const nx = td.nextElementSibling; if (nx && nx.textContent.trim()) td.classList.add('clip'); });
}
// the block that solves a cell (free variable or matched constraint), or null
export function structBlock(k) {
  const M = model, n = M.nodes[k], c = sheet[k];
  if (!n) return null;
  if (isVarKind(n) && !c.fixed) { const me = M.matchV[M.vIdx.get(k)]; return me >= 0 ? M.blockOfEq[me] : null; }
  if (n.kind === 'constraint' && !n.err) { const e = M.eqIndex.get(k); return e != null && M.matchE[e] >= 0 ? M.blockOfEq[e] : null; }
  return null;
}
