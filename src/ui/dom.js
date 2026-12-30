export const $ = (s) => document.querySelector(s);
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return n;
}
export const button = (label, onclick, title = '', extra = {}) => el('button', { type: 'button', onclick, title, ...extra }, label);
export const select = (options, value, onchange) => {
  const s = el('select', { onchange: () => onchange(s.value) }, options.map((o) => (Array.isArray(o) ? el('option', { value: o[0] }, o[1]) : el('option', { value: o }, o))));
  s.value = value;
  return s;
};
/** Pointer drag helper; move receives (dx, dy, event). */
export function drag(e, move, up = () => {}) {
  e.preventDefault();
  const x = e.clientX, y = e.clientY;
  const onMove = (ev) => move(ev.clientX - x, ev.clientY - y, ev);
  const onUp = (ev) => {
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', onUp);
    up(ev);
  };
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);
}
