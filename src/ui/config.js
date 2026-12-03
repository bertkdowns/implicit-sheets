// Grid layout and column configuration.
// Each logical cell (A4, B7, ...) spans several columns: name | value | formula | residual | diagnostics.
// Which of them are shown is a view setting; turning them all off but value gives a plain spreadsheet.

import { view } from '../core/state.js';

// The grid's size: at least the saved minimum (view.rows / view.cols, raised by "+ rows",
// "+ column" and inserts), and always one empty row and column past the last used cell.
export const MIN_ROWS = 30, MIN_COLS = 4;
export let ROWS = MIN_ROWS;
export let GROUPS = MIN_COLS;
export const setGridSize = (r, g) => { ROWS = r; GROUPS = g; };
export const ALL_FIELDS = ['name', 'value', 'formula', 'resid', 'diag'];
export const EDITABLE = new Set(['name', 'value', 'formula']);
export const FW = { name: 140, value: 110, formula: 250, resid: 92, diag: 190 };
export const FIELD_LABEL = { name: 'name', value: 'value', formula: 'formula', resid: 'residual', diag: 'block / diagnostics' };
export const BLOCK_COLORS = ['#7a3fc2', '#0f8a7e', '#c2601f', '#2f6fd6', '#b3307a', '#5d7a12'];
export const shown = () => ALL_FIELDS.filter(f => view[f]);
// text cells show in the first editable column that is visible
export const labelField = () => ['name', 'value', 'formula'].find(f => view[f]) || null;
