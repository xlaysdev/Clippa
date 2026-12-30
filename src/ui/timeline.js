import { $, el, button, drag } from './dom.js';
import { clipEnd, projectDuration, MIN_DUR } from '../model.js';
import { shiftKeys, isAnimated } from '../anim.js';
import { clamp, uid, fmtTime } from '../util.js';

export function createTimeline(app) {
  const scroll = $('#scroll'), content = $('#content'), rows = $('#rows'), heads = $('#heads'), ruler = $('#ruler'), playhead = $('#playhead');
  const x = (t) => t * app.zoom;

  const newTrack = (at) => {
    const t = { id: uid(), name: `Track ${app.project.tracks.length + 1}`, hidden: false, muted: false };
    app.project.tracks.splice(at, 0, t);
    return t;
  };

  function snap(t, ignore) {
    if (!app.snapping) return t;
    const points = [0, app.time, ...app.project.markers];
    for (const c of app.project.clips) if (c.id !== ignore) points.push(c.start, clipEnd(c));
    let best = t, dist = 8 / app.zoom;
    for (const p of points) if (Math.abs(p - t) < dist) { dist = Math.abs(p - t); best = p; }
    return best;
  }
  const quantize = (t) => Math.round(t * app.project.fps) / app.project.fps;

  function drawRuler() {
    const w = Math.ceil(content.clientWidth);
    const view = scroll.clientWidth;
    ruler.width = view;
    ruler.style.width = view + 'px';
    ruler.style.position = 'sticky';
    ruler.style.left = '0';
    const g = ruler.getContext('2d');
    g.clearRect(0, 0, view, 26);
    g.fillStyle = '#8d93a3';
    g.font = '10px system-ui';
    const step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60].find((s) => s * app.zoom >= 60) || 120;
    for (let i = Math.floor(scroll.scrollLeft / app.zoom / step); x(i * step) < Math.min(w, scroll.scrollLeft + view); i++) {
      const px = x(i * step) - scroll.scrollLeft;
      g.fillRect(px, 16, 1, 10);
      g.fillText(fmtTime(i * step, app.project.fps), px + 3, 12);
    }
    g.fillStyle = '#ffc83d';
    for (const m of app.project.markers) g.fillRect(x(m) - scroll.scrollLeft - 2, 18, 4, 8);
  }

  function clipNode(c) {
    const asset = app.media.get(c.assetId);
    const node = el('div', { class: `clip ${c.type}${app.sel.includes(c.id) ? ' sel' : ''}` });
    node.dataset.id = c.id;
    node.style.left = x(c.start) + 'px';
    node.style.width = Math.max(8, x(c.dur)) + 'px';
    if (asset?.thumb) node.append(el('div', { class: 'thumbs', style: `background-image:url(${asset.thumb})` }));
    if (asset?.peaks && c.type === 'audio') {
      const w = Math.min(2000, Math.max(2, Math.round(x(c.dur))));
      const cv = el('canvas', { width: w, height: 38 }), g = cv.getContext('2d');
      g.fillStyle = '#b8f5a8';
      for (let i = 0; i < w; i++) {
        const src = c.in + (c.reverse ? 1 - i / w : i / w) * c.dur * c.speed;
        const v = asset.peaks[Math.floor(src * 100)] || 0;
        g.fillRect(i, 19 - v * 18, 1, Math.max(1, v * 36));
      }
      node.append(cv);
    }
    node.append(el('span', {}, c.type === 'text' ? c.text.content : c.name));
    if (app.sel.includes(c.id)) {
      const times = new Set();
      for (const bag of [c.props, ...c.effects.map((f) => f.p)]) for (const p of Object.values(bag)) if (isAnimated(p)) p.k.forEach((k) => times.add(k.t));
      for (const k of c.cutout?.path || []) times.add(k.t);
      for (const t of times) if (t >= 0 && t <= c.dur) node.append(el('u', { style: `left:${x(t)}px` }));
    }
    node.append(el('i', { class: 'l' }), el('i', { class: 'r' }));
    node.addEventListener('pointerdown', (e) => startClipDrag(e, c));
    return node;
  }

  function startClipDrag(e, c) {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      app.sel = app.sel.includes(c.id) ? app.sel.filter((i) => i !== c.id) : [...app.sel, c.id];
      app.refresh();
      return;
    }
    if (!app.sel.includes(c.id)) { app.sel = [c.id]; app.refresh(); }
    const mode = e.target.tagName === 'I' ? e.target.className : 'move';
    const asset = app.media.get(c.assetId);
    const media = c.type === 'video' || c.type === 'audio';
    const origin = structuredClone(c);
    const group = app.project.clips.filter((k) => app.sel.includes(k.id) && k.id !== c.id).map((k) => [k, k.start]);
    let moved = false, targetTrack = c.trackId;
    drag(e, (dx, dy, ev) => {
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      const dt = dx / app.zoom;
      if (mode === 'move') {
        let start = origin.start + dt;
        const a = snap(start, c.id), b = snap(start + c.dur, c.id) - c.dur;
        start = a !== start ? a : b !== start ? b : start;
        start = Math.max(0, quantize(start));
        const delta = start - origin.start;
        c.start = start;
        for (const [k, s] of group) k.start = Math.max(0, s + delta);
        const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.track');
        for (const n of rows.children) n.style.background = n === under ? 'rgba(53,214,197,.12)' : '';
        targetTrack = under?.dataset.id || c.trackId;
      } else if (mode === 'r') {
        let end = quantize(snap(origin.start + origin.dur + dt, c.id));
        let max = Infinity;
        if (media && asset) max = c.reverse ? Infinity : origin.start + (asset.duration - origin.in) / c.speed;
        c.dur = clamp(end - c.start, MIN_DUR, Math.max(MIN_DUR, max - c.start));
        if (media && c.reverse) c.in = Math.max(0, origin.in - (c.dur - origin.dur) * c.speed);
      } else {
        const end = origin.start + origin.dur;
        let min = 0;
        if (media && !c.reverse) min = Math.max(0, origin.start - origin.in / c.speed);
        const start = clamp(quantize(snap(origin.start + dt, c.id)), min, end - MIN_DUR);
        const shift = start - origin.start;
        Object.assign(c, { start, dur: end - start, props: structuredClone(origin.props), effects: structuredClone(origin.effects), cutout: structuredClone(origin.cutout) });
        if (media && !c.reverse) c.in = origin.in + shift * c.speed;
        shiftKeys(c, shift);
      }
      const node = rows.querySelector(`[data-id="${c.id}"].clip`);
      if (node) { node.style.left = x(c.start) + 'px'; node.style.width = x(c.dur) + 'px'; }
      app.requestRender();
    }, () => {
      if (!moved) return;
      if (mode === 'move') {
        if (targetTrack === 'new') targetTrack = newTrack(app.project.tracks.length).id;
        c.trackId = targetTrack;
      }
      // Two clips never share the same time on one track: move the dragged one to a new row above.
      if (app.project.clips.some((k) => k !== c && k.trackId === c.trackId && k.start < clipEnd(c) - 1e-4 && clipEnd(k) > c.start + 1e-4)) {
        c.trackId = newTrack(app.project.tracks.findIndex((t) => t.id === c.trackId)).id;
      }
      app.commit();
    });
  }

  function head(track, i) {
    const flag = (key, label, title) => button(label, () => { track[key] = !track[key]; app.commit(); }, title, { class: track[key] ? 'on' : '' });
    const move = (d) => {
      const list = app.project.tracks;
      if (i + d < 0 || i + d >= list.length) return;
      list.splice(i + d, 0, ...list.splice(i, 1));
      app.commit();
    };
    return el('div', { class: 'head' },
      el('input', { value: track.name, title: 'Track name', onchange: (e) => { track.name = e.target.value; app.commit(); } }),
      flag('hidden', '👁', 'Hide layer'), flag('muted', '🔇', 'Mute layer'),
      button('↑', () => move(-1), 'Bring forward'), button('↓', () => move(1), 'Send back'));
  }

  function render() {
    const p = app.project;
    const width = Math.max(scroll.clientWidth, x(projectDuration(p) + 5));
    content.style.width = width + 'px';
    heads.replaceChildren(...p.tracks.map(head), el('div', { class: 'head' }, button('+ Layer', () => { newTrack(0); app.commit(); })));
    const trackRow = (id, cls = 'track') => {
      const row = el('div', { class: cls });
      row.dataset.id = id;
      return row;
    };
    rows.replaceChildren(...p.tracks.map((t) => {
      const row = trackRow(t.id);
      row.append(...p.clips.filter((c) => c.trackId === t.id).map(clipNode));
      return row;
    }), trackRow('new', 'track new'));
    content.querySelectorAll('.marker').forEach((m) => m.remove());
    for (const m of p.markers) content.append(el('div', { class: 'marker', style: `left:${x(m)}px` }));
    drawRuler();
    movePlayhead();
    heads.scrollTop = scroll.scrollTop;
  }

  function movePlayhead(follow = false) {
    playhead.style.left = x(app.time) + 'px';
    if (follow && (x(app.time) > scroll.scrollLeft + scroll.clientWidth - 30 || x(app.time) < scroll.scrollLeft)) scroll.scrollLeft = x(app.time) - 40;
  }

  const scrub = (e) => {
    const seek = (clientX) => app.seek(Math.max(0, quantize((clientX - scroll.getBoundingClientRect().left + scroll.scrollLeft) / app.zoom)));
    seek(e.clientX);
    drag(e, (dx, dy, ev) => seek(ev.clientX));
  };
  ruler.addEventListener('pointerdown', scrub);
  rows.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.clip')) return;
    app.sel = [];
    app.refresh();
    if (e.pointerType === 'mouse') scrub(e);
  });
  scroll.addEventListener('scroll', () => { heads.scrollTop = scroll.scrollTop; drawRuler(); });
  scroll.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    app.setZoom(app.zoom * Math.exp(-e.deltaY * 0.002));
  }, { passive: false });
  return { render, movePlayhead };
}
