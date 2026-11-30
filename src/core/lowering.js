// Every MIN/MAX/ABS/IF becomes hidden nonnegative variables, an equality, and pairs u ⊥ v
// (u ≥ 0, v ≥ 0, u·v = 0). Each construct adds as many equations as variables, so the
// system stays square and the matching/block machinery applies unchanged.

import { evalAst, expandRange } from './formula.js';

export const R = r => ({ t: 'ref', r });
export const N = v => ({ t: 'num', v });
export const B = (op, l, r) => ({ t: 'bin', op, l, r });
export function lowerCell(k, asts) {
  const ctx = { k, aux: [], eqs: [], n: 0 };
  const newAux = (tag, lo, hi, init, role) => { const key = `${k}.${tag}${++ctx.n}`; ctx.aux.push({ key, lo, hi, init, role }); return key; };
  function minmax(name, a, b) {
    const ea = g => evalAst(a, g), eb = g => evalAst(b, g), mx = name === 'MAX';
    const s1 = newAux('s', 0, Infinity, g => Math.max(mx ? eb(g) - ea(g) : ea(g) - eb(g), 0), `${name} slack`);
    const s2 = newAux('s', 0, Infinity, g => Math.max(mx ? ea(g) - eb(g) : eb(g) - ea(g), 0), `${name} slack`);
    const sg = mx ? '+' : '-';
    ctx.eqs.push({ kind: 'equality', lhs: B(sg, a, R(s1)), rhs: B(sg, b, R(s2)), what: name });
    ctx.eqs.push({ kind: 'comp', u: R(s1), v: R(s2), what: name });
    return B(sg, a, R(s1));       // MAX = a + s1 ; MIN = a − s1
  }
  function low(n) {
    switch (n.t) {
      case 'num': case 'ref': return n;
      case 'range': throw new Error('A range can only be a function argument');
      case 'cmp': throw new Error('Comparisons are only allowed as the condition of IF');
      case 'neg': return { t: 'neg', x: low(n.x) };
      case 'bin': return B(n.op, low(n.l), low(n.r));
      case 'fn': {
        if (n.name === 'IF') {
          if (n.args.length !== 3 || n.args[0].t !== 'cmp') throw new Error('IF needs (a > b, then, else)');
          const c = n.args[0], l = low(c.l), r = low(c.r);
          const g = c.op[0] === '>' ? B('-', l, r) : B('-', r, l);   // condition holds when g > 0
          const a = low(n.args[1]), b = low(n.args[2]), eg = gt => evalAst(g, gt);
          const gp = newAux('gp', 0, Infinity, gt => Math.max(eg(gt), 0), 'IF condition, positive part');
          const gn = newAux('gn', 0, Infinity, gt => Math.max(-eg(gt), 0), 'IF condition, negative part');
          const lam = newAux('lam', 0, 1, gt => eg(gt) > 0 ? 1 : 0, 'IF switch (1 = then)');
          ctx.eqs.push({ kind: 'equality', lhs: g, rhs: B('-', R(gp), R(gn)), what: 'IF' });
          ctx.eqs.push({ kind: 'comp', u: R(gp), v: B('-', N(1), R(lam)), what: 'IF' });
          ctx.eqs.push({ kind: 'comp', u: R(gn), v: R(lam), what: 'IF' });
          return B('+', b, B('*', R(lam), B('-', a, b)));
        }
        if (n.name === 'MIN' || n.name === 'MAX' || n.name === 'ABS') {
          const flat = [];
          for (const a of n.args) { if (a.t === 'range') expandRange(a.a, a.b).forEach(k2 => flat.push(R(k2))); else flat.push(low(a)); }
          if (!flat.length) throw new Error(`${n.name} needs arguments`);
          if (n.name !== 'ABS') return flat.reduce((a, b) => minmax(n.name, a, b));
          const x = flat[0], ex = g => evalAst(x, g);
          const pp = newAux('p', 0, Infinity, g => Math.max(ex(g), 0), 'ABS positive part');
          const pn = newAux('m', 0, Infinity, g => Math.max(-ex(g), 0), 'ABS negative part');
          ctx.eqs.push({ kind: 'equality', lhs: x, rhs: B('-', R(pp), R(pn)), what: 'ABS' });
          ctx.eqs.push({ kind: 'comp', u: R(pp), v: R(pn), what: 'ABS' });
          return B('+', R(pp), R(pn));
        }
        return { ...n, args: n.args.map(a => a.t === 'range' ? a : low(a)) };
      }
    }
  }
  const out = asts.map(low);
  return { out, aux: ctx.aux, eqs: ctx.eqs };
}
