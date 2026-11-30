// Mutable application state. Other modules read these as live bindings and
// change them only through the setters (ES module bindings are read-only to importers).

export let sheet = {};          // key -> {name, value, formula, fixed}
export let lastMatch = {};      // eqId -> varKey, so re-matching is stable across edits
export let auxVals = {};        // hidden lowering variables (re-initialised every solve)
export let model = null;        // result of buildModel()
export let sel = { k: 'A4', f: 'value' };
export let view = { name: true, value: true, formula: true, resid: false, diag: false, structure: false };
export let lastNL = '';
export const undoStack = [];

export const setSheet = v => { sheet = v; };
export const setLastMatch = v => { lastMatch = v; };
export const setAuxVals = v => { auxVals = v; };
export const setModel = v => { model = v; };
export const setSel = v => { sel = v; };
export const setView = v => { view = v; };
export const setLastNL = v => { lastNL = v; };
