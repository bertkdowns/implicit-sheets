// POUNCE (pure-Rust Ipopt port) as WebAssembly: a tiny WASI host, the loader, and a
// block solve through an AMPL .nl file.

import { setLastNL } from '../core/state.js';
import { isAux } from '../core/util.js';
import { writeNL } from './nl.js';
import { getVal, makeGetter, scaledResidual, setVal, solveNewton } from './numerics.js';

export const POUNCE_URLS = ['pounce.wasm', 'https://kitchingroup.cheme.cmu.edu/pounce/demo/pounce.wasm'];
export const POUNCE_OPTS = 'print_level 0\nmax_iter 3000\ntol 1e-10\nmax_wall_time 10\nbound_relax_factor 0\n';
// the UI registers these to hear when POUNCE's status changes or it becomes ready
export const pounceHooks = { onStatus() {}, onReady() {} };
export const pounce = { state: 'idle', exports: null, src: '', msg: '', lastResult: null };
export function makeWasi() {
  let mem = null; const dec = new TextDecoder();
  const dv = () => new DataView(mem.buffer);
  const known = {
    fd_write(fd, iovs, n, nw) {
      const v = dv(); let w = 0, text = '';
      for (let i = 0; i < n; i++) { const p = v.getUint32(iovs + i * 8, true), l = v.getUint32(iovs + i * 8 + 4, true); if (l) text += dec.decode(new Uint8Array(mem.buffer, p, l)); w += l; }
      v.setUint32(nw, w, true); if (text) console.debug('[pounce]', text); return 0;
    },
    clock_time_get(id, _p, out) { const ms = id === 0 ? performance.timeOrigin + performance.now() : performance.now(); dv().setBigUint64(out, BigInt(Math.round(ms * 1e6)), true); return 0; },
    clock_res_get(_id, out) { dv().setBigUint64(out, 1000n, true); return 0; },
    random_get(b, l) { const a = new Uint8Array(mem.buffer, b, l); for (let o = 0; o < l; o += 65536) crypto.getRandomValues(a.subarray(o, Math.min(l, o + 65536))); return 0; },
    environ_sizes_get(c, s) { dv().setUint32(c, 0, true); dv().setUint32(s, 0, true); return 0; },
    args_sizes_get(c, s) { dv().setUint32(c, 0, true); dv().setUint32(s, 0, true); return 0; },
    environ_get: () => 0, args_get: () => 0, sched_yield: () => 0,
    proc_exit(code) { throw new Error(`pounce exited (${code})`); },
  };
  // everything else (filesystem calls) is unreachable on this path: answer ENOSYS
  const wasi = new Proxy(known, { get: (t, p) => p in t ? t[p] : () => 52 });
  const host = new Proxy({}, { get: () => () => 0 });   // pounce.iterate callback: never stop
  return { imports: { wasi_snapshot_preview1: wasi, pounce: host }, bind(inst) { mem = inst.exports.memory; if (inst.exports._initialize) inst.exports._initialize(); } };
}
export async function loadPounce() {
  if (pounce.state === 'loading' || pounce.state === 'ready') return;
  pounce.state = 'loading'; pounceHooks.onStatus();
  let lastErr = 'not found';
  for (const url of POUNCE_URLS) {
    try {
      const res = await fetch(new URL(url, location.href));
      if (!res.ok) { lastErr = `${url}: HTTP ${res.status}`; continue; }
      const bytes = await res.arrayBuffer(), wasi = makeWasi();
      const { instance } = await WebAssembly.instantiate(bytes, wasi.imports);
      wasi.bind(instance);
      pounce.exports = instance.exports; pounce.state = 'ready'; pounce.src = url;
      pounceHooks.onReady();
      return;
    } catch (e) { lastErr = `${url}: ${e.message}`; }
  }
  pounce.state = 'failed'; pounce.msg = lastErr; pounceHooks.onStatus();
}
export function pounceCall(fn, strings) {
  const X = pounce.exports, enc = new TextEncoder(), args = [];
  try {
    for (const s of strings) {
      if (!s) { args.push([0, 0]); continue; }
      const b = enc.encode(s), p = X.pounce_alloc(b.length);
      new Uint8Array(X.memory.buffer, p, b.length).set(b); args.push([p, b.length]);
    }
    const ptr = X[fn](...args.flat());
    if (!ptr) return { error: 'no payload' };
    const len = new DataView(X.memory.buffer).getUint32(ptr, true);
    const text = new TextDecoder().decode(new Uint8Array(X.memory.buffer, ptr + 4, len));
    X.pounce_free_payload(ptr);
    return JSON.parse(text);
  } catch (e) { return { error: e.message }; }
  finally { for (const [p, l] of args) if (p) X.pounce_dealloc(p, l); }
}
export function solvePounce(M, eqIdxs, keys) {
  const t0 = performance.now();
  let nl;
  try { nl = writeNL(M, eqIdxs, keys); } catch (e) { return { ok: false, solver: 'pounce', msg: 'export failed: ' + e.message }; }
  setLastNL(nl);
  const sum = pounceCall('pounce_load', [nl, '', '']);
  if (sum.error) return { ok: false, solver: 'pounce', msg: sum.error };
  const r = pounceCall('pounce_solve', [POUNCE_OPTS]);
  pounce.lastResult = r;
  if (r.error) return { ok: false, solver: 'pounce', msg: r.error };
  if (Array.isArray(r.x) && r.x.length === keys.length) keys.forEach((k, i) => setVal(k, r.x[i]));
  // An interior-point solution sits ~1e-8 off the bounds. Polish it with Newton on the
  // Fischer–Burmeister system, which is exact; keep POUNCE's point if the polish fails.
  if (r.success) {
    const pt = keys.map(getVal), pol = solveNewton(M, eqIdxs, keys);
    if (!pol.ok || keys.some(k => isAux(k) && getVal(k) < -1e-9)) keys.forEach((k, i) => setVal(k, pt[i]));
  }
  keys.forEach(k => { if (isAux(k) && getVal(k) < 0) setVal(k, 0); });   // round-off below a bound
  // trust but verify: check every equation (and pair) with our own evaluator
  const g = makeGetter(M);
  const worst = eqIdxs.reduce((w, e) => Math.max(w, Math.abs(scaledResidual(M, e, g))), 0);
  const ok = r.success && worst < 1e-6;
  return { ok, solver: 'pounce', iters: r.iterations, ms: performance.now() - t0,
           msg: ok ? r.status : r.success ? `${r.status}, but residual ${worst.toExponential(1)}` : r.status };
}
