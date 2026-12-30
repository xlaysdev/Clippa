import { $, drag } from './dom.js';
import { isActive } from '../model.js';
import { valueAt, setValue, KEY_EPS } from '../anim.js';
import { clipMatrix, apply, pathAt, evalProps } from '../render.js';

export function createPreview(app) {
  const wrap = $('#canvasWrap'), view = $('#viewport'), gizmo = $('#gizmo');
  const g = gizmo.getContext('2d');

  function fit() {
    const { w, h } = app.project;
    const k = Math.min((view.clientWidth - 20) / w, (view.clientHeight - 20) / h);
    wrap.style.width = Math.max(10, w * k) + 'px';
    wrap.style.height = Math.max(10, h * k) + 'px';
    const dpr = devicePixelRatio || 1;
    gizmo.width = Math.round(w * k * dpr);
    gizmo.height = Math.round(h * k * dpr);
    draw();
  }

  const selected = () => {
    const c = app.project.clips.find((k) => k.id === app.sel[0]);
    return c && isActive(c, app.time) && c.type !== 'audio' && c.type !== 'adjustment' ? c : null;
  };

  /** Layer box in local (pre-transform) pixels, relative to the anchor. */
  function localBox(c) {
    const size = app.renderer.sizes.get(c.id) || { w: 100, h: 100 };
    const p = evalProps(c.props, app.time - c.start);
    const ax = c.type === 'text' ? 0.5 : p.anchorX, ay = c.type === 'text' ? 0.5 : p.anchorY;
    return { x: -ax * size.w, y: -ay * size.h, w: size.w, h: size.h };
  }
  const toScreen = (pt) => { const k = gizmo.width / app.project.w; return [(pt[0] + app.project.w / 2) * k, (pt[1] + app.project.h / 2) * k]; };
  const corners = (c) => {
    const m = clipMatrix(app.project, c, app.time), b = localBox(c);
    return [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].map(([x, y]) => toScreen(apply(m, x, y)));
  };
  const uvToScreen = (c, [u, v]) => { const b = localBox(c); return toScreen(apply(clipMatrix(app.project, c, app.time), b.x + u * b.w, b.y + v * b.h)); };
  const invert = (m) => {
    const d = m[0] * m[3] - m[1] * m[2] || 1e-9;
    return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
  };
  const compPoint = (e) => {
    const r = gizmo.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width - 0.5) * app.project.w, ((e.clientY - r.top) / r.height - 0.5) * app.project.h];
  };
  const toUv = (c, e) => {
    const [x, y] = apply(invert(clipMatrix(app.project, c, app.time)), ...compPoint(e));
    const b = localBox(c);
    return [(x - b.x) / b.w, (y - b.y) / b.h];
  };

  function draw() {
    g.clearRect(0, 0, gizmo.width, gizmo.height);
    const c = selected();
    if (!c || app.playing) return;
    const dpr = devicePixelRatio || 1;
    g.lineWidth = 1.5 * dpr;
    g.strokeStyle = '#35d6c5';
    g.fillStyle = '#35d6c5';
    const dot = (p, r = 5) => { g.beginPath(); g.arc(p[0], p[1], r * dpr, 0, 7); g.fill(); };
    const poly = (pts, close) => { g.beginPath(); pts.forEach((p) => g.lineTo(...p)); if (close) g.closePath(); g.stroke(); };
    if (app.pen) {
      g.strokeStyle = g.fillStyle = '#ffc83d';
      const drawing = app.pen.points;
      const pts = (drawing || pathAt(c.cutout?.path || [], app.time - c.start)).map((p) => uvToScreen(c, p));
      poly(pts, !drawing);
      pts.forEach((p, i) => dot(p, drawing && i === 0 ? 8 : 5));
      return;
    }
    const q = corners(c);
    poly(q, true);
    q.forEach((p) => dot(p));
  }

  function writePath(c, pts) {
    const lt = app.time - c.start;
    const path = c.cutout.path;
    const i = path.findIndex((k) => Math.abs(k.t - lt) < KEY_EPS);
    if (i >= 0) path[i].pts = pts;
    else if (path.length === 1 && !c.cutout.animate) path[0].pts = pts;
    else { path.push({ t: lt, pts }); path.sort((a, b) => a.t - b.t); }
  }

  function penDown(e, c) {
    const dpr = devicePixelRatio || 1;
    const r = gizmo.getBoundingClientRect();
    const at = [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr];
    const near = (uv) => { const s = uvToScreen(c, uv); return Math.hypot(s[0] - at[0], s[1] - at[1]) < 12 * dpr; };
    if (app.pen.points) {
      if (app.pen.points.length >= 3 && near(app.pen.points[0])) return app.closePen();
      app.pen.points.push(toUv(c, e));
      return draw();
    }
    const pts = pathAt(c.cutout.path, app.time - c.start).map((p) => [...p]);
    const index = pts.findIndex(near);
    const start = toUv(c, e);
    drag(e, (dx, dy, ev) => {
      const now = toUv(c, ev);
      const next = pts.map((p, i) => (index < 0 || i === index ? [p[0] + now[0] - start[0], p[1] + now[1] - start[1]] : p));
      writePath(c, next);
      app.requestRender();
    }, () => app.commit());
  }

  gizmo.addEventListener('pointerdown', (e) => {
    let c = selected();
    if (app.pen && c) return penDown(e, c);
    const dpr = devicePixelRatio || 1;
    const r = gizmo.getBoundingClientRect();
    const at = [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr];
    const inside = (k) => {
      const [x, y] = apply(invert(clipMatrix(app.project, k, app.time)), ...compPoint(e));
      const b = localBox(k);
      return x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h;
    };
    const corner = c && corners(c).some((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) < 14 * dpr);
    if (!corner && !(c && inside(c))) {
      const order = (k) => app.project.tracks.findIndex((t) => t.id === k.trackId);
      c = app.project.clips.filter((k) => isActive(k, app.time) && k.type !== 'audio' && k.type !== 'adjustment' && inside(k)).sort((a, b) => order(a) - order(b))[0] || null;
      app.sel = c ? [c.id] : [];
      app.refresh();
    }
    if (!c) return;
    app.pause();
    const lt = app.time - c.start;
    const base = { x: valueAt(c.props.x, lt), y: valueAt(c.props.y, lt), scale: valueAt(c.props.scale, lt), rotation: valueAt(c.props.rotation, lt) };
    const write = (key, v) => { c.props[key] = setValue(c.props[key], lt, v); };
    const origin = compPoint(e);
    const centre = apply(clipMatrix(app.project, c, app.time), 0, 0);
    const d0 = Math.hypot(origin[0] - centre[0], origin[1] - centre[1]) || 1;
    const a0 = Math.atan2(origin[1] - centre[1], origin[0] - centre[0]);
    let moved = false;
    drag(e, (dx, dy, ev) => {
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      const now = compPoint(ev);
      if (corner && ev.altKey) write('rotation', base.rotation + ((Math.atan2(now[1] - centre[1], now[0] - centre[0]) - a0) * 180) / Math.PI);
      else if (corner) write('scale', Math.max(0.01, (base.scale * Math.hypot(now[0] - centre[0], now[1] - centre[1])) / d0));
      else {
        write('x', Math.round(base.x + now[0] - origin[0]));
        write('y', Math.round(base.y + now[1] - origin[1]));
      }
      app.requestRender();
    }, () => { if (moved) app.commit(); });
  });
  new ResizeObserver(fit).observe(view);
  return { draw, fit };
}
