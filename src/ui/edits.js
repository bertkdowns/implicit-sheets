// Editing cells.

import { model, sheet } from '../core/state.js';
import { isVarKind, kindOf } from '../core/structure.js';
import { NUM_RE, finite } from '../core/util.js';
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
    if (kindOf(c) === 'constraint') { toast('A constraint cell has no value: it shows whether the equation holds'); return; }
    if (!text) { if (c.formula) c.fixed = false; else { delete c.value; delete c.fixed; } }   // clearing a spec sends the formula home
    else if (NUM_RE.test(text)) { c.value = parseFloat(text); c.fixed = true; }
    else if (!c.formula && !finite(c.value)) c.name = text;    // plain text in an empty cell: a text cell, like any spreadsheet
    else { toast('This cell is a variable, so its value must be a number. Text goes in the name column.'); return; }
  } else {
    const src = text.replace(/^=/, '').trim();
    if (!src) { delete c.formula; if (finite(c.value)) c.fixed = true; else delete c.fixed; }
    else { if (c.formula !== src) c.fixed = false; c.formula = src; }
  }
  if (JSON.stringify(c) === JSON.stringify(old)) return;
  pushUndo();
  if (!c.name && !c.formula && !finite(c.value)) delete sheet[k]; else sheet[k] = c;
  refresh();
}
export function togglePin(k) {
  const n = model.nodes[k]; if (!isVarKind(n)) return;
  const c = sheet[k];
  if (!c.fixed && !finite(c.value)) return;
  pushUndo(); c.fixed = !c.fixed; refresh();
}
export function setValue(k, v) {
  if (!isVarKind(model.nodes[k]) || !finite(v)) return;
  pushUndo(); sheet[k].value = v; refresh();
}
export function fieldText(k, f) {
  const c = sheet[k]; if (!c) return '';
  if (f === 'name') return c.name || '';
  if (f === 'value') return finite(c.value) ? String(c.value) : (!c.formula && labelField() === 'value' ? c.name || '' : '');
  if (f === 'formula') return c.formula || (!finite(c.value) && labelField() === 'formula' ? c.name || '' : '');
  const d = document.createElement('div'); d.innerHTML = views(k)[f].html; return d.textContent;   // computed columns
}
