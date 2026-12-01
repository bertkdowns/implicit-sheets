// New sheet, export to a .json file, and import from one.

import { lastMatch, setAuxVals, setLastMatch, setSheet, setView, sheet, view } from '../core/state.js';
import { fileName, fromFile, toFile } from '../core/file.js';
import { refresh, select } from './app.js';
import { $, toast } from './dom.js';
import { pushUndo } from './persist.js';

export function newSheet() {
  pushUndo();
  setSheet({}); setLastMatch({}); setAuxVals({});
  refresh(); select('A1', 'name');
  toast('New empty sheet. Undo brings the old one back.');
}

export function exportSheet() {
  const blob = new Blob([toFile({ sheet, lastMatch, mode: $('mode').value, view })], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = fileName(sheet);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function importSheet(file) {
  let d;
  try { d = fromFile(await file.text()); } catch (e) { toast(e.message); return; }
  pushUndo();
  setSheet(d.sheet); setLastMatch(d.lastMatch); setAuxVals({});
  if (d.mode && [...$('mode').options].some(o => o.value === d.mode)) $('mode').value = d.mode;
  if (d.view) setView({ ...view, ...d.view });
  refresh();
  toast(`Opened ${file.name}`);
}

export function wireFiles() {
  const input = $('importFile');
  $('newBtn').onclick = newSheet;
  $('exportBtn').onclick = exportSheet;
  $('importBtn').onclick = () => input.click();
  input.onchange = () => { const f = input.files[0]; input.value = ''; if (f) importSheet(f); };
}
