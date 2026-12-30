import { uid, clamp } from './util.js';
import { shiftKeys, valueAt, isAnimated } from './anim.js';

export const MIN_DUR = 1 / 30;

export const newProject = (w = 1080, h = 1080, fps = 30) => ({
  version: 1, name: 'Untitled', w, h, fps, bg: '#000000',
  tracks: [{ id: uid(), name: 'Track 1', hidden: false, muted: false }],
  clips: [], assets: [], markers: [],
});

export const defaultProps = () => ({ x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1, anchorX: 0.5, anchorY: 0.5, volume: 1 });

export function newClip(type, trackId, start, dur, extra = {}) {
  return {
    id: uid(), type, trackId, start, dur, name: type, assetId: null, in: 0, speed: 1, reverse: false,
    fit: 'contain', blend: 'normal', motionBlur: 0, shake: 0, parent: null,
    props: defaultProps(), effects: [],
    tin: { type: 'none', dur: 0.4 }, tout: { type: 'none', dur: 0.4 },
    ...(type === 'text' ? { text: { content: 'Your text', font: 'Anton', size: 140, color: '#ffffff', stroke: '#000000', strokeWidth: 8, align: 'center', lineHeight: 1.1, anim: 'none', animDur: 0.25, stagger: 0.18 } } : {}),
    ...(type === 'shape' || type === 'solid' ? { shape: { kind: 'rect', w: 400, h: 400, color: '#ff2d2d', color2: '#ff2d2d', radius: 0 } } : {}),
    ...extra,
  };
}

export const clipEnd = (c) => c.start + c.dur;
export const isActive = (c, t) => t >= c.start - 1e-6 && t < clipEnd(c) - 1e-6;
export const projectDuration = (p) => p.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);

/** Source time (seconds) shown by a media clip at local time lt. */
export function sourceTime(clip, lt, assetDur) {
  const offset = clip.reverse ? (clip.dur - lt) * clip.speed : lt * clip.speed;
  return clamp(clip.in + offset, 0, Math.max(0, (assetDur || 0) - 0.001));
}

export function splitClip(project, id, t) {
  const c = project.clips.find((x) => x.id === id);
  if (!c || t <= c.start + MIN_DUR || t >= clipEnd(c) - MIN_DUR) return null;
  const cut = t - c.start;
  const right = structuredClone(c);
  right.id = uid();
  right.start = t;
  right.dur = c.dur - cut;
  // Keys stay continuous: freeze the value at the cut on both halves.
  for (const bag of [right.props, ...right.effects.map((f) => f.p)]) pinKey(bag, cut);
  for (const bag of [c.props, ...c.effects.map((f) => f.p)]) pinKey(bag, cut);
  shiftKeys(right, cut);
  if (c.reverse) c.in = c.in + right.dur * c.speed;
  else right.in = c.in + cut * c.speed;
  c.dur = cut;
  right.tin = { type: 'none', dur: 0.4 };
  c.tout = { type: 'none', dur: 0.4 };
  project.clips.push(right);
  return right;
}

function pinKey(bag, t) {
  for (const key of Object.keys(bag)) {
    const p = bag[key];
    if (!isAnimated(p) || p.k.some((k) => Math.abs(k.t - t) < 1e-4)) continue;
    const prev = [...p.k].reverse().find((k) => k.t < t);
    bag[key] = { k: [...p.k, { t, v: valueAt(p, t), e: prev ? prev.e : 'linear' }].sort((a, b) => a.t - b.t) };
  }
}

export function removeClips(project, ids, ripple = false) {
  const gone = project.clips.filter((c) => ids.includes(c.id)).sort((a, b) => b.start - a.start);
  project.clips = project.clips.filter((c) => !ids.includes(c.id));
  if (ripple) for (const g of gone) for (const c of project.clips) if (c.trackId === g.trackId && c.start >= clipEnd(g) - 1e-6) c.start -= g.dur;
  for (const c of project.clips) if (ids.includes(c.parent)) c.parent = null;
}

export class History {
  constructor() { this.past = []; this.future = []; this.current = null; }
  reset(p) { this.past = []; this.future = []; this.current = JSON.stringify(p); }
  commit(p) {
    const s = JSON.stringify(p);
    if (s === this.current) return false;
    this.past.push(this.current);
    if (this.past.length > 100) this.past.shift();
    this.current = s;
    this.future = [];
    return true;
  }
  undo() { if (!this.past.length) return null; this.future.push(this.current); this.current = this.past.pop(); return JSON.parse(this.current); }
  redo() { if (!this.future.length) return null; this.past.push(this.current); this.current = this.future.pop(); return JSON.parse(this.current); }
}
