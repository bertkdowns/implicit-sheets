// Display helpers: names, pretty-printed equations.

import { R } from '../core/lowering.js';
import { model } from '../core/state.js';
import { auxOwner, dollar, esc, isAux } from '../core/util.js';
import { BLOCK_COLORS } from './config.js';

export function disp(k) {
  if (isAux(k)) return `${disp(auxOwner(k))}${k.slice(k.indexOf('.'))}`;
  return model.handles[k] || k;
}
// how a formula refers to a cell: its name, else its address ($-form if a name hides the address)
export function refText(k) {
  if (isAux(k)) return disp(k);
  if (model.handles[k] && model.names.get(model.handles[k]) === k) return model.handles[k];
  return model.names.has(k) ? dollar(k) : k;
}
// pretty-print an AST; refFn renders each reference
export function astStr(n, refFn = refText, prec = 0) {
  switch (n.t) {
    case 'num': return String(+n.v.toPrecision(8));
    case 'ref': return refFn(n.r);
    case 'range': return `${refFn(n.a)}:${refFn(n.b)}`;
    case 'neg': return '-' + astStr(n.x, refFn, 4);
    case 'cmp': return `${astStr(n.l, refFn)} ${n.op} ${astStr(n.r, refFn)}`;
    case 'fn': return `${n.name}(${n.args.map(a => astStr(a, refFn)).join(', ')})`;
    case 'bin': {
      const P = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 3 }[n.op];
      const right = n.op === '-' || n.op === '/' ? P + 0.5 : n.op === '^' ? P : P;
      const s = `${astStr(n.l, refFn, n.op === '^' ? P + 0.5 : P)}${n.op === '*' || n.op === '/' || n.op === '^' ? n.op : ` ${n.op} `}${astStr(n.r, refFn, right)}`;
      return P < prec ? `(${s})` : s;
    }
  }
}
// the equation as a user would read it, using names, never the lowered form
export function eqParts(q) {
  const n = q.node;
  if (q.kind === 'formula') return [R(q.home), n.disp];
  if (q.kind === 'constraint') return [n.dispL, n.dispR];
  if (q.kind === 'comp') return [n.u, n.v];
  return [n.lhs, n.rhs];
}
export function eqText(q) {
  const [a, b] = eqParts(q), op = q.kind === 'comp' ? ' ⊥ ' : ' = ';
  return astStr(a) + op + astStr(b);
}
export function eqHTML(q, hot) {
  const refFn = k => {
    const free = model.vIdx.has(k);
    return `\u0001${k}\u0002`;
  };
  const [a, b] = eqParts(q), op = q.kind === 'comp' ? ' ⊥ ' : ' = ';
  const raw = astStr(a, refFn) + op + astStr(b, refFn);
  return esc(raw).replace(/\u0001([^\u0002]+)\u0002/g, (m, k) => {
    const free = model.vIdx.has(k);
    return `<span class="r${free ? ' free' : ''}${k === hot ? ' hot' : ''}" data-k="${isAux(k) ? auxOwner(k) : k}" title="${esc(k)}${free ? ' (unknown)' : ' (fixed)'}">${esc(refText(k))}</span>`;
  });
}
export function blockColor(b) { return BLOCK_COLORS[b % BLOCK_COLORS.length]; }
