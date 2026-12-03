// Saving to localStorage and undo.

import { lastMatch, setAuxVals, setLastMatch, setSheet, setView, sheet, undoStack, view } from '../core/state.js';
import { refresh } from './app.js';
import { $ } from './dom.js';

export const STORE = 'implicit-sheet-v3';
export function save() { try { localStorage.setItem(STORE, JSON.stringify({ sheet, lastMatch, mode: $('mode').value, view })); } catch (e) { } }
export function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (s && s.sheet) { setSheet(s.sheet); setLastMatch(s.lastMatch || {}); if (s.mode) $('mode').value = s.mode; if (s.view) setView({ ...view, ...s.view }); return true; }
  } catch (e) { }
  return false;
}
export function pushUndo() { undoStack.push(JSON.stringify({ sheet, lastMatch })); if (undoStack.length > 200) undoStack.shift(); }
export function undo() {
  if (!undoStack.length) return;
  const u = JSON.parse(undoStack.pop());
  setSheet(u.sheet); setLastMatch(u.lastMatch || {}); setAuxVals({}); refresh();
}
