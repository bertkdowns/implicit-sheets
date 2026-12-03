// Editing cells.

import { filledCell } from '../core/fill.js';
import { model, sheet } from '../core/state.js';
import { isVarKind, kindOf } from '../core/structure.js';
import { NUM_RE, finite, optText, parseOpt } from '../core/util.js';
import { refresh } from './app.js';
import { EDITABLE, labelField } from './config.js';
import { toast } from './dom.js';
import { views } from './grid.js';
import { pushUndo } from './persist.js';

export function commitField(k, f, text) {
  if (!EDITABLE.has(f)) return;
  text = text.trim();
  const old = sheet[k] || {}, c = { ...old };
  if (f === 'name') { if (text) c.name = text; else delete c.name; }
  else if (f === 'value') {
    const kd = kindOf(c);
    if (kd === 'constraint' || kd === 'ineq') { toast('A constraint cell has no value: it shows whether the constraint holds'); return; }
    if (kd === 'objective') { toast('The objective cell shows the value of its expression'); return; }
    if (!text) { delete c.opt; if (c.formula) c.fixed = false; else { delete c.value; delete c.fixed; } }   // clearing a spec sends the formula home
    else if (NUM_RE.test(text)) { c.value = parseFloat(text); c.fixed = true; }
    else if (!c.formula && !finite(c.value)) c.name = text;    // plain text in an empty cell: a text cell, like any spreadsheet
    else { toast('This cell is a variable, so its value must be a number. Text goes in the name column.'); return; }
  } else {
    const src = text.replace(/^=/, '').trim(), ob = parseOpt(src);
    if (ob === false) { toast('Bounds look like: opt, opt 0.01..0.2, opt 0..  or  opt ..5'); return; }
    if (ob) {
      // "opt …" in the formula column of a value cell: make it a decision variable
      if (c.formula) { toast('This cell has a formula. Press F4 to cycle it to optimised, or use the inspector.'); return; }
      if (!finite(c.value)) { toast('Give the cell a starting value first'); return; }
      c.fixed = true; c.opt = ob;
    } else if (!src) { delete c.formula; if (c.opt && !old.formula) delete c.opt; if (finite(c.value)) c.fixed = true; else delete c.fixed; }
    else { if (c.formula !== src) { c.fixed = false; delete c.opt; } c.formula = src; }
  }
  if (JSON.stringify(c) === JSON.stringify(old)) return;
  pushUndo();
  if (!c.name && !c.formula && !finite(c.value)) delete sheet[k]; else sheet[k] = c;
  refresh();
}
// F4: fixed ⇄ free; with an objective on the sheet it cycles fixed → free → optimised → fixed
export function togglePin(k) {
  const n = model.nodes[k]; if (!isVarKind(n)) return;
  const c = sheet[k];
  if (!c.fixed && !finite(c.value)) return;
  pushUndo();
  if (c.opt) delete c.opt;
  else if (c.fixed) c.fixed = false;
  else { c.fixed = true; if (model.objective) c.opt = {}; }
  refresh();
}
export function setOpt(k, on, lo, hi) {
  const n = model.nodes[k]; if (!isVarKind(n) || !finite(sheet[k].value)) return;
  const c = sheet[k];
  if (lo != null && hi != null && lo > hi) { toast('The lower bound is above the upper bound'); return; }
  pushUndo();
  if (on) { c.fixed = true; c.opt = {}; if (finite(lo)) c.opt.lo = lo; if (finite(hi)) c.opt.hi = hi; }
  else delete c.opt;
  refresh();
}
export function setValue(k, v) {
  if (!isVarKind(model.nodes[k]) || !finite(v)) return;
  pushUndo(); sheet[k].value = v; refresh();
}
export function fieldText(k, f) {
  const c = sheet[k]; if (!c) return '';
  if (f === 'name') return c.name || '';
  if (f === 'value') return finite(c.value) ? String(c.value) : (!c.formula && labelField() === 'value' ? c.name || '' : '');
  if (f === 'formula') return c.formula || (c.opt ? optText(c.opt) : '') || (!finite(c.value) && labelField() === 'formula' ? c.name || '' : '');
  const d = document.createElement('div'); d.innerHTML = views(k)[f].html; return d.textContent;   // computed columns
}
// fill handle: copy `from` into each target, shifting relative references; one undo step
export function fillCells(from, targets) {
  const next = targets.map(t => [t, filledCell(sheet, from, t, model.names)]);
  if (next.every(([t, c]) => JSON.stringify(c || undefined) === JSON.stringify(sheet[t]))) return;
  pushUndo();
  for (const [t, c] of next) { if (c) sheet[t] = c; else delete sheet[t]; }
  refresh();
}
