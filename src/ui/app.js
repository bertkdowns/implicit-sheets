// Top-level render / refresh / selection.

import { model, sel, setModel, setSel, view } from '../core/state.js';
import { buildModel } from '../core/structure.js';
import { runSolve } from '../solve/driver.js';
import { computeResiduals } from '../solve/numerics.js';
import { EDITABLE, FIELD_LABEL, shown } from './config.js';
import { $, fx } from './dom.js';
import { fieldText } from './edits.js';
import { renderGrid, renderViewToggles } from './grid.js';
import { renderInspector } from './inspector.js';
import { save } from './persist.js';
import { renderPounceStatus, renderSide } from './side.js';

export function render() {
  if (!view[sel.f]) setSel({ k: sel.k, f: shown()[0] });
  $('refBox').textContent = sel.k;
  $('fieldLbl').textContent = FIELD_LABEL[sel.f];
  fx.readOnly = !EDITABLE.has(sel.f);
  fx.placeholder = { name: 'handle and description, e.g. D diameter, m', value: 'a number (fixes this cell), or text', formula: 'e.g. mdot/(rho*Ax), or a == b', resid: '(computed)', diag: '(computed)' }[sel.f];
  if (document.activeElement !== fx) fx.value = fieldText(sel.k, sel.f);
  renderViewToggles(); renderPounceStatus(); renderGrid(); renderInspector(); renderSide();
}
export function refresh() {
  setModel(buildModel());
  if ($('auto').checked) runSolve($('mode').value); else { model.solved = false; computeResiduals(model); }
  save(); render();
}
export function select(k, f = sel.f) {
  setSel({ k, f }); render();
  const td = $(`${f[0]}-${k}`); td && td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
