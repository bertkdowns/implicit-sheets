// DOM handles and small DOM helpers.

export const $ = id => document.getElementById(id);
export const grid = $('grid');
export const fx = $('fx');
export function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2200);
}
