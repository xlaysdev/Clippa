// Rasterises text/shape clips into a composition-sized-or-larger canvas, centred on the canvas centre.
import { clamp } from './util.js';
import { ease } from './anim.js';

export const FONTS = ['Anton', 'Impact', 'Arial', 'Arial Black', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS', 'Comic Sans MS'];
const fontSpec = (s) => `${s.size}px "${s.font}", Anton, Impact, sans-serif`;

export function layoutText(ctx, s) {
  ctx.font = fontSpec(s);
  const lines = String(s.content).split('\n');
  const lh = s.size * s.lineHeight;
  const space = ctx.measureText(' ').width;
  const out = [];
  let width = 1, word = 0, char = 0;
  lines.forEach((line, li) => {
    const words = line.split(' ');
    const widths = words.map((w) => ctx.measureText(w).width);
    const total = widths.reduce((a, b) => a + b, 0) + space * (words.length - 1);
    width = Math.max(width, total);
    out.push({ words, widths, total, y: (li - (lines.length - 1) / 2) * lh });
  });
  const items = [];
  for (const l of out) {
    let x = s.align === 'left' ? -width / 2 : s.align === 'right' ? width / 2 - l.total : -l.total / 2;
    l.words.forEach((w, i) => {
      if (w) items.push({ text: w, x: x + l.widths[i] / 2, y: l.y, w: l.widths[i], word: word++, char });
      char += [...w].length;
      x += l.widths[i] + space;
    });
  }
  return { items, width, height: lines.length * lh, chars: char };
}

export function textState(s, item, unit, lt) {
  const st = { dx: 0, dy: 0, rot: 0, scale: 1, alpha: 1 };
  const t = lt - unit * s.stagger;
  const p = clamp(t / Math.max(0.001, s.animDur), 0, 1);
  switch (s.anim) {
    case 'word by word': st.alpha = t >= 0 ? 1 : 0; break;
    case 'word pop': st.alpha = t >= 0 ? 1 : 0; st.scale = ease('back out', p) * 0.6 + 0.4; break;
    case 'word rise': st.alpha = t >= 0 ? 1 : 0; st.dy = (1 - ease('sharp out', p)) * s.size * 0.8; break;
    case 'drop spin': {
      st.alpha = t >= 0 ? 1 : 0;
      st.dy = -(1 - ease('sharp out', p)) * s.size * 4;
      st.rot = (item.word % 2 ? -1 : 1) * Math.max(0, t) * 0.55;
      break;
    }
    case 'letter bounce': st.alpha = t >= 0 ? 1 : 0; st.dy = -(1 - ease('bounce', p)) * s.size; break;
    case 'wave': st.dy = Math.sin(lt * 7 - unit * 0.6) * s.size * 0.12; break;
    default: break;
  }
  return st;
}

export function drawText(canvas, s, lt, compW, compH) {
  const ctx = canvas.getContext('2d');
  const l = layoutText(ctx, s);
  const pad = s.size + s.strokeWidth * 2;
  const w = Math.min(4096, Math.ceil(Math.max(l.width + pad * 2, s.anim === 'none' ? 2 : compW)));
  const h = Math.min(4096, Math.ceil(Math.max(l.height + pad * 2, s.anim === 'drop spin' ? compH * 1.6 : 2)));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2);
  ctx.font = fontSpec(s);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const paint = (text, x, y, st) => {
    if (st.alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = st.alpha;
    ctx.translate(x + st.dx, y + st.dy);
    ctx.rotate(st.rot);
    ctx.scale(st.scale, st.scale);
    if (s.strokeWidth > 0) { ctx.strokeStyle = s.stroke; ctx.lineWidth = s.strokeWidth * 2; ctx.strokeText(text, 0, 0); }
    ctx.fillStyle = s.color;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };
  const perChar = s.anim === 'typewriter' || s.anim === 'letter bounce' || s.anim === 'wave';
  for (const item of l.items) {
    if (!perChar) { paint(item.text, item.x, item.y, textState(s, item, item.word, lt)); continue; }
    let x = item.x - item.w / 2, n = item.char;
    for (const ch of item.text) {
      const cw = ctx.measureText(ch).width;
      const st = textState(s, item, n, lt);
      if (s.anim === 'typewriter') st.alpha = lt >= n * s.stagger * 0.4 ? 1 : 0;
      paint(ch, x + cw / 2, item.y, st);
      x += cw;
      n++;
    }
  }
  return { w: l.width + s.strokeWidth * 2, h: l.height };
}

export function drawShape(canvas, s) {
  const w = clamp(Math.round(s.w), 2, 4096), h = clamp(Math.round(s.h), 2, 4096);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, s.color);
  g.addColorStop(1, s.color2 || s.color);
  ctx.fillStyle = g;
  ctx.beginPath();
  if (s.kind === 'ellipse') ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (s.kind === 'triangle') { ctx.moveTo(w / 2, 0); ctx.lineTo(w, h); ctx.lineTo(0, h); }
  else if (s.kind === 'star') for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.22 : 0.5, a = (i * Math.PI) / 5; ctx.lineTo(w / 2 + Math.sin(a) * r * w, h / 2 - Math.cos(a) * r * h); }
  else ctx.roundRect(0, 0, w, h, Math.min(s.radius, w / 2, h / 2));
  ctx.fill();
  return { w, h };
}
