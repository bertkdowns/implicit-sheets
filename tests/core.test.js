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
