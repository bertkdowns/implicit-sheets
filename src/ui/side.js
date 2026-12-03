// Side panel: model summary, solve order, solver details, incidence matrix.

import { lastNL, model, sheet, view } from '../core/state.js';
import { overCandidates, underCandidates } from '../core/structure.js';
import { auxOwner, esc, finite, fmt, isAux } from '../core/util.js';
import { pounce } from '../solve/pounce.js';
import { select } from './app.js';
import { BLOCK_COLORS } from './config.js';
import { $ } from './dom.js';
import { togglePin } from './edits.js';
import { blockColor, disp } from './format.js';

export function chip(k) { return `<span class="chip" data-k="${k}" data-act="pin">${esc(disp(k))} <span style="color:var(--muted)">${k}</span></span>`; }
export function renderPounceStatus() {
  const p = $('pstat');
  const t = { idle: 'POUNCE: not loaded', loading: 'POUNCE: loading…', ready: 'POUNCE ready', failed: 'POUNCE unavailable' }[pounce.state];
  p.textContent = t;
  p.className = 'pill click ' + (pounce.state === 'ready' ? 'solved' : pounce.state === 'failed' ? 'over' : '');
  p.title = pounce.state === 'ready' ? `Loaded from ${pounce.src}` : pounce.state === 'failed' ? pounce.msg : 'Click to load the POUNCE WebAssembly solver';
}

export function renderSide() {
  const M = model, V = M.freeVars.length, E = M.eqs.length, dof = V - E;
  let h = '';
  if (view.structure) {
    const loops = M.blocks.filter(b => b.eqs.length > 1).length;
    h += `<h2>Structure view</h2><div class="help"><p>Each cell is coloured by the block that solves it; the number is its place in the solve order. Coloured cells are simultaneous loops (${loops} here), faint grey cells are solved one at a time, and dimmed cells are fixed inputs or text. Select a cell to outline the rest of its block.</p></div>`;
  }
  h += '<h2>Model</h2><div class="stats">' +
    `<div class="stat"><div class="n">${M.nVars}</div><div class="l">variables</div></div>` +
    `<div class="stat"><div class="n">${M.nVars - (V - M.nAux)}</div><div class="l">fixed</div></div>` +
    `<div class="stat"><div class="n">${E - M.nAux}</div><div class="l">equations${M.nAux ? ` <span title="hidden: ${M.nAux} lowering variables and equations">+${M.nAux}</span>` : ''}</div></div>` +
    `<div class="stat"><div class="n" style="color:${dof === 0 ? 'var(--ok)' : dof > 0 ? 'var(--under)' : 'var(--over)'}">${dof > 0 ? '+' : ''}${dof}</div><div class="l">DOF</div></div>` +
    (M.decision.length ? `<div class="stat"><div class="n" style="color:var(--opt)">${M.decision.length}</div><div class="l">optimised</div></div>` : '') + '</div>';
  const no = M.unmatchedEqs.length, nu = M.unmatchedVars.length;
  if (no) h += `<div class="status over"><b>Over-specified:</b> ${no} equation${no > 1 ? 's' : ''} (${M.unmatchedEqs.map(e => esc(disp(M.eqs[e].owner))).join(', ')}) can't be assigned to any unknown. Free one of these fixed cells:<div class="chips">${overCandidates(M).map(chip).join('')}</div></div>`;
  if (nu) h += `<div class="status under"><b>Under-specified:</b> ${nu} unknown${nu > 1 ? 's have' : ' has'} no equation. Fix one of:<div class="chips">${underCandidates(M).map(chip).join('')}</div></div>`;
  if (!no && !nu) {
    const bad = M.blockStatus.filter(s => s && !s.ok).length;
    h += `<div class="status"><b style="color:var(--ok)">Structurally square ✓</b> ${M.solved ? (bad ? `· <span style="color:var(--over)">${M.whole ? 'POUNCE did not converge' : bad + ' block(s) failed'}</span>` : `· solved in ${M.solveMs.toFixed(1)} ms`) : '· not solved yet'}</div>`;
  }
  if (M.warnings.length) h += `<div class="warn" style="margin-top:6px">${M.warnings.map(esc).join('<br>')}</div>`;
  h += optimisationHTML(M);

  h += `<h2>Solve order (${M.blocks.length} blocks)</h2>`;
  if (M.whole) h += `<div class="note" style="margin-bottom:4px">Whole sheet sent to POUNCE as one NLP: ${esc(M.whole.msg)}${M.whole.iters != null ? `, ${M.whole.iters} iterations` : ''}.</div>`;
  h += '<div class="blocks">';
  M.blocks.forEach((b, i) => {
    const s = M.blockStatus[i], loop = b.eqs.length > 1 || M.eqs[b.eqs[0]].refs.includes(M.freeVars[b.vars[0]]);
    const first = M.freeVars[b.vars[0]];
    h += `<div class="blk" data-k="${isAux(first) ? auxOwner(first) : first}"><span class="sw" style="${loop ? `background:${blockColor(i)}` : ''}"></span>
      <span style="width:22px;color:var(--muted)">${i + 1}</span>
      <span class="vs">${b.vars.map(v => esc(disp(M.freeVars[v]))).join(' ')}${b.eqs.length > 1 ? ` <span style="color:var(--muted)">(${b.eqs.length}×${b.eqs.length})</span>` : loop ? ' <span style="color:var(--muted)">(self)</span>' : ''}${b.hasComp ? ' <span style="color:var(--moved)">⊥</span>' : ''}</span>
      <span class="st ${s && !s.ok ? 'bad' : ''}" title="${s ? esc(s.msg || '') : ''}">${s ? (s.solver === 'pounce' ? '<span class="pc">POUNCE</span> ' : '') + (s.ok ? s.iters + ' it' : '✗') : ''}</span></div>`;
  });
  h += '</div>';

  h += '<h2>Solver</h2><div class="help">';
  h += `<p>${{ auto: 'Auto: each block goes to the built-in Newton solver. Blocks with complementarity (⊥), and blocks where Newton fails, go to POUNCE.', newton: 'Newton only: ⊥ pairs are solved through the Fischer–Burmeister equation u + v = √(u² + v²).', pounce: 'POUNCE: every matched equation goes into one NLP. ⊥ pairs become bounds plus a penalty objective Σ u·v.' }[$('mode').value]}</p>`;
  h += `<p>POUNCE: ${pounce.state === 'ready' ? `loaded from <code>${esc(pounce.src)}</code>` : pounce.state === 'failed' ? `<span style="color:var(--over)">${esc(pounce.msg)}</span>` : pounce.state}</p>`;
  if (lastNL) h += `<details><summary>Last .nl sent to POUNCE</summary><pre>${esc(lastNL)}</pre></details>`;
  if (pounce.lastResult && !pounce.lastResult.error) { const r = pounce.lastResult; h += `<details><summary>Last POUNCE result</summary><pre>${esc(JSON.stringify({ status: r.status, iterations: r.iterations, objective: r.objective, constraint_violation: r.constraint_violation, complementarity: r.complementarity, x: r.x }, null, 1))}</pre></details>`; }
  h += '</div>';

  h += '<h2>Incidence, block-triangular order</h2><div class="inc">' + incidenceSVG(M) + '</div>';
  h += `<h2>Legend</h2><div class="legend">
    <span class="sw" style="color:var(--fixed);font-weight:700;text-align:right;padding-right:3px">2.5</span><span>blue value = fixed (input or spec)</span>
    <span class="sw" style="color:var(--opt);font-weight:700;text-align:right;padding-right:3px">2.5</span><span>orange value = optimised (decision variable)</span>
    <span class="sw" style="color:var(--moved);font-weight:700">D ⟹</span><span>formula shown where it now applies, and where it came from</span>
    <span class="sw" style="color:var(--moved);font-weight:700">→ D</span><span>this cell's formula has moved to D (hover to see it)</span>
    <span class="sw" style="box-shadow:inset 3px 0 0 ${BLOCK_COLORS[0]}"></span><span>part of an algebraic loop (solved together)</span>
    <span class="sw" style="color:var(--moved)">⊥</span><span>MIN/MAX/ABS/IF lowered to complementarity</span>
    <span class="sw" style="background:var(--over-bg)"></span><span>over-specified region</span>
    <span class="sw" style="background:var(--under-bg)"></span><span>under-specified region</span>
  </div>`;
  h += `<h2>Keys</h2><div class="help">
    <p>Arrows move between name / value / formula. Type to edit, <code>Enter</code> commits. While typing a formula, click a cell to insert its name.</p>
    <p>Formulas use names directly (<code>f*(L/D)*rho*v^2/2</code>). Names are case-sensitive. A name that looks like an address (<code>T1</code>) wins; write <code>$T$1</code> for the cell.</p>
    <p><code>F4</code> fix/unfix. <code>Del</code> clears the field. Clearing a fixed formula cell's value un-fixes it. <code>Ctrl/Cmd+Z</code> undo.</p>
    <p>Non-smooth: <code>MIN</code>, <code>MAX</code>, <code>ABS</code>, <code>IF(a &gt; b, then, else)</code>. Ranges as in Excel: <code>SUM(A4:A8)</code>; blank and text cells are skipped.</p>
    <p>Drag the square at the selected cell's corner to fill; addresses shift, <code>$</code> pins, names stay. Double-click it to fill down beside the next column.</p>
    <p>Right-click a row number, column letter or cell to insert or delete rows and columns; formulas follow the cells.</p>
    <p>Optimisation: one cell with <code>MINIMIZE(expr)</code> or <code>MAXIMIZE(expr)</code>; inequality cells <code>a &lt;= b</code>; decision variables by typing <code>opt</code> or <code>opt 0.01..0.2</code> in a value cell's formula column (or <code>F4</code>: fixed → free → optimised).</p>
  </div>`;
  $('side').innerHTML = h;
  $('side').querySelectorAll('[data-k]').forEach(el => el.onclick = () => {
    if (el.dataset.act === 'pin') { select(el.dataset.k, 'value'); togglePin(el.dataset.k); } else select(el.dataset.k, 'value');
  });
}

// the Optimisation section: objective, decision variables, active constraints, sensitivities
function optimisationHTML(M) {
  if (!M.objective && !M.decision.length && !M.ineqs.length) return '';
  const on = M.objective && M.nodes[M.objective], O = M.opt, S = M.sens;
  let h = '<h2>Optimisation</h2>';
  if (!on) {
    h += `<div class="status under">${M.decision.length ? 'Cells are marked <b>opt</b> but' : 'Inequalities are checked, but'} there is no objective. Add a cell with <code>MINIMIZE(expr)</code> or <code>MAXIMIZE(expr)</code>.</div>`;
    return h;
  }
  if (on.err) return h + `<div class="status over">${esc(on.err)}</div>`;
  h += `<div class="status"><b>${on.sense === 'max' ? 'Maximise' : 'Minimise'} ${esc(disp(M.objective))}</b> = <b style="color:var(--opt)">${fmt(M.objVal)}</b>`;
  if (!M.decision.length) h += '<br><span class="note">No decision variables yet. Type <code>opt</code> or <code>opt lo..hi</code> in the formula column of a value cell.</span>';
  else if (!O) h += '<br><span style="color:var(--over)">Not optimised: the sheet is not structurally square.</span>';
  else h += ` · ${O.ok ? `<span style="color:var(--ok)">optimal ✓</span> ${O.solver === 'pounce' ? '<span class="pc">POUNCE</span> full space' : 'reduced space'}, ${O.iters} it, ${O.ms.toFixed(0)} ms` : `<span style="color:var(--over)">${esc(O.msg)}</span>`}`;
  h += '</div>';
  if (M.decision.length) {
    h += '<div class="blocks">' + M.decision.map(k => {
      const o = sheet[k].opt || {}, at = S && S.atBound[k];
      return `<div class="blk" data-k="${k}"><span class="sw" style="background:var(--opt)"></span><span class="vs">${esc(disp(k))} = ${fmt(sheet[k].value)}</span>
        <span class="st">[${o.lo != null ? fmt(o.lo) : '−∞'}, ${o.hi != null ? fmt(o.hi) : '∞'}]${at ? ` · at ${at === 'lo' ? 'lower' : 'upper'}` : ''}</span></div>`;
    }).join('') + '</div>';
  }
  const act = S ? Object.keys(S.mu) : [];
  if (act.length) h += `<div class="note" style="margin-top:4px">Active: ${act.map(k => `<b>${esc(disp(k))}</b> (∂obj/∂slack ${fmt(S.mu[k])})`).join(', ')}</div>`;
  if (S) {
    const rows = Object.entries(S.shadow).filter(([, v]) => finite(v) && v !== 0).sort((a, b) => Math.abs(b[1] * (sheet[b[0]].value || 1)) - Math.abs(a[1] * (sheet[a[0]].value || 1))).slice(0, 10);
    if (rows.length) {
      h += `<details open><summary>Sensitivities: ∂${esc(disp(M.objective))}/∂input</summary><div class="note">Change in the objective per unit increase of each fixed input, with everything else re-solved${M.decision.length ? ' and re-optimised' : ''}. Largest relative effect first.</div><div class="blocks">`;
      h += rows.map(([k, v]) => `<div class="blk" data-k="${k}"><span class="vs">${esc(disp(k))}</span><span class="st">${fmt(v)}</span></div>`).join('');
      h += '</div></details>';
    }
  }
  return h;
}

export function incidenceSVG(M) {
  const rows = [], cols = [];
  M.blocks.forEach(b => { b.eqs.forEach(e => rows.push(e)); b.vars.forEach(v => cols.push(v)); });
  M.unmatchedEqs.forEach(e => rows.push(e)); M.unmatchedVars.forEach(v => cols.push(v));
  if (!rows.length && !cols.length) return '<div class="note">No equations yet.</div>';
  const cs = Math.max(9, Math.min(16, Math.floor(280 / Math.max(rows.length, cols.length, 1))));
  const L = 64, T = 52, W = L + cols.length * cs + 4, H = T + rows.length * cs + 4;
  const ci = new Map(cols.map((v, i) => [v, i]));
  const eqLabel = q => q.id === q.owner ? disp(q.owner) : `${disp(q.owner)}~${q.id.split('~')[1]}`;
  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  rows.forEach((e, i) => { if (M.eqPart[e] !== 'well') s += `<rect x="0" y="${T + i * cs}" width="${L - 2}" height="${cs}" fill="var(--${M.eqPart[e]}-bg)"/>`; });
  cols.forEach((v, j) => { if (M.varPart[v] !== 'well') s += `<rect x="${L + j * cs}" y="0" width="${cs}" height="${T - 2}" fill="var(--${M.varPart[v]}-bg)"/>`; });
  let off = 0;
  M.blocks.forEach((b, i) => {
    const n = b.eqs.length;
    if (n > 1) s += `<rect x="${L + off * cs}" y="${T + off * cs}" width="${n * cs}" height="${n * cs}" fill="${blockColor(i)}" fill-opacity=".12" stroke="${blockColor(i)}" stroke-width="1"/>`;
    off += n;
  });
  rows.forEach((e, i) => {
    s += `<text x="${L - 4}" y="${T + i * cs + cs * .75}" text-anchor="end">${esc(eqLabel(M.eqs[e]))}</text>`;
    M.eqs[e].adj.forEach(v => {
      const j = ci.get(v), x = L + j * cs + cs / 2, y = T + i * cs + cs / 2;
      if (M.matchE[e] === v) s += `<rect x="${x - cs * .32}" y="${y - cs * .32}" width="${cs * .64}" height="${cs * .64}" rx="2" fill="var(--ink)"/>`;
      else s += `<circle cx="${x}" cy="${y}" r="${cs * .2}" fill="var(--muted)"/>`;
    });
  });
  cols.forEach((v, j) => { const x = L + j * cs + cs * .7; s += `<text transform="translate(${x},${T - 4}) rotate(-60)">${esc(disp(M.freeVars[v]))}</text>`; });
  return s + '</svg><div class="note">Rows are equations (~n = hidden lowering equations), columns are unknowns. ■ = matched pair, ● = other incidence. Off-diagonal dots sit below the shaded blocks, so the blocks can be solved in order.</div>';
}
