import { valueAt } from './anim.js';
import { isActive, sourceTime } from './model.js';
import { clamp, hexToRgb, noise1 } from './util.js';
import { EFFECTS } from './effects.js';
import { drawText, drawShape } from './text.js';

// 2D affine [a,b,c,d,e,f] in composition pixels, +y down.
export const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
export const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const translate = (x, y) => [1, 0, 0, 1, x, y];
const rotate = (deg) => { const r = (deg * Math.PI) / 180; return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]; };
const scaling = (x, y) => [x, 0, 0, y, 0, 0];

/** Cutout polygon at local time lt, in source UV (0..1, +y down). Keys with equal point counts are interpolated. */
export function pathAt(path, lt) {
  if (!path.length) return [];
  if (lt <= path[0].t) return path[0].pts;
  const last = path[path.length - 1];
  if (lt >= last.t) return last.pts;
  let i = 0;
  while (path[i + 1].t <= lt) i++;
  const a = path[i], b = path[i + 1];
  if (a.pts.length !== b.pts.length) return a.pts;
  const k = (lt - a.t) / (b.t - a.t);
  return a.pts.map((p, n) => [p[0] + (b.pts[n][0] - p[0]) * k, p[1] + (b.pts[n][1] - p[1]) * k]);
}

export const evalProps = (bag, lt) => Object.fromEntries(Object.entries(bag).map(([k, v]) => [k, typeof v === 'string' ? v : valueAt(v, lt)]));

/** Position/rotation/scale of a clip relative to the composition centre, including its parent chain. */
export function clipMatrix(project, clip, t, seen = new Set()) {
  const lt = t - clip.start;
  const p = evalProps(clip.props, lt);
  let x = p.x, y = p.y, rot = p.rotation;
  if (clip.shake > 0) {
    x += noise1(t * 14) * clip.shake;
    y += noise1(t * 14 + 57) * clip.shake;
    rot += noise1(t * 9 + 13) * clip.shake * 0.05;
  }
  for (const [side, edge] of [['tin', lt], ['tout', clip.dur - lt]]) {
    const tr = clip[side];
    if (!tr || tr.type === 'none' || tr.dur <= 0) continue;
    const k = 1 - clamp(edge / tr.dur, 0, 1);
    const q = k * k;
    if (tr.type === 'slide left') x += q * project.w * (side === 'tin' ? 1 : -1);
    if (tr.type === 'slide right') x -= q * project.w * (side === 'tin' ? 1 : -1);
    if (tr.type === 'slide up') y += q * project.h * (side === 'tin' ? 1 : -1);
    if (tr.type === 'slide down') y -= q * project.h * (side === 'tin' ? 1 : -1);
    if (tr.type === 'spin') rot += q * 180;
  }
  let zoom = 1;
  for (const [side, edge] of [['tin', lt], ['tout', clip.dur - lt]]) {
    const tr = clip[side];
    if (tr && (tr.type === 'zoom' || tr.type === 'zoom blur' || tr.type === 'spin') && tr.dur > 0) zoom *= 1 + Math.pow(1 - clamp(edge / tr.dur, 0, 1), 2) * 0.6;
  }
  let m = mul(translate(x, y), mul(rotate(rot), scaling(p.scale * p.scaleX * zoom, p.scale * p.scaleY * zoom)));
  const parent = clip.parent && project.clips.find((c) => c.id === clip.parent);
  if (parent && !seen.has(parent.id)) {
    seen.add(clip.id);
    m = mul(clipMatrix(project, parent, t, seen), m);
  }
  return m;
}

export class Renderer {
  constructor(compositor, media) {
    this.gl = compositor;
    this.media = media;
    this.surfaces = new Map();
    this.sizes = new Map();
  }

  surface(id) {
    let s = this.surfaces.get(id);
    if (!s) this.surfaces.set(id, (s = { canvas: document.createElement('canvas'), sig: '', version: 0 }));
    return s;
  }

  /** Returns {tex, w, h} for the clip's pixels at local time lt, or null while media is not ready. */
  source(project, clip, lt) {
    const gl = this.gl;
    if (clip.type === 'video' || clip.type === 'image') {
      const asset = this.media.get(clip.assetId);
      if (!asset) return null;
      let el = asset.el, version = 1;
      if (clip.type === 'video') {
        el = this.media.videoFor(clip);
        if (!el || el.readyState < 2) return null;
        version = el.currentTime + (el._seq || 0) * 1e5;
      }
      const sw = el.videoWidth || el.naturalWidth, sh = el.videoHeight || el.naturalHeight;
      if (!sw || !sh) return null;
      const sx = project.w / sw, sy = project.h / sh;
      const k = clip.fit === 'cover' ? Math.max(sx, sy) : clip.fit === 'none' ? 1 : Math.min(sx, sy);
      const w = clip.fit === 'stretch' ? project.w : sw * k, h = clip.fit === 'stretch' ? project.h : sh * k;
      const cut = clip.cutout;
      const pts = cut?.on ? pathAt(cut.path, lt) : [];
      if (pts.length >= 3) return { tex: this.cutout(clip, el, sw, sh, pts, version), w, h };
      return { tex: gl.texture(clip.type === 'video' ? clip.id : asset.id, el, version), w, h };
    }
    if (clip.type === 'text' || clip.type === 'shape' || clip.type === 'solid') {
      const s = this.surface(clip.id);
      const spec = clip.type === 'text' ? clip.text : clip.shape;
      const animated = clip.type === 'text' && clip.text.anim !== 'none';
      const sig = JSON.stringify(spec) + (animated ? lt.toFixed(4) : '') + this.media.fontVersion;
      if (s.sig !== sig) {
        s.sig = sig;
        s.version++;
        s.box = clip.type === 'text' ? drawText(s.canvas, spec, lt, project.w, project.h) : drawShape(s.canvas, clip.type === 'solid' ? { ...spec, kind: 'rect', radius: 0, w: project.w, h: project.h } : spec);
      }
      return { tex: gl.texture(clip.id, s.canvas, s.version), w: s.canvas.width, h: s.canvas.height, box: s.box };
    }
    return null;
  }

  cutout(clip, el, sw, sh, pts, version) {
    const s = this.surface('cut:' + clip.id);
    const sig = `${version}|${clip.assetId}|${clip.cutout.feather}|${clip.cutout.invert}|${pts}`;
    if (s.sig !== sig) {
      s.sig = sig;
      s.version++;
      const c = s.canvas;
      c.width = sw;
      c.height = sh;
      const ctx = c.getContext('2d');
      ctx.drawImage(el, 0, 0, sw, sh);
      ctx.globalCompositeOperation = clip.cutout.invert ? 'destination-out' : 'destination-in';
      if (clip.cutout.feather > 0) ctx.filter = `blur(${clip.cutout.feather}px)`;
      ctx.beginPath();
      for (const [x, y] of pts) ctx.lineTo(x * sw, y * sh);
      ctx.fill();
      ctx.filter = 'none';
      ctx.globalCompositeOperation = 'source-over';
    }
    return this.gl.texture('cut:' + clip.id, s.canvas, s.version);
  }

  quadMatrix(project, clip, t, src) {
    const p = evalProps(clip.props, t - clip.start);
    const centred = clip.type === 'text';
    const m = mul(clipMatrix(project, clip, t), mul(translate(-(centred ? 0.5 : p.anchorX) * src.w, -(centred ? 0.5 : p.anchorY) * src.h), scaling(src.w, src.h)));
    // Composition pixels (origin centre, +y down) to clip space.
    const c = mul(scaling(2 / project.w, -2 / project.h), m);
    return [c[0], c[1], 0, c[2], c[3], 0, c[4], c[5], 1];
  }

  drawLayer(project, clip, t) {
    const gl = this.gl;
    const lt = t - clip.start;
    const src = this.source(project, clip, lt);
    if (!src) return null;
    this.sizes.set(clip.id, src.box || { w: src.w, h: src.h });
    const layer = gl.buffer();
    const samples = clip.motionBlur > 0 ? 24 : 1;
    const shutter = clip.motionBlur / project.fps;
    for (let i = 0; i < samples; i++) {
      const st = samples === 1 ? t : clamp(t + (i / (samples - 1) - 0.5) * shutter, clip.start, clip.start + clip.dur);
      gl.pass('copy', src.tex, layer, { alpha: 1 / samples }, { matrix: this.quadMatrix(project, clip, st, src), add: samples > 1 });
    }
    return layer;
  }

  effects(buf, effects, lt) {
    const gl = this.gl;
    for (const fx of effects) {
      if (!fx.on || !EFFECTS[fx.type]) continue;
      const p = evalProps(fx.p, lt);
      const u = {};
      for (const [k, v] of Object.entries(p)) u[k] = typeof v === 'string' ? hexToRgb(v) : v;
      const rad = (deg) => (deg * Math.PI) / 180;
      switch (fx.type) {
        case 'blur': buf = gl.blur(buf, p.radius); break;
        case 'dirblur': buf = gl.filter('dirblur', buf, { len: p.length, angle: rad(p.angle) }); break;
        case 'rgbsplit': buf = gl.filter('rgbsplit', buf, { amount: p.amount, angle: rad(p.angle) }); break;
        case 'mirror': buf = gl.filter('mirror', buf, { flipX: p.flipX, flipY: p.flipY, reflect_: p.reflect }); break;
        case 'shadow': {
          let sh = gl.buffer();
          gl.pass('tintalpha', buf.tex, sh, { color: u.color, opacity: p.opacity, offset: [Math.cos(rad(p.angle)) * p.distance, Math.sin(rad(p.angle)) * p.distance] });
          sh = gl.blur(sh, p.softness);
          const out = gl.buffer();
          gl.pass('over', buf.tex, out, { u: sh });
          gl.release(sh); gl.release(buf); buf = out;
          break;
        }
        case 'glow': {
          const g = gl.blur(buf, p.radius, true);
          const out = gl.buffer();
          gl.pass('glow', buf.tex, out, { u: g, intensity: p.intensity });
          if (g !== buf) gl.release(g);
          gl.release(buf); buf = out;
          break;
        }
        default: buf = gl.filter(fx.type, buf, u);
      }
    }
    return buf;
  }

  transitions(buf, clip, lt) {
    const gl = this.gl;
    let alpha = 1;
    for (const [side, edge] of [['tin', lt], ['tout', clip.dur - lt]]) {
      const tr = clip[side];
      if (!tr || tr.type === 'none' || tr.dur <= 0) continue;
      const k = 1 - clamp(edge / tr.dur, 0, 1);
      if (k <= 0) continue;
      switch (tr.type) {
        case 'fade': case 'zoom': alpha *= 1 - k; break;
        case 'flash white': buf = gl.filter('flash', buf, { color: [1, 1, 1], amount: k }); break;
        case 'flash black': buf = gl.filter('flash', buf, { color: [0, 0, 0], amount: k }); break;
        case 'blur': buf = gl.blur(buf, k * 60); break;
        case 'zoom blur': buf = gl.filter('zoomblur', buf, { amount: k * 0.45 }); break;
        case 'luma fade': buf = gl.filter('lumafade', buf, { amount: k }); break;
        case 'wipe': buf = gl.filter('wipe', buf, { amount: k }); break;
        case 'glitch': buf = gl.filter('glitch', buf, { amount: k }); break;
        default: if (tr.type.startsWith('slide')) buf = gl.filter('dirblur', buf, { len: k * 90, angle: tr.type === 'slide up' || tr.type === 'slide down' ? Math.PI / 2 : 0 });
      }
    }
    return { buf, alpha };
  }

  render(project, t) {
    const gl = this.gl;
    gl.resize(project.w, project.h);
    gl.begin();
    gl.time = t;
    let base = gl.buffer();
    gl.clear(base, [...hexToRgb(project.bg), 1]);
    // Track 0 is the top row of the timeline, so it is composited last.
    for (let i = project.tracks.length - 1; i >= 0; i--) {
      const track = project.tracks[i];
      if (track.hidden) continue;
      for (const clip of project.clips) {
        if (clip.trackId !== track.id || !isActive(clip, t) || clip.type === 'audio' || clip.type === 'null') continue;
        const lt = t - clip.start;
        const opacity = clamp(valueAt(clip.props.opacity, lt), 0, 1);
        if (clip.type === 'adjustment') {
          let copy = gl.buffer();
          gl.pass('copy', base.tex, copy, { alpha: 1 });
          copy = this.effects(copy, clip.effects, lt);
          const tr = this.transitions(copy, clip, lt);
          base = gl.blend(base, tr.buf, clip.blend, opacity * tr.alpha);
          continue;
        }
        let layer = this.drawLayer(project, clip, t);
        if (!layer) continue;
        layer = this.effects(layer, clip.effects, lt);
        const tr = this.transitions(layer, clip, lt);
        base = gl.blend(base, tr.buf, clip.blend, opacity * tr.alpha);
      }
    }
    gl.pass('copy', base.tex, null, { alpha: 1 });
  }

  /** Video clips that must be positioned before render(project, t). */
  videoTargets(project, t) {
    return project.clips
      .filter((c) => c.type === 'video' && isActive(c, t) && this.media.get(c.assetId))
      .map((c) => ({ clip: c, time: sourceTime(c, t - c.start, this.media.get(c.assetId).duration) }));
  }
}
