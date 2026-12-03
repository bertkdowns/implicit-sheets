// Entry point: event wiring and start-up.

import { sel, setModel, sheet } from './core/state.js';
import { buildModel } from './core/structure.js';
import { fillDownEnd, fillTargets } from './core/fill.js';
import { mk, splitKey } from './core/util.js';
import { loadDemo } from './demo.js';
import { runSolve } from './solve/driver.js';
import { loadPounce, pounce, pounceHooks } from './solve/pounce.js';
import { refresh, render, select } from './ui/app.js';
import { EDITABLE, FIELD_LABEL, GROUPS, ROWS, shown } from './ui/config.js';
import { $, fx, grid, toast } from './ui/dom.js';
import { commitField, fieldText, fillCells, togglePin } from './ui/edits.js';
import { refText } from './ui/format.js';
import { buildGrid } from './ui/grid.js';
import { wireFiles } from './ui/files.js';
import { wireMenu } from './ui/menu.js';
import { load, pushUndo, save, undo } from './ui/persist.js';

// ============================================================ interaction
let editing = false;
// fill handle drag: the cells it would fill get a dashed outline until the mouse is released
let fill = null;
const showFill = ks => grid.querySelectorAll('td[data-k]').forEach(td => td.classList.toggle('fillr', ks.has(td.dataset.k)));
document.addEventListener('mousemove', ev => {
  if (!fill) return;
  const td = ev.target.closest && ev.target.closest('td[data-k]'); if (!td) return;
  fill.targets = fillTargets(fill.from, td.dataset.k); showFill(new Set(fill.targets));
});
document.addEventListener('mouseup', () => {
  if (!fill) return;
  const { from, targets } = fill; fill = null; showFill(new Set());
  if (targets.length) fillCells(from, targets);
});
grid.addEventListener('mousedown', ev => {
  if (ev.target.classList.contains('fillh')) { ev.preventDefault(); ev.stopPropagation(); fill = { from: sel.k, targets: [] }; return; }
  const td = ev.target.closest('td[data-k]'); if (!td) return;
  if (document.activeElement === fx && sel.f === 'formula') {
    ev.preventDefault();   // insert a reference instead of moving the selection
    const k = td.dataset.k, ins = refText(k);
    const a = fx.selectionStart, b = fx.selectionEnd;
    fx.value = fx.value.slice(0, a) + ins + fx.value.slice(b);
    const p = a + ins.length; fx.setSelectionRange(p, p);
    return;
  }
  if (document.activeElement === fx) { editing = false; commitField(sel.k, sel.f, fx.value); fx.blur(); }
  select(td.dataset.k, td.dataset.f);
});
grid.addEventListener('dblclick', ev => {
  if (ev.target.classList.contains('fillh')) {
    const end = fillDownEnd(sheet, sel.k, ROWS);
    if (end) fillCells(sel.k, fillTargets(sel.k, end)); else toast('Double-click fills down beside a filled column; drag to fill elsewhere');
    return;
  }
  if (ev.target.closest('td[data-k]')) startEdit();
});
function startEdit(ch) {
  if (!EDITABLE.has(sel.f)) { toast(`The ${FIELD_LABEL[sel.f]} column is computed`); return; }
  editing = true; fx.focus();
  fx.value = ch !== undefined ? ch : fieldText(sel.k, sel.f);
  fx.setSelectionRange(fx.value.length, fx.value.length);
}
function move(dx, dy) {
  const F = shown(), n = F.length;
  let [g, r] = splitKey(sel.k), fi = Math.max(0, F.indexOf(sel.f)) + dx;
  while (fi < 0) { if (g === 0) { fi = 0; break; } g--; fi += n; }
  while (fi > n - 1) { if (g === GROUPS - 1) { fi = n - 1; break; } g++; fi -= n; }
  r = Math.max(0, Math.min(ROWS - 1, r + dy));
  select(mk(g, r), F[fi]);
}
fx.addEventListener('focus', () => editing = true);
fx.addEventListener('keydown', ev => {
  if (ev.key === 'Enter' || ev.key === 'Tab') {
    ev.preventDefault(); editing = false; const v = fx.value; fx.blur(); commitField(sel.k, sel.f, v);
    ev.key === 'Tab' ? move(ev.shiftKey ? -1 : 1, 0) : move(0, ev.shiftKey ? -1 : 1);
  } else if (ev.key === 'Escape') { editing = false; fx.value = fieldText(sel.k, sel.f); fx.blur(); }
});
fx.addEventListener('blur', () => { if (editing) { editing = false; commitField(sel.k, sel.f, fx.value); } });
document.addEventListener('keydown', ev => {
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')) return;
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); undo(); return; }
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const arrows = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  if (arrows[ev.key]) { ev.preventDefault(); move(...arrows[ev.key]); }
  else if (ev.key === 'Enter' || ev.key === 'F2') { ev.preventDefault(); startEdit(); }
  else if (ev.key === 'Tab') { ev.preventDefault(); move(ev.shiftKey ? -1 : 1, 0); }
  else if (ev.key === 'F4') { ev.preventDefault(); togglePin(sel.k); }
  else if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); commitField(sel.k, sel.f, ''); }
  else if (ev.key.length === 1) { ev.preventDefault(); startEdit(ev.key); }
});
$('solveBtn').onclick = () => { setModel(buildModel()); runSolve($('mode').value); save(); render(); };
$('undoBtn').onclick = undo;
$('resetBtn').onclick = () => { pushUndo(); loadDemo(); refresh(); };
wireFiles();
wireMenu();
$('auto').onchange = refresh;
$('mode').onchange = refresh;
$('pstat').onclick = () => { if (pounce.state === 'idle' || pounce.state === 'failed') { pounce.state = 'idle'; loadPounce(); } };

pounceHooks.onStatus = render;
pounceHooks.onReady = refresh;

if (!load()) loadDemo();
buildGrid();
refresh();
