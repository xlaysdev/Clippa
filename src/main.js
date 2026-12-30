import { $, el, button, select } from './ui/dom.js';
import { createTimeline } from './ui/timeline.js';
import { createPreview } from './ui/preview.js';
import { createInspector } from './ui/inspector.js';
import { Compositor } from './gl.js';
import { Renderer } from './render.js';
import { Media, detectBeats } from './media.js';
import { History, newProject, newClip, splitClip, removeClips, projectDuration, clipEnd, isActive } from './model.js';
import { setValue, valueAt } from './anim.js';
import { exportVideo } from './export.js';
import { autosave, restore, toFile, fromFile } from './store.js';
import { buildDemo } from './demo.js';
import { uid, clamp, fmtTime } from './util.js';

const canvas = $('#preview');
const media = new Media();
const history = new History();
const app = {
  project: newProject(), media, time: 0, playing: false, sel: [], zoom: 70, snapping: true, loop: false,
  pen: null, clipboard: [], fonts: [], busy: false, dirty: true,
};
app.renderer = new Renderer(new Compositor(canvas), media);
let clock = { when: 0, from: 0 };

let toastTimer;
app.toast = (msg) => {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 4000);
};
const guard = (fn) => async (...args) => {
  try { await fn(...args); } catch (e) { console.error(e); app.toast(e.message || String(e)); }
};

app.requestRender = () => { app.dirty = true; };
app.refresh = () => {
  app.sel = app.sel.filter((id) => app.project.clips.some((c) => c.id === id));
  app.timeline.render();
  app.inspector.render();
  renderLibrary();
  updateTransport();
  app.requestRender();
};
let saveTimer;
let saving = Promise.resolve();
// Saves run one after another so an older snapshot can never land after a newer one.
app.flush = () => {
  clearTimeout(saveTimer);
  return (saving = saving.then(() => autosave(app.project, media)).catch((e) => app.toast(`Autosave failed: ${e.message}`)));
};
const scheduleSave = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(app.flush, 800);
};
addEventListener('visibilitychange', () => { if (app.ready && document.visibilityState === 'hidden') app.flush(); });
app.commit = () => {
  if (history.commit(app.project)) scheduleSave();
  if (app.playing) app.media.startAudio(app.project, app.time), (clock = { when: media.audioContext().currentTime + 0.05, from: app.time });
  app.refresh();
};
function load(project) {
  app.pause();
  app.project = project;
  app.sel = [];
  app.pen = null;
  app.time = 0;
  history.reset(project);
  app.preview.fit();
  app.refresh();
  scheduleSave();
}

app.seek = (t) => {
  const playing = app.playing;
  if (playing) app.pause();
  app.time = Math.max(0, t);
  app.timeline.movePlayhead();
  app.inspector.tick();
  updateTransport();
  app.requestRender();
  if (playing) app.play();
};
app.play = () => {
  if (app.busy) return;
  const end = projectDuration(app.project);
  if (app.time >= end - 0.02) app.time = 0;
  const when = media.startAudio(app.project, app.time);
  clock = { when, from: app.time };
  app.playing = true;
  app.pen = null;
  updateTransport();
};
app.pause = () => {
  if (!app.playing) return;
  app.playing = false;
  media.stopAudio();
  media.pauseVideos();
  app.inspector.render();
  updateTransport();
  app.requestRender();
};
app.toggle = () => (app.playing ? app.pause() : app.play());
app.setZoom = (z) => { app.zoom = clamp(z, 8, 600); app.timeline.render(); app.timeline.movePlayhead(true); };

function loop() {
  requestAnimationFrame(loop);
  if (app.busy) return;
  if (app.playing) {
    const end = projectDuration(app.project);
    app.time = clock.from + Math.max(0, media.audioContext().currentTime - clock.when);
    if (app.time >= end) {
      if (app.loop) { app.time = 0; clock = { when: media.startAudio(app.project, 0), from: 0 }; }
      else { app.time = end; app.pause(); }
    }
    app.timeline.movePlayhead(true);
    updateTransport();
  }
  const targets = app.renderer.videoTargets(app.project, app.time);
  media.sync(app.project, targets, app.playing);
  // Paused video frames arrive asynchronously, so keep drawing while any video is on screen.
  if (app.playing || app.dirty || targets.length) {
    app.renderer.render(app.project, app.time);
    app.preview.draw();
    app.dirty = false;
  }
  syncReference();
}

// --- adding layers -------------------------------------------------------
function freeTrack(start, dur, preferTop) {
  const fits = (t) => !app.project.clips.some((c) => c.trackId === t.id && c.start < start + dur - 1e-4 && clipEnd(c) > start + 1e-4);
  const [first] = app.project.tracks;
  if (preferTop && first && fits(first)) return first.id;
  if (!preferTop) { const t = app.project.tracks.find(fits); if (t) return t.id; }
  const t = { id: uid(), name: `Track ${app.project.tracks.length + 1}`, hidden: false, muted: false };
  app.project.tracks.unshift(t);
  return t.id;
}
function addClip(type, extra = {}, dur = 3, setup = () => {}) {
  const start = app.time;
  const clip = newClip(type, freeTrack(start, dur, type !== 'audio'), start, dur, extra);
  setup(clip);
  app.project.clips.push(clip);
  app.sel = [clip.id];
  app.commit();
  return clip;
}
function addAsset(asset) {
  const dur = asset.kind === 'image' ? 3 : asset.duration;
  addClip(asset.kind, { assetId: asset.id, name: asset.name }, dur);
}
const registerAsset = (a) => { if (!app.project.assets.some((x) => x.id === a.id)) app.project.assets.push({ id: a.id, name: a.name, kind: a.kind }); };
const importFiles = guard(async (files) => {
  for (const f of files) {
    app.toast(`Importing ${f.name}…`);
    const a = await media.add(f, f.name);
    registerAsset(a);
    const empty = !app.project.clips.length;
    if (empty) app.time = 0;
    addAsset(a);
    app.toast(`Added ${f.name}`);
  }
});
const pickFiles = (accept, multiple, cb) => {
  const input = el('input', { type: 'file', accept, multiple, onchange: () => input.files.length && cb([...input.files]) });
  input.click();
};

// --- cutout --------------------------------------------------------------
app.togglePen = (clip) => {
  if (app.pen) { app.closePen(); app.pen = null; }
  else {
    if (!isActive(clip, app.time)) app.seek(clip.start);
    app.pause();
    app.pen = { points: clip.cutout?.path.length ? null : [] };
  }
  app.refresh();
};
app.closePen = () => {
  const clip = app.project.clips.find((c) => c.id === app.sel[0]);
  const pts = app.pen?.points;
  if (!clip || !pts || pts.length < 3) return;
  clip.cutout = { on: true, feather: 2, invert: false, animate: false, path: [{ t: app.time - clip.start, pts }] };
  app.pen = { points: null };
  app.commit();
};
app.liftSubject = (clip) => {
  const copy = structuredClone(clip);
  copy.id = uid();
  copy.name = `${clip.name} (subject)`;
  delete copy.cutout;
  const at = app.project.tracks.findIndex((t) => t.id === clip.trackId);
  const above = { id: uid(), name: 'Subject', hidden: false, muted: true };
  // Text goes on the empty row between the two copies.
  const between = { id: uid(), name: 'Behind subject', hidden: false, muted: false };
  app.project.tracks.splice(at, 0, above, between);
  copy.trackId = above.id;
  app.project.clips.push(copy);
  app.sel = [copy.id];
  app.commit();
  app.togglePen(copy);
  app.toast('Trace the subject. Then add text and drag it onto the “Behind subject” row.');
};

// --- edit commands -------------------------------------------------------
const selectedClips = () => app.project.clips.filter((c) => app.sel.includes(c.id));
const split = () => {
  const list = (app.sel.length ? selectedClips() : app.project.clips).filter((c) => isActive(c, app.time));
  const made = list.map((c) => splitClip(app.project, c.id, app.time)).filter(Boolean);
  if (made.length) { app.sel = made.map((c) => c.id); app.commit(); }
};
const remove = (ripple) => { if (app.sel.length) { removeClips(app.project, app.sel, ripple); app.commit(); } };
const copy = () => { app.clipboard = structuredClone(selectedClips()); };
const paste = (at = app.time) => {
  if (!app.clipboard.length) return;
  const first = Math.min(...app.clipboard.map((c) => c.start));
  app.sel = app.clipboard.map((c) => {
    const n = structuredClone(c);
    n.id = uid();
    n.start = at + c.start - first;
    n.trackId = freeTrack(n.start, n.dur, false);
    app.project.clips.push(n);
    return n.id;
  });
  app.commit();
};
const duplicate = () => { if (app.sel.length) { copy(); paste(Math.max(...selectedClips().map(clipEnd))); } };
const undo = (redo) => {
  const p = redo ? history.redo() : history.undo();
  if (!p) return;
  app.project = p;
  app.pen = null;
  scheduleSave();
  app.preview.fit();
  app.refresh();
};
const marker = () => {
  const m = app.project.markers, i = m.findIndex((x) => Math.abs(x - app.time) < 0.03);
  if (i >= 0) m.splice(i, 1); else m.push(app.time), m.sort((a, b) => a - b);
  app.commit();
};
const autoBeats = () => {
  const clip = selectedClips().find((c) => media.get(c.assetId)?.audio) || app.project.clips.find((c) => c.type === 'audio');
  if (!clip) return app.toast('Add a song first, or select a clip with sound.');
  const times = detectBeats(media.get(clip.assetId).peaks)
    .map((t) => clip.start + (clip.reverse ? clip.dur - (t - clip.in) / clip.speed : (t - clip.in) / clip.speed))
    .filter((t) => t >= clip.start && t < clipEnd(clip));
  app.project.markers = [...new Set(times.map((t) => Math.round(t * app.project.fps) / app.project.fps))].sort((a, b) => a - b);
  app.commit();
  app.toast(`${app.project.markers.length} beat markers placed`);
};
const beatZoom = () => {
  const clips = selectedClips().filter((c) => c.type !== 'audio');
  if (!clips.length || !app.project.markers.length) return app.toast('Select a visual layer and add markers (or Auto beats) first.');
  for (const c of clips) {
    const base = valueAt(c.props.scale, 0);
    let scale = { k: [{ t: 0, v: base, e: 'linear' }] };
    for (const m of app.project.markers) {
      const t = m - c.start;
      if (t <= 0.05 || t >= c.dur - 0.05) continue;
      scale = setValue(scale, t - 1 / app.project.fps, base, 'linear');
      scale = setValue(scale, t, base * 1.12, 'sharp out');
      scale = setValue(scale, Math.min(c.dur, t + 0.22), base, 'linear');
    }
    c.props.scale = scale;
  }
  app.commit();
};

// --- save / export -------------------------------------------------------
const download = (blob, name) => {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};
const fileName = () => app.project.name.replace(/[^\p{L}\p{N} ._-]/gu, '') || 'video';

function exportDialog() {
  app.pause();
  const dlg = $('#dialog');
  let bitrate = 8e6, abort = null;
  const bar = el('progress', { max: 1, value: 0, hidden: true });
  const status = el('div', { class: 'hint' }, `${app.project.w}×${app.project.h}, ${app.project.fps} fps, ${projectDuration(app.project).toFixed(1)} s. MP4 where the browser can encode it, otherwise WebM.`);
  const go = button('Export', guard(async () => {
    abort = new AbortController();
    app.busy = true;
    go.disabled = true;
    bar.hidden = false;
    try {
      const r = await exportVideo({ project: app.project, renderer: app.renderer, media, canvas, bitrate, signal: abort.signal, onProgress: (v) => { bar.value = v; } });
      const name = `${fileName()}.${r.ext}`;
      app.lastExport = r.blob;
      download(r.blob, name);
      status.replaceChildren(`Done (${r.codecs}, ${(r.blob.size / 1e6).toFixed(1)} MB). `, el('a', { href: URL.createObjectURL(r.blob), download: name }, 'Download again'));
    } catch (e) {
      status.textContent = e.message;
      if (e.name !== 'AbortError') console.error(e);
    } finally {
      app.busy = false;
      go.disabled = false;
      app.preview.fit();
      app.requestRender();
    }
  }), '', { class: 'primary' });
  dlg.replaceChildren(el('h3', {}, 'Export video'),
    el('div', { class: 'row' }, el('label', {}, 'Quality'), select([['4000000', '4 Mbps'], ['8000000', '8 Mbps'], ['16000000', '16 Mbps']], '8000000', (v) => { bitrate = Number(v); })),
    status, bar, el('p', {}, go, ' ', button('Close', () => { abort?.abort(); dlg.close(); })));
  dlg.oncancel = () => abort?.abort();
  dlg.showModal();
}

// --- reference video (compare your edit against a source animation) -----
const ref = $('#refVideo');
const refState = { opacity: 0.5, offset: 0 };
function syncReference() {
  if (ref.hidden || !ref.duration) return;
  ref.style.opacity = refState.opacity;
  const t = clamp(app.time + refState.offset, 0, ref.duration - 0.001);
  if (app.playing) {
    if (ref.paused) ref.play().catch(() => {});
    if (Math.abs(ref.currentTime - t) > 0.12) ref.currentTime = t;
  } else {
    if (!ref.paused) ref.pause();
    if (!ref.seeking && Math.abs(ref.currentTime - t) > 0.008) ref.currentTime = t;
  }
}

// --- library -------------------------------------------------------------
function renderLibrary() {
  const captions = el('textarea', { rows: 2, placeholder: 'Type a sentence…', style: 'width:100%', value: app.captionDraft || '', oninput: (e) => { app.captionDraft = e.target.value; } });
  $('#library').replaceChildren(
    el('h3', {}, 'Media'),
    button('Import video, image, audio', () => pickFiles('video/*,image/*,audio/*', true, importFiles), '', { class: 'primary', style: 'width:100%;margin-bottom:6px' }),
    ...app.project.assets.map((a) => el('div', { class: 'asset', title: 'Add at playhead', onclick: () => media.get(a.id) && addAsset(media.get(a.id)) },
      el('img', { src: media.get(a.id)?.thumb || 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>', alt: '' }), el('span', {}, a.name))),
    el('h3', {}, 'New layer'),
    el('div', { class: 'grid' },
      button('Text', () => addClip('text')),
      button('Shape', () => addClip('shape')),
      button('Solid', () => addClip('solid')),
      button('Adjustment', () => addClip('adjustment'), 'Effects here apply to every layer below'),
      button('Null', () => addClip('null'), 'Invisible parent for moving several layers together'),
      button('Font file', () => pickFiles('.ttf,.otf,.woff,.woff2', false, guard(async ([f]) => { app.fonts.push(await media.addFont(f)); app.refresh(); app.toast('Font added'); })))),
    el('h3', {}, 'Stickers'),
    el('div', { style: 'display:flex;flex-wrap:wrap;gap:4px' }, ['👀', '💥', '🔥', '😂', '💀', '❗', '⭐', '➡️'].map((s) => button(s, () => addClip('text', { name: s }, 2, (c) => { Object.assign(c.text, { content: s, size: 220, strokeWidth: 0 }); })))),
    el('h3', {}, 'Captions'), captions,
    button('Word-by-word caption', () => {
      const content = captions.value.trim();
      if (!content) return app.toast('Type the sentence first.');
      addClip('text', { name: content }, Math.max(1.5, content.split(/\s+/).length * 0.3 + 0.8), (c) => {
        Object.assign(c.text, { content: wrapWords(content), size: 80, anim: 'word rise', stagger: 0.25, animDur: 0.18 });
        c.props.y = Math.round(app.project.h * 0.38);
      });
    }),
    el('h3', {}, 'Reference video'),
    button(ref.hidden ? 'Load reference overlay' : 'Remove reference', () => {
      if (!ref.hidden) { URL.revokeObjectURL(ref.src); ref.removeAttribute('src'); ref.hidden = true; return renderLibrary(); }
      pickFiles('video/*', false, ([f]) => { ref.src = URL.createObjectURL(f); ref.hidden = false; ref.onerror = () => { ref.hidden = true; app.toast('This browser cannot decode that video (HEVC often fails). Convert it to H.264.'); renderLibrary(); }; renderLibrary(); });
    }),
    ref.hidden ? el('div', { class: 'hint' }, 'Overlay another edit on the canvas and match it frame by frame. It is never exported.') : el('div', {},
      el('div', { class: 'row' }, el('label', {}, 'Opacity'), el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: refState.opacity, oninput: (e) => { refState.opacity = Number(e.target.value); } })),
      el('div', { class: 'row' }, el('label', {}, 'Offset (s)'), el('input', { type: 'number', step: 0.1, value: refState.offset, onchange: (e) => { refState.offset = Number(e.target.value) || 0; } }))),
  );
}
const wrapWords = (s, max = 20) => s.split(/\s+/).reduce((lines, w) => {
  const last = lines[lines.length - 1];
  if (last && (last + ' ' + w).length <= max) lines[lines.length - 1] = last + ' ' + w; else lines.push(w);
  return lines;
}, []).join('\n');

// --- toolbar and transport -----------------------------------------------
$('#toolbar').append(
  el('b', {}, 'CLIPPA'),
  button('New', () => { if (confirm('Start an empty project? The autosaved one is replaced.')) load(newProject()); }),
  button('Demo edit', guard(async () => {
    if (app.project.clips.length && !confirm('Replace the current project with the demo?')) return;
    const p = await buildDemo(media);
    p.assets = [...media.assets.values()].filter((a) => p.clips.some((c) => c.assetId === a.id) ).map((a) => ({ id: a.id, name: a.name, kind: a.kind }));
    load(p);
  })),
  button('Open', () => pickFiles('.clippa,application/json', false, guard(async ([f]) => load(await fromFile(f, media))))),
  button('Save', guard(async () => download(await toFile(app.project, media), `${fileName()}.clippa`))),
  button('↶', () => undo(false), 'Undo (Ctrl+Z)'), button('↷', () => undo(true), 'Redo (Ctrl+Y)'),
  button('Split', split, 'S'), button('Delete', () => remove(false), 'Del'), button('Ripple', () => remove(true), 'Delete and close the gap'), button('Duplicate', duplicate, 'Ctrl+D'),
  button('Marker', marker, 'M'), button('Auto beats', autoBeats), button('Beat zoom', beatZoom, 'Punch-in on every marker'),
  el('span', { class: 'spacer' }),
  button('PNG frame', () => canvas.toBlob((b) => download(b, `${fileName()}-frame.png`))),
  button('Export', exportDialog, '', { class: 'primary' }),
);

const timecode = el('span', { id: 'timecode' });
const playButton = button('▶', () => app.toggle(), 'Play / pause (Space)', { class: 'primary' });
const step = (frames) => { app.pause(); app.seek(Math.round(app.time * app.project.fps + frames) / app.project.fps); };
function updateTransport() {
  timecode.textContent = `${fmtTime(app.time, app.project.fps)} / ${fmtTime(projectDuration(app.project), app.project.fps)}`;
  playButton.textContent = app.playing ? '❚❚' : '▶';
}
const toggleButton = (label, key) => { const b = button(label, () => { app[key] = !app[key]; b.classList.toggle('on', app[key]); }, '', { class: app[key] ? 'on' : '' }); return b; };
$('#transport').append(
  button('⏮', () => app.seek(0), 'Start'), button('◀|', () => step(-1), 'Previous frame'), playButton, button('|▶', () => step(1), 'Next frame'), button('⏭', () => app.seek(projectDuration(app.project)), 'End'),
  timecode, toggleButton('Loop', 'loop'), toggleButton('Snap', 'snapping'),
  button('−', () => app.setZoom(app.zoom / 1.4), 'Zoom timeline out'), button('+', () => app.setZoom(app.zoom * 1.4), 'Zoom timeline in'),
);

addEventListener('keydown', (e) => {
  if ($('#dialog').open || e.target.closest('input:not([type=range]):not([type=checkbox]),textarea,select')) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  const actions = mod
    ? { z: () => undo(e.shiftKey), y: () => undo(true), c: copy, v: () => paste(), d: duplicate }
    : {
      ' ': () => app.toggle(), s: split, m: marker, delete: () => remove(e.shiftKey), backspace: () => remove(e.shiftKey),
      arrowleft: () => step(e.shiftKey ? -app.project.fps : -1), arrowright: () => step(e.shiftKey ? app.project.fps : 1),
      home: () => app.seek(0), end: () => app.seek(projectDuration(app.project)),
      enter: () => app.pen && app.closePen(), escape: () => { app.pen = null; app.refresh(); },
    };
  if (actions[k]) { e.preventDefault(); actions[k](); }
});
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) importFiles([...e.dataTransfer.files]); });

app.timeline = createTimeline(app);
app.preview = createPreview(app);
app.inspector = createInspector(app);
window.clippa = app;

(async () => {
  await document.fonts.load('40px Anton').catch(() => {});
  media.fontVersion++;
  let restored = null;
  try { restored = await restore(media); } catch (e) { console.warn('restore failed', e); }
  load(restored || newProject());
  app.ready = true;
  requestAnimationFrame(loop);
})();
