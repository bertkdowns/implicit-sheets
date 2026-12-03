// Right-click menus on row numbers, column letters and cells: insert and delete rows and
// columns. Also the "+ 10 rows" and "+" (column) buttons at the grid's edges.

import { sel } from '../core/state.js';
import { colName, splitKey } from '../core/util.js';
import { select } from './app.js';
import { grid } from './dom.js';
import { growGrid, shiftCells } from './edits.js';

let menu = null;
function close() { if (menu) { menu.remove(); menu = null; } }
function open(x, y, items) {
  close();
  menu = document.createElement('div');
  menu.className = 'ctx'; menu.setAttribute('role', 'menu');
  menu.innerHTML = items.map((it, i) => it ? `<button role="menuitem" data-i="${i}"${it.danger ? ' class="danger"' : ''}>${it.label}</button>` : '<hr>').join('');
  document.body.appendChild(menu);
  const w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = Math.min(x, innerWidth - w - 4) + 'px';
  menu.style.top = Math.min(y, innerHeight - h - 4) + 'px';
  menu.onmousedown = ev => ev.stopPropagation();
  menu.onclick = ev => { const b = ev.target.closest('button[data-i]'); if (!b) return; const it = items[+b.dataset.i]; close(); it.run(); };
  menu.querySelector('button').focus();
}
const rowItems = r => [
  { label: `Insert row above ${r + 1}`, run: () => shiftCells('row', r, 1) },
  { label: `Insert row below ${r + 1}`, run: () => shiftCells('row', r + 1, 1) },
  { label: `Delete row ${r + 1}`, danger: true, run: () => shiftCells('row', r, -1) },
];
const colItems = c => [
  { label: `Insert column left of ${colName(c)}`, run: () => shiftCells('col', c, 1) },
  { label: `Insert column right of ${colName(c)}`, run: () => shiftCells('col', c + 1, 1) },
  { label: `Delete column ${colName(c)}`, danger: true, run: () => shiftCells('col', c, -1) },
];

export function wireMenu() {
  grid.addEventListener('contextmenu', ev => {
    const rh = ev.target.closest('th[data-row]'), ch = ev.target.closest('th[data-col]'), td = ev.target.closest('td[data-k]');
    let items;
    if (rh) items = rowItems(+rh.dataset.row);
    else if (ch) items = colItems(+ch.dataset.col);
    else if (td) {
      const [c, r] = splitKey(td.dataset.k);
      if (td.dataset.k !== sel.k) select(td.dataset.k, td.dataset.f);
      items = [...rowItems(r), null, ...colItems(c)];
    } else return;
    ev.preventDefault();
    open(ev.clientX, ev.clientY, items);
  });
  grid.addEventListener('click', ev => {
    const b = ev.target.closest('button[data-add]'); if (!b) return;
    if (b.dataset.add === 'rows') growGrid('row', 10); else growGrid('col', 1);
  });
  document.addEventListener('mousedown', close);
  document.addEventListener('keydown', ev => { if (menu && ev.key === 'Escape') { ev.stopPropagation(); close(); } }, true);
  addEventListener('blur', close);
  addEventListener('resize', close);
}
