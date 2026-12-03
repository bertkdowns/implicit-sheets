// Tests for the browser-free core: parsing, structure, lowering, Newton, .nl export.
// Run with: npm test   (or: node --test tests/)
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseFormula, resolve, evalAst } from '../src/core/formula.js';
import { buildModel, overCandidates } from '../src/core/structure.js';
import { sheet, setSheet, setModel, model } from '../src/core/state.js';
import { loadDemo } from '../src/demo.js';
import { runSolve } from '../src/solve/driver.js';
import { writeNL } from '../src/solve/nl.js';
import { filledCell, fillDownEnd, fillTargets, shiftFormula } from '../src/core/fill.js';
import { shiftSheet } from '../src/core/layout.js';

const solve = () => { setModel(buildModel()); runSolve('newton'); return model; };
const fix = (k, v) => { sheet[k].value = v; sheet[k].fixed = true; };
const free = k => { sheet[k].fixed = false; };
const close = (a, b, rel = 1e-8) => assert.ok(Math.abs(a - b) <= rel * Math.max(1, Math.abs(b)), `${a} ≉ ${b}`);

test('bare names resolve before addresses; $ forces the address', () => {
  const names = new Map([['T1', 'D4'], ['rho', 'A5']]);
  const get = k => ({ D4: 7, T1: 100, A5: 1000 })[k];
  assert.equal(evalAst(resolve(parseFormula('T1*2'), names), get), 14);
  assert.equal(evalAst(resolve(parseFormula('$T$1*2'), names), get), 200);
  assert.equal(evalAst(resolve(parseFormula('rho/10'), names), get), 100);
  assert.throws(() => resolve(parseFormula('rh0*2'), names), /Unknown name rh0/);
  assert.throws(() => parseFormula('@rho'), /Unexpected '@'/);
});

test('demo is structurally square and solves', () => {
  loadDemo();
  const M = solve();
  assert.equal(M.unmatchedEqs.length, 0);
  assert.equal(M.unmatchedVars.length, 0);
  assert.ok(M.blockStatus.every(s => s.ok));
  close(sheet.B7.value, 20 + 250000 / (2 * 4180));
  close(sheet.C6.value, 3);                       // MIN(5, 3) via Fischer–Burmeister
});

test('fixing an output over-specifies; freeing an input moves the equation', () => {
  loadDemo();
  fix('A14', 50000);                              // pressure drop
  let M = solve();
  assert.deepEqual(M.unmatchedEqs.map(e => M.eqs[e].id), ['A14']);
  assert.ok(overCandidates(M).includes('A9'));    // diameter is a valid one to free
  free('A9');
  M = solve();
  assert.equal(M.unmatchedEqs.length, 0);
  const e = M.matchV[M.vIdx.get('A9')];
  assert.equal(M.eqs[e].id, 'A14');               // dP's equation now determines D
  const loop = M.blocks.find(b => b.eqs.length > 1);
  assert.equal(loop.eqs.length, 5);               // D, Ax, v, Re, f solved together
  close(sheet.A9.value, 0.04335643870256237, 1e-6);
});

test('complementarity: solving backwards through MIN', () => {
  loadDemo();
  fix('C7', 1);                                   // overflow
  free('C4');                                     // inflow
  const M = solve();
  assert.ok(M.blockStatus.every(s => s.ok));
  close(sheet.C4.value, 4);
});

test('ABS and IF are lowered and solved', () => {
  loadDemo();
  setSheet({ ...sheet,
    D4: { name: 'x', value: -2, fixed: true },
    D5: { name: 'ax', formula: 'ABS(x)' },
    D6: { name: 'y', formula: 'IF(x > 0, 10, 20)' } });
  solve();
  close(sheet.D5.value, 2);
  close(sheet.D6.value, 20);
});

test('.nl export has a consistent header', () => {
  loadDemo();
  const M = solve();
  const b = M.blocks.find(x => x.hasComp);
  const nl = writeNL(M, b.eqs, b.vars.map(v => M.freeVars[v]));
  const [, l2] = nl.split('\n');
  const [n, m] = l2.trim().split(/\s+/).map(Number);
  assert.equal(n, b.vars.length);
  assert.equal(m, b.eqs.filter(e => M.eqs[e].kind !== 'comp').length);
  assert.match(nl, /^O0 0$/m);
  assert.equal((nl.match(/^C\d+$/gm) || []).length, m);
});

test('sheet files round-trip and reject bad input', async () => {
  const { toFile, fromFile, fileName } = await import('../src/core/file.js');
  loadDemo();
  const text = toFile({ sheet, lastMatch: { A10: 'A10' }, mode: 'newton', view: { resid: true } });
  const d = fromFile(text);
  assert.deepEqual(d.sheet, JSON.parse(JSON.stringify(sheet)));
  assert.deepEqual(d.lastMatch, { A10: 'A10' });
  assert.equal(d.mode, 'newton');
  assert.equal(fileName(sheet, new Date(2026, 11, 2)), 'pipe-heater-overflow-tank-2026-12-02.json');
  assert.equal(fileName({}, new Date(2026, 11, 2)), 'implicit-sheet-2026-12-02.json');
  assert.throws(() => fromFile('nope'), /invalid JSON/);
  assert.throws(() => fromFile('{"sheet":{}}'), /Not an Implicit Sheet/);
  assert.throws(() => fromFile('{"format":"implicit-sheet","version":99,"sheet":{}}'), /version 99/);
  assert.throws(() => fromFile('{"format":"implicit-sheet","version":1,"sheet":{"a1":{}}}'), /Bad cell a1/);
  assert.deepEqual(fromFile('{"format":"implicit-sheet","version":1,"sheet":{"A1":{"value":null,"x":1}}}').sheet, { A1: {} });
});

// ---------------------------------------------------------------- optimisation
const { parseOpt, optText } = await import('../src/core/util.js');
const { kindOf } = await import('../src/core/structure.js');
const { toFile, fromFile } = await import('../src/core/file.js');
const optimiseSheet = (cells, mode = 'newton') => { setSheet(cells); setModel(buildModel()); runSolve(mode); return model; };

test('objective, inequality and opt syntax', () => {
  assert.equal(kindOf({ formula: 'MINIMIZE(a*b)' }), 'objective');
  assert.equal(kindOf({ formula: 'maximise(a)' }), 'objective');
  assert.equal(kindOf({ formula: 'v <= 1.5' }), 'ineq');
  assert.equal(kindOf({ formula: 'a >= b' }), 'ineq');
  assert.equal(kindOf({ formula: '1 + MINIMIZE(a)' }), 'error');
  assert.deepEqual(parseOpt('opt'), {});
  assert.deepEqual(parseOpt('opt 0.01..0.2'), { lo: 0.01, hi: 0.2 });
  assert.deepEqual(parseOpt('opt ..5'), { hi: 5 });
  assert.deepEqual(parseOpt('optimise [0, 1e3]'), { lo: 0, hi: 1000 });
  assert.equal(parseOpt('opt 2..1'), false);
  assert.equal(parseOpt('D*2'), null);
  assert.equal(optText({ lo: 0.0123456789 }), 'opt 0.0123456789..');
  const M = optimiseSheet({ A1: { name: 'x', value: 1, fixed: true }, A2: { formula: 'MINIMIZE(x)' }, A3: { formula: 'MAXIMIZE(x)' } });
  assert.match(M.nodes.A3.err, /only one objective/);
});

test('reduced space: bounds and their prices', () => {
  const cells = () => ({
    A1: { name: 'x', value: 0, fixed: true, opt: {} },
    A2: { name: 'y', formula: '(x-3)^2 + 1' },
    A3: { formula: 'MINIMIZE(y)' } });
  let M = optimiseSheet(cells());
  assert.ok(M.opt.ok, M.opt.msg);
  close(sheet.A1.value, 3, 1e-6);
  const c = cells(); c.A1.opt = { hi: 2 };
  M = optimiseSheet(c);
  assert.equal(sheet.A1.value, 2);
  assert.equal(M.sens.atBound.A1, 'hi');
  close(M.sens.bound.A1, -2, 1e-5);                // d/dx (x-3)^2 at x = 2
  // structurally, decision variables are fixed: the sheet stays square
  assert.equal(M.unmatchedVars.length, 0);
});

test('reduced space: active inequality and its multiplier', () => {
  const M = optimiseSheet({
    A1: { name: 'x', value: 0.5, fixed: true, opt: { lo: 0 } },
    A2: { name: 'y', value: 0.5, fixed: true, opt: { lo: 0 } },
    A3: { name: 'area', formula: 'x*y' },
    A4: { formula: 'MAXIMIZE(area)' },
    A5: { name: 'perim', formula: 'x + y <= 2' } });
  assert.ok(M.opt.ok, M.opt.msg);
  close(sheet.A1.value, 1, 1e-6); close(sheet.A2.value, 1, 1e-6);
  assert.ok(M.sens.active.A5);
  close(M.sens.mu.A5, 1, 1e-4);                    // area = (1 + ε/2)², d/dε = 1
});

test('unbounded objective is reported and the sheet is left where it was', () => {
  const M = optimiseSheet({
    A1: { name: 'x', value: 0.5, fixed: true, opt: {} },
    A2: { formula: 'MAXIMIZE(x*x)' } });
  assert.equal(M.opt.ok, false);
  assert.equal(sheet.A1.value, 0.5);
  assert.equal(M.sens, null);
});

test('demo pipe sizing: optimum, active velocity limit, shadow prices', () => {
  loadDemo();
  sheet.A9.opt = { lo: 0.01, hi: 0.2 };            // D
  let M = optimiseSheet(sheet);
  assert.ok(M.opt.ok, M.opt.msg);
  close(sheet.A9.value, 0.0448688, 1e-4);
  assert.ok(!M.sens.active.D12);
  // envelope theorem: d(cost*)/d(price) = energy used = W/1000 * hours
  close(M.sens.shadow.D4, sheet.D7.value / 1000 * sheet.D5.value, 1e-4);
  sheet.D4.value = 0.2;                            // cheaper power: smaller pipe, faster flow, vmax binds
  M = optimiseSheet(sheet);
  assert.ok(M.opt.ok, M.opt.msg);
  close(sheet.A11.value, 1.5, 1e-5);
  assert.ok(M.sens.active.D12);
  assert.ok(M.sens.mu.D12 < 0);                    // more allowed velocity, lower cost
  // infeasible: a pipe this small cannot keep v ≤ 1.5
  sheet.A9.opt = { lo: 0.01, hi: 0.04 };
  M = optimiseSheet(sheet);
  assert.equal(M.opt.ok, false);
  assert.match(M.opt.msg, /infeasible.*vmax/);
});

test('.nl export with an objective, inequalities and bounds', () => {
  loadDemo();
  sheet.A9.opt = { lo: 0.01, hi: 0.2 };
  const M = optimiseSheet(sheet);
  const eqIdx = M.blocks.flatMap(b => b.eqs), keys = [...M.blocks.flatMap(b => b.vars.map(v => M.freeVars[v])), ...M.decision];
  const on = M.nodes[M.objective];
  const nl = writeNL(M, eqIdx, keys, { objective: { ast: on.ast, sense: 'max' }, ineqs: [{ lhs: M.nodes.D12.lhs, rhs: M.nodes.D12.rhs, op: '<=' }], bounds: { A9: { lo: 0.01, hi: 0.2 } } });
  assert.match(nl, /^O0 1$/m);
  const r = nl.split('\n'), ri = r.indexOf('r'), m = Number(r[1].trim().split(/\s+/)[1]);
  assert.equal(r[ri + m], '1 0');                  // the inequality row comes last: body ≤ 0
  assert.ok(r.slice(r.indexOf('b') + 1).includes('0 0.01 0.2'));
});

test('sheet files keep decision variables; version 1 files still load', () => {
  const cells = { A1: { name: 'D', value: 0.05, fixed: true, opt: { lo: 0.01, hi: 0.2, junk: 'x' } } };
  assert.deepEqual(fromFile(toFile({ sheet: cells })).sheet.A1, { name: 'D', value: 0.05, fixed: true, opt: { lo: 0.01, hi: 0.2 } });
  assert.deepEqual(fromFile('{"format":"implicit-sheet","version":1,"sheet":{"A1":{"value":2,"fixed":true}}}').sheet.A1, { value: 2, fixed: true });
});

test('cold start: unknowns are first guessed from their own formulas, in solve order', async () => {
  const { initialGuess } = await import('../src/solve/driver.js');
  loadDemo();
  setModel(buildModel());
  initialGuess(model);
  close(sheet.A10.value, Math.PI * 0.05 ** 2 / 4);            // Ax from D, not 1
  close(sheet.A11.value, 2 / (1000 * sheet.A10.value));       // v from Ax
  close(sheet.A13.value, 0.02);                               // f refers to itself: keeps its value
  sheet.A10.value = 5; initialGuess(model);
  assert.equal(sheet.A10.value, 5);                           // existing values are left alone
});

test('SUM over a range: blanks and text skipped, names and lowercase ends, solves backwards', () => {
  setSheet({
    A1: { name: 'first', value: 1, fixed: true }, A2: { name: 'a note' }, A4: { value: 3, fixed: true },
    A5: { name: 'last', value: 4, fixed: true },
    B1: { formula: 'SUM(A1:A5)' }, B2: { formula: 'sum(a1:a5)' }, B3: { formula: 'SUM(first:last)' },
    B4: { formula: 'AVERAGE($A$1:$A$5) + MAX(A1:A5)' }, C1: { formula: 'SUM(A1:B1)' },
  });
  let M = solve();
  assert.ok(M.blockStatus.every(s => s.ok));
  assert.deepEqual(['B1', 'B2', 'B3', 'B4', 'C1'].map(k => sheet[k].value), [8, 8, 8, 8 / 3 + 4, 9]);
  assert.match(M.nodes.B1.disp && JSON.stringify(M.nodes.B1.disp), /"range"/);   // shown as written
  // fix the total, free one term: the sum is solved backwards
  fix('B1', 20); free('A4');
  M = solve();
  assert.ok(M.blockStatus.every(s => s.ok));
  close(sheet.A4.value, 15);
  // the .nl export sees the expanded terms
  const e = M.eqs.findIndex(q => q.owner === 'B1' && q.kind === 'formula');
  const nl = writeNL(M, [e], ['A4']);
  assert.match(nl, /^C0\no1\nn20\no0\no0\nn1\nv0\nn4$/m);   // 20 − (1 + A4 + 4): blank A3 and text A2 left out
  assert.throws(() => parseFormula('SUM(A1:)'), /Ranges need two cells/);
  setSheet({ A1: { value: 1, fixed: true }, B1: { formula: 'A1:A2' } });
  assert.match(buildModel().nodes.B1.msg, /only be a function argument/);
});

test('fill: relative references shift, $ pins, names stay, off the sheet is #REF!', () => {
  const names = new Map([['rho', 'A5'], ['T1', 'B9']]);
  assert.equal(shiftFormula('A4*2 + rho', 0, 1, names), 'A5*2 + rho');
  assert.equal(shiftFormula('$A$4+A$4+$A4', 1, 2), '$A$4+B$4+$A6');
  assert.equal(shiftFormula('SUM(A1:A3) + sum(b1:b2)', 0, 1), 'SUM(A2:A4) + sum(B2:B3)');
  assert.equal(shiftFormula('T1 + $T$1 + LOG10(B2)', 0, 1, names), 'T1 + $T$1 + LOG10(B3)');
  assert.equal(shiftFormula('A1 <= 3', 0, -1), '#REF! <= 3');
  assert.deepEqual(fillTargets('B2', 'B5'), ['B3', 'B4', 'B5']);
  assert.deepEqual(fillTargets('B5', 'C2'), ['B2', 'B3', 'B4']);     // the axis that moved further
  assert.deepEqual(fillTargets('B2', 'D3'), ['C2', 'D2']);
  // a column of x values with y = x^2 filled down beside it, then solved
  setSheet({ A1: { value: 1, fixed: true }, A2: { value: 2, fixed: true }, A3: { value: 3, fixed: true },
             B1: { name: 'y first', formula: 'A1^2' } });
  assert.equal(fillDownEnd(sheet, 'B1', 30), 'B3');
  for (const t of fillTargets('B1', 'B3')) sheet[t] = filledCell(sheet, 'B1', t, new Map([['y', 'B1']]));
  assert.equal(sheet.B3.formula, 'A3^2');
  assert.equal(sheet.B3.name, undefined);                            // names aren't copied
  solve();
  assert.deepEqual(['B1', 'B2', 'B3'].map(k => sheet[k].value), [1, 4, 9]);
  sheet.C1 = { value: 2, fixed: true, opt: { lo: 0 } };
  assert.deepEqual(filledCell(sheet, 'C1', 'C2'), { value: 2, fixed: true, opt: { lo: 0 } });
  assert.equal(filledCell(sheet, 'D1', 'D2'), null);                 // filling from blank clears
});

test('insert / delete rows and columns: cells move, references follow, ranges grow and shrink', () => {
  const names = new Map([['rho', 'B2']]);
  const s0 = { A1: { value: 1, fixed: true }, A2: { value: 2, fixed: true }, A3: { value: 3, fixed: true },
    A4: { formula: 'SUM(A1:A3)' }, B1: { formula: 'A3*2 + $A$2 + rho' }, B2: { name: 'rho', value: 1000, fixed: true }, C1: { formula: 'B2 + A2' } };
  const f = r => Object.fromEntries(Object.entries(r.sheet).map(([k, c]) => [k, c.formula || c.value]));
  // insert a row above row 2: everything from row 2 down moves, $-pinned references too, the sum grows
  let r = shiftSheet(s0, { A4: 'A4', 'C1~1': 'C1.s1', B1: 'A3' }, 'row', 1, 1, names);
  assert.deepEqual(f(r), { A1: 1, A3: 2, A4: 3, A5: 'SUM(A1:A4)', B1: 'A4*2 + $A$3 + rho', B3: 1000, C1: 'B3 + A3' });
  assert.deepEqual(r.lastMatch, { A5: 'A5', 'C1~1': 'C1.s1', B1: 'A4' });
  // delete row 2: references to it are #REF!, the sum shrinks
  r = shiftSheet(s0, {}, 'row', 1, -1, names);
  assert.deepEqual(f(r), { A1: 1, A2: 3, A3: 'SUM(A1:A2)', B1: 'A2*2 + #REF! + rho', C1: '#REF! + #REF!' });
  assert.equal(f(shiftSheet(s0, {}, 'row', 0, -3, names)).A1, 'SUM(#REF!)');   // the whole range gone
  // insert a column left of B; delete column A
  assert.deepEqual(f(shiftSheet(s0, {}, 'col', 1, 1, names)), { A1: 1, A2: 2, A3: 3, A4: 'SUM(A1:A3)', C1: 'A3*2 + $A$2 + rho', C2: 1000, D1: 'C2 + A2' });
  assert.equal(f(shiftSheet(s0, {}, 'col', 0, -1, names)).A1, '#REF!*2 + #REF! + rho');
  // after an insert the sheet still solves the same way
  setSheet(shiftSheet(s0, {}, 'row', 1, 1, names).sheet); solve();
  assert.equal(sheet.A5.value, 6);
  assert.equal(sheet.B1.value, 3 * 2 + 2 + 1000);
});
