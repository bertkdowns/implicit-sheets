// The inspector strip under the formula bar.

import { evalAst } from '../core/formula.js';
import { auxVals, model, sel, sheet } from '../core/state.js';
import { esc, finite, fmt } from '../core/util.js';
import { makeGetter } from '../solve/numerics.js';

import { select } from './app.js';
import { $ } from './dom.js';
import { setOpt, setValue, togglePin } from './edits.js';
import { astStr, disp, eqHTML } from './format.js';

export function blockDesc(b, exclude) {
  const M = model, blk = M.blocks[b], s = M.blockStatus[b], size = blk.eqs.length;
  const others = blk.vars.map(v => disp(M.freeVars[v])).filter(x => x !== exclude);
  let t = `Block ${b + 1} of ${M.blocks.length}: ` + (size === 1 ? '1 equation, 1 unknown' : `${size}×${size} simultaneous with ${others.join(', ')}`);
  if (s) t += s.ok ? ` · ${s.solver === 'pounce' ? 'POUNCE' : 'Newton'}, ${s.iters} iteration${s.iters === 1 ? '' : 's'}` : ` · <span style="color:var(--over)">failed: ${esc(s.msg)}</span>`;
  return t;
}
export function loweredHTML(k) {
  const M = model, n = M.nodes[k];
  if (!n || !n.aux || !n.aux.length || n.err) return '';
  const g = makeGetter(M);
  const lines = n.auxEqs.map((ae, i) => {
    const q = M.eqs[M.eqIndex.get(`${k}~${i + 1}`)];
    if (!q) return '';
    if (ae.kind === 'comp') {
      const u = evalAst(ae.u, g), v = evalAst(ae.v, g);
      return `${eqHTML(q, null)} <span style="color:var(--muted)">  [${fmt(u)} · ${fmt(v)}]</span>`;
    }
    return eqHTML(q, null);
  });
  const vars = n.aux.map(a => `${esc(disp(a.key))} = ${fmt(auxVals[a.key])} <span style="color:var(--faint)">(${esc(a.role)})</span>`).join(', ');
  return `<div class="note" style="margin-top:6px">Non-smooth parts lowered to complementarity, hidden variables ${vars}:</div><div class="eq">${lines.join('<br>')}</div>`;
}

export function renderInspector() {
  const M = model, k = sel.k, n = M.nodes[k], c = sheet[k] || {};
  const h = M.handles[k];
  let who = `<div class="who"><b>${k}</b> ${h ? `<span class="lab">${esc(h)}</span>` : ''}<div style="margin-top:4px">`;
  let what = '', val = '';
  if (!n) {
    who += '<span class="pill">empty</span>';
    what = '<div class="note">Name: a handle (first word) plus description, e.g. <code>D diameter, m</code>. Value: a number (becomes a fixed input). Formula: e.g. <code>mdot/(rho*Ax)</code> or <code>A4*2</code>; <code>a == b</code> is a pure constraint. A name wins over an address that looks the same; <code>$B$7</code> always means the cell.</div>';
  } else if (n.kind === 'label') {
    who += '<span class="pill">label</span>';
    what = '<div class="note">Text only. Not part of the model. Give it a value or formula to make it a variable.</div>';
  } else if (n.kind === 'error' || n.err) {
    who += '<span class="pill over">error</span>';
    what = `<div class="note" style="color:var(--over)">${esc(n.msg || n.err)}. Excluded from the model.</div>`;
  } else if (n.kind === 'objective') {
    const O = M.opt;
    who += `<span class="pill opt">objective · ${n.sense === 'max' ? 'maximise' : 'minimise'}</span>`;
    what = `<div class="eq">${esc(n.sense === 'max' ? 'maximise ' : 'minimise ')}${esc(astStr(n.disp))} = <b>${fmt(M.objVal)}</b></div>`;
    if (!M.decision.length) what += '<div class="note">Nothing is optimised yet. Mark inputs as decision variables: type <code>opt</code> (or <code>opt 0.01..0.2</code>) in the formula column of a value cell, or press F4 on a cell until it turns orange. Meanwhile the diagnostics column shows how the objective responds to each input (∂obj).</div>';
    else if (!O) what += '<div class="note" style="color:var(--over)">The sheet is not structurally square, so it cannot be optimised.</div>';
    else what += `<div class="note">${M.decision.length} decision variable${M.decision.length > 1 ? 's' : ''} (${M.decision.map(x => esc(disp(x))).join(', ')}) · ${O.ok ? `${O.solver === 'pounce' ? 'POUNCE, full space' : 'reduced space'}, ${O.iters} iterations, ${O.ms.toFixed(0)} ms` : `<span style="color:var(--over)">${esc(O.msg)}</span>`}</div>`;
  } else if (n.kind === 'ineq') {
    const r = M.ineqVal && M.ineqVal[k], S = M.sens;
    who += '<span class="pill opt">inequality</span>';
    what = `<div>${M.objective ? 'Enforced by the optimiser.' : 'Checked only: there is no objective, so nothing is changed to satisfy it.'}</div>
            <div class="eq">${esc(astStr(n.dispL))} ${n.op === '>=' ? '≥' : '≤'} ${esc(astStr(n.dispR))}</div>`;
    if (r) what += `<div class="note">${fmt(r.a)} ${n.op === '>=' ? '≥' : '≤'} ${fmt(r.b)} · ${S && S.active[k] ? `active: one more unit of slack changes the objective by ${fmt(S.mu[k])}` : r.r <= 1e-8 ? `slack ${fmt(-r.h)}` : `<span style="color:var(--over)">violated by ${fmt(r.h)}</span>`}</div>`;
  } else if (n.kind === 'constraint') {
    const e = M.eqIndex.get(k), mv = M.matchE[e], r = M.resid[e];
    who += '<span class="pill">constraint</span>';
    what = `<div>Pure equation, no home variable. ${mv >= 0 ? `Determines <b>${esc(disp(M.freeVars[mv]))}</b>.` : '<span style="color:var(--over)">No unknown left for it (over-specified).</span>'}</div>
            <div class="eq">${eqHTML(M.eqs[e], mv >= 0 ? M.freeVars[mv] : null)}</div>
            ${r ? `<div class="note">residual ${fmt(r.a - r.b)}${mv >= 0 ? ' · ' + blockDesc(M.blockOfEq[e]) : ''}</div>` : ''}`;
  } else {
    const fixed = !!c.fixed, e = M.eqIndex.get(k);
    if (c.opt) {
      const S = M.sens, at = S && S.atBound[k];
      who += '<span class="pill opt">optimised</span>';
      what = M.objective ? `<div>A decision variable: the optimiser chooses its value${at ? `, which sits on its ${at === 'lo' ? 'lower' : 'upper'} bound. Moving that bound by one unit changes the objective by <b>${fmt(S.bound[k])}</b>.` : '.'}</div>`
                         : '<div style="color:var(--under)">Marked as optimised, but the sheet has no MINIMIZE/MAXIMIZE cell, so it is held like a fixed input.</div>';
      if (n.kind === 'formula') what += `<div class="note">Its own formula still holds: ${M.matchE[e] >= 0 ? `it now determines <b>${esc(disp(M.freeVars[M.matchE[e]]))}</b>` : '<span style="color:var(--over)">but has no unknown left (over-specified)</span>'}.</div>`;
    } else if (fixed) {
      who += '<span class="pill fixed">fixed</span>';
      what = '<div>An input, held at its value.</div>';
      if (n.kind === 'formula') {
        const mv = M.matchE[e];
        if (mv >= 0) {
          const t = M.freeVars[mv];
          what = `<div>Held at its value. Its formula now determines <b>${esc(disp(t))}</b>:</div><div class="eq">${eqHTML(M.eqs[e], t)}</div><div class="note">${blockDesc(M.blockOfEq[e], disp(t))}. Clear the value to send the formula back.</div>`;
        } else {
          const r = M.resid[e];
          what = `<div style="color:var(--over)">Held at its value, but its formula has no unknown left to determine. Free one of the red-dashed cells.</div><div class="eq">${eqHTML(M.eqs[e], null)}</div>${r ? `<div class="note">The formula gives ${fmt(r.b)}; the fixed value is ${fmt(r.a)}.</div>` : ''}`;
        }
      }
    } else {
      const v = M.vIdx.get(k), me = M.matchV[v];
      if (me < 0) {
        who += '<span class="pill under">no equation</span>';
        what = '<div style="color:var(--under)">Unknown with no equation (under-specified). Its value is only a guess.</div><div class="note">Fix this cell (F4) or another amber-dashed one.</div>';
      } else {
        const q = M.eqs[me], moved = q.owner !== k;
        who += moved ? '<span class="pill moved">solved · moved eq</span>' : '<span class="pill solved">solved</span>';
        if (M.varPart[v] === 'over') who += ' <span class="pill over">over</span>';
        what = `<div>Determined by ${moved ? `the ${q.kind === 'formula' || q.kind === 'constraint' ? 'equation' : 'lowered ' + q.node.what + ' equation'} from <b>${esc(disp(q.owner))}</b> (${q.owner})` : 'its own formula'}:</div>
                <div class="eq">${eqHTML(q, k)}</div><div class="note">${blockDesc(M.blockOfEq[me], disp(k))}</div>`;
      }
    }
    if (fixed && !c.opt && M.sens && finite(M.sens.shadow[k])) what += `<div class="note">Raising it by one unit changes the objective by <b>${fmt(M.sens.shadow[k])}</b> (everything else re-solved${M.decision.length ? ' and re-optimised' : ''}).</div>`;
    const o = c.opt || {}, canOpt = M.objective || c.opt;
    val = `<div class="val"><input id="valIn" value="${finite(c.value) ? c.value : ''}" title="${c.opt ? 'Starting point / optimum' : fixed ? 'Fixed value' : 'Initial guess / current value'}">
           <button id="pinBtn" title="F4">${c.opt ? 'Fix' : fixed ? 'Unfix' : 'Fix'}</button>${canOpt ? `<button id="optBtn" title="Let the optimiser choose this value">${c.opt ? 'Stop optimising' : 'Optimise'}</button>` : ''}</div>
           ${c.opt ? `<div class="val bnds"><input id="loIn" placeholder="lower" value="${finite(o.lo) ? o.lo : ''}" title="Lower bound (blank: none)"><input id="hiIn" placeholder="upper" value="${finite(o.hi) ? o.hi : ''}" title="Upper bound (blank: none)"></div>` : ''}
           <div class="note" style="text-align:right">${c.opt ? 'start / optimum, bounds' : fixed ? 'spec' : 'guess / current value'}</div>`;
  }
  what += loweredHTML(k);
  $('inspect').innerHTML = who + '</div></div><div class="what">' + what + '</div><div>' + val + '</div>';
  const vi = $('valIn');
  if (vi) {
    vi.addEventListener('keydown', ev => { if (ev.key === 'Enter') setValue(k, parseFloat(vi.value)); if (ev.key === 'Escape') vi.blur(); ev.stopPropagation(); });
    $('pinBtn').onclick = () => togglePin(k);
    const ob = $('optBtn'); if (ob) ob.onclick = () => setOpt(k, !c.opt);
    const lo = $('loIn'), hi = $('hiIn');
    const num = el => el.value.trim() === '' ? null : parseFloat(el.value);
    for (const el of [lo, hi].filter(Boolean)) el.addEventListener('keydown', ev => {
      ev.stopPropagation();
      if (ev.key !== 'Enter') return;
      const a = num(lo), b = num(hi);
      if ((a != null && !finite(a)) || (b != null && !finite(b))) return;
      setOpt(k, true, a, b);
    });
  }
  $('inspect').querySelectorAll('.r[data-k]').forEach(s => s.onclick = () => select(s.dataset.k, 'value'));
}
