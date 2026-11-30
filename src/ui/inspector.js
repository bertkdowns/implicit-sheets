// The inspector strip under the formula bar.

import { evalAst } from '../core/formula.js';
import { auxVals, model, sel, sheet } from '../core/state.js';
import { esc, finite, fmt } from '../core/util.js';
import { makeGetter } from '../solve/numerics.js';

import { select } from './app.js';
import { $ } from './dom.js';
import { setValue, togglePin } from './edits.js';
import { disp, eqHTML } from './format.js';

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
  } else if (n.kind === 'constraint') {
    const e = M.eqIndex.get(k), mv = M.matchE[e], r = M.resid[e];
    who += '<span class="pill">constraint</span>';
    what = `<div>Pure equation, no home variable. ${mv >= 0 ? `Determines <b>${esc(disp(M.freeVars[mv]))}</b>.` : '<span style="color:var(--over)">No unknown left for it (over-specified).</span>'}</div>
            <div class="eq">${eqHTML(M.eqs[e], mv >= 0 ? M.freeVars[mv] : null)}</div>
            ${r ? `<div class="note">residual ${fmt(r.a - r.b)}${mv >= 0 ? ' · ' + blockDesc(M.blockOfEq[e]) : ''}</div>` : ''}`;
  } else {
    const fixed = !!c.fixed, e = M.eqIndex.get(k);
    if (fixed) {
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
    val = `<div class="val"><input id="valIn" value="${finite(c.value) ? c.value : ''}" title="${fixed ? 'Fixed value' : 'Initial guess / current value'}">
           <button id="pinBtn" title="F4">${fixed ? 'Unfix' : 'Fix'}</button></div>
           <div class="note" style="text-align:right">${fixed ? 'spec' : 'guess / current value'}</div>`;
  }
  what += loweredHTML(k);
  $('inspect').innerHTML = who + '</div></div><div class="what">' + what + '</div><div>' + val + '</div>';
  const vi = $('valIn');
  if (vi) {
    vi.addEventListener('keydown', ev => { if (ev.key === 'Enter') setValue(k, parseFloat(vi.value)); if (ev.key === 'Escape') vi.blur(); ev.stopPropagation(); });
    $('pinBtn').onclick = () => togglePin(k);
  }
  $('inspect').querySelectorAll('.r[data-k]').forEach(s => s.onclick = () => select(s.dataset.k, 'value'));
}
