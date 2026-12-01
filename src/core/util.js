// Cell addresses, ordering and number formatting. No DOM, no state.

export const NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
export const ADDR_RE = /^[A-Z]{1,2}\d+$/;     // what a bare address looks like (uppercase)

export const colName = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
export const colIdx = L => { let n = 0; for (const ch of L) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
export const mk = (c, r) => colName(c) + (r + 1);
// hidden variables created by lowering are named "<owner>.<tag><n>", e.g. "C6.s1"
export const isAux = k => k.includes('.');
export const auxOwner = k => k.slice(0, k.indexOf('.'));
export const splitKey = k => { const m = /^([A-Z]+)(\d+)/.exec(k); return [colIdx(m[1]), +m[2] - 1]; };
export const cellOrder = (a, b) => { const [ca, ra] = splitKey(a), [cb, rb] = splitKey(b); return ca - cb || ra - rb || (a < b ? -1 : a > b ? 1 : 0); };
export const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
export const finite = v => typeof v === 'number' && isFinite(v);
export const dollar = k => k.replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2');   // B7 -> $B$7
export const handleOf = name => { const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec((name || '').trim()); return m ? m[0] : null; };
export function fmt(v) {
  if (v == null || Number.isNaN(v)) return '—';
  if (!isFinite(v)) return '#NUM';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a < 1e-3 || a >= 1e7) return v.toExponential(3).replace(/\.?0+e/, 'e');
  return String(parseFloat(v.toPrecision(6)));
}
// "opt", "opt 0.01..0.2", "opt ..5", "opt [0, 1]" -> {lo?, hi?}; null if not an opt spec; false if malformed
export function parseOpt(src) {
  const m = /^opt(?:imi[sz]e)?\b\s*(.*)$/i.exec(src.trim());
  if (!m) return null;
  const rest = m[1].trim().replace(/^\[|\]$/g, '').trim();
  if (!rest) return {};
  const b = /^([^.,\s]*|[+-]?\d*\.\d+(?:e[+-]?\d+)?|[+-]?\d+(?:e[+-]?\d+)?)\s*(?:\.\.|,|\bto\b)\s*(.*)$/i.exec(rest);
  if (!b) return false;
  const lo = b[1].trim(), hi = b[2].trim(), out = {};
  if (lo) { if (!NUM_RE.test(lo)) return false; out.lo = parseFloat(lo); }
  if (hi) { if (!NUM_RE.test(hi)) return false; out.hi = parseFloat(hi); }
  if (out.lo != null && out.hi != null && out.lo > out.hi) return false;
  return out;
}
export const optText = o => 'opt' + (o.lo != null || o.hi != null ? ` ${o.lo != null ? o.lo : ''}..${o.hi != null ? o.hi : ''}` : '');
