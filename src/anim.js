// A property is either a number or {k:[{t, v, e}]}; `e` eases the segment that starts at that key.
import { clamp, lerp } from './util.js';

export const EASES = {
  linear: [0, 0, 1, 1],
  'ease in': [0.42, 0, 1, 1],
  'ease out': [0, 0, 0.58, 1],
  'ease in-out': [0.42, 0, 0.58, 1],
  'sharp out': [0.16, 1, 0.3, 1],
  'sharp in': [0.7, 0, 0.84, 0],
  'back out': [0.34, 1.56, 0.64, 1],
  'back in': [0.36, 0, 0.66, -0.56],
};
export const SPECIAL_EASES = ['elastic', 'bounce', 'hold'];

export function bezierEase([x1, y1, x2, y2], x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const at = (a, b, s) => 3 * a * s * (1 - s) * (1 - s) + 3 * b * s * s * (1 - s) + s * s * s;
  let lo = 0, hi = 1, s = x;
  for (let i = 0; i < 30; i++) {
    s = (lo + hi) / 2;
    if (at(x1, x2, s) < x) lo = s; else hi = s;
  }
  return at(y1, y2, s);
}

export function ease(e, x) {
  x = clamp(x, 0, 1);
  if (e === 'linear') return x;
  if (e === 'hold') return x >= 1 ? 1 : 0;
  if (e === 'elastic') return x === 0 || x === 1 ? x : Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
  if (e === 'bounce') {
    const n = 7.5625, d = 2.75;
    if (x < 1 / d) return n * x * x;
    if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
    if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
    return n * (x -= 2.625 / d) * x + 0.984375;
  }
  return bezierEase(Array.isArray(e) ? e : EASES[e] || EASES.linear, x);
}

export const isAnimated = (p) => typeof p === 'object' && p !== null && Array.isArray(p.k);

export function valueAt(p, t) {
  if (!isAnimated(p)) return p;
  const k = p.k;
  if (t <= k[0].t) return k[0].v;
  const last = k[k.length - 1];
  if (t >= last.t) return last.v;
  let i = 0;
  while (k[i + 1].t <= t) i++;
  const a = k[i], b = k[i + 1];
  return lerp(a.v, b.v, ease(a.e, (t - a.t) / (b.t - a.t)));
}

export const KEY_EPS = 1 / 120;
export const keyIndex = (p, t) => (isAnimated(p) ? p.k.findIndex((k) => Math.abs(k.t - t) < KEY_EPS) : -1);

/** Returns the new property value after writing v at time t. */
export function setValue(p, t, v, e = 'ease in-out') {
  if (!isAnimated(p)) return v;
  const k = p.k.map((x) => ({ ...x }));
  const i = keyIndex(p, t);
  if (i >= 0) k[i].v = v;
  else { k.push({ t, v, e }); k.sort((a, b) => a.t - b.t); }
  return { k };
}

export function toggleKey(p, t) {
  const i = keyIndex(p, t);
  if (i >= 0) {
    const k = p.k.filter((_, n) => n !== i);
    return k.length ? { k } : valueAt(p, t);
  }
  const v = valueAt(p, t);
  if (!isAnimated(p)) return { k: [{ t, v, e: 'ease in-out' }] };
  return setValue(p, t, v);
}

/** Re-bases keyframe times by -offset (used when a clip is split or its head trimmed). */
export function shiftKeys(clip, offset) {
  const fix = (obj) => {
    for (const key of Object.keys(obj)) {
      const p = obj[key];
      if (isAnimated(p)) obj[key] = { k: p.k.map((x) => ({ ...x, t: x.t - offset })) };
    }
  };
  if (clip.cutout) clip.cutout.path = clip.cutout.path.map((k) => ({ ...k, t: k.t - offset }));
  fix(clip.props);
  for (const fx of clip.effects) fix(fx.p);
}
