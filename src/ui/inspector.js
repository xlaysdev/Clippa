import { $, el, button, select, drag } from './dom.js';
import { EFFECTS, BLEND_MODES, TRANSITIONS, TEXT_ANIMS, makeEffect } from '../effects.js';
import { valueAt, setValue, toggleKey, keyIndex, isAnimated, EASES, SPECIAL_EASES, ease } from '../anim.js';
import { FONTS } from '../text.js';

const TRANSFORM = [['x', 'Position X', -2000, 2000, 1], ['y', 'Position Y', -2000, 2000, 1], ['scale', 'Scale', 0, 5, 0.01], ['scaleX', 'Stretch X', -5, 5, 0.01], ['scaleY', 'Stretch Y', -5, 8, 0.01], ['rotation', 'Rotation', -720, 720, 1], ['opacity', 'Opacity', 0, 1, 0.01], ['anchorX', 'Anchor X', 0, 1, 0.01], ['anchorY', 'Anchor Y', 0, 1, 0.01]];

export function createInspector(app) {
  const root = $('#inspector');
  let picked = 'x';
  let refreshers = [];

  const row = (label, control, extra = null) => el('div', { class: 'row' }, el('label', {}, label), control, extra || el('span'));
  const number = (obj, key, label, opts = {}) => row(label, el('input', {
    type: 'number', value: +obj[key].toFixed(3), step: opts.step ?? 0.1, ...(opts.min !== undefined ? { min: opts.min } : {}), ...(opts.max !== undefined ? { max: opts.max } : {}),
    onchange: (e) => {
      const v = Number(e.target.value);
      if (e.target.value === '' || !Number.isFinite(v)) return app.refresh();
      obj[key] = Math.min(opts.max ?? Infinity, Math.max(opts.min ?? -Infinity, v));
      app.commit();
    },
  }));
  const color = (obj, key, label) => row(label, el('input', { type: 'color', value: obj[key], oninput: (e) => { obj[key] = e.target.value; app.requestRender(); }, onchange: () => app.commit() }));
  const choice = (obj, key, label, options) => row(label, select(options, obj[key], (v) => { obj[key] = v; app.commit(); }));

  /** Slider + number + keyframe toggle for an animatable value. */
  function animated(clip, bag, key, label, min, max, step, id) {
    const lt = () => app.time - clip.start;
    const range = el('input', { type: 'range', min, max, step });
    const num = el('input', { type: 'number', step });
    const kf = button('◆', () => { bag[key] = toggleKey(bag[key], lt()); picked = id; app.commit(); }, 'Add or remove a keyframe at the playhead', { class: 'kf' });
    const line = el('div', { class: 'row' }, el('label', { onclick: () => { picked = id; render(); } }, label), el('div', { class: 'slide' }, range, num), kf);
    const update = () => {
      const v = valueAt(bag[key], lt());
      if (document.activeElement !== num) num.value = +v.toFixed(3);
      if (document.activeElement !== range) range.value = v;
      kf.className = 'kf' + (isAnimated(bag[key]) ? ' anim' : '') + (keyIndex(bag[key], lt()) >= 0 ? ' at' : '');
      line.classList.toggle('picked', picked === id);
    };
    const write = (v) => { bag[key] = setValue(bag[key], lt(), v); app.requestRender(); };
    range.addEventListener('input', () => { write(Number(range.value)); num.value = range.value; });
    num.addEventListener('input', () => { if (num.value !== '' && Number.isFinite(Number(num.value))) write(Number(num.value)); });
    for (const n of [range, num]) n.addEventListener('change', () => { n.blur(); app.commit(); });
    refreshers.push(update);
    update();
    return line;
  }

  function pickedProperty(clip) {
    if (picked.includes('.')) {
      const [i, key] = picked.split('.');
      const fx = clip.effects[Number(i)];
      if (fx && key in fx.p) return { bag: fx.p, key, label: `${EFFECTS[fx.type].name} ${key}` };
    } else if (picked in clip.props) return { bag: clip.props, key: picked, label: picked };
    return { bag: clip.props, key: 'x', label: 'x' };
  }

  function curveEditor(clip) {
    const { bag, key, label } = pickedProperty(clip);
    const p = bag[key];
    const head = [el('h3', {}, `Easing: ${label}`)];
    if (!isAnimated(p) || p.k.length < 2) return [...head, el('div', { class: 'hint' }, 'Click a property name, then add at least two keyframes (◆) at different times.')];
    let i = 0;
    while (i < p.k.length - 2 && p.k[i + 1].t <= app.time - clip.start + 1e-4) i++;
    const k = p.k[i];
    const cv = el('canvas', { id: 'curve', width: 280, height: 170 });
    const g = cv.getContext('2d');
    const X = (v) => 20 + v * 240, Y = (v) => 130 - v * 90;
    const draw = () => {
      g.clearRect(0, 0, 280, 170);
      g.strokeStyle = '#2b2f3a';
      g.strokeRect(20, 40, 240, 90);
      g.strokeStyle = '#35d6c5';
      g.lineWidth = 2;
      g.beginPath();
      for (let n = 0; n <= 100; n++) g.lineTo(X(n / 100), Y(ease(k.e, n / 100)));
      g.stroke();
      if (SPECIAL_EASES.includes(k.e)) return;
      const b = Array.isArray(k.e) ? k.e : EASES[k.e] || EASES.linear;
      g.lineWidth = 1;
      for (const [ax, ay, bx, by] of [[0, 0, b[0], b[1]], [1, 1, b[2], b[3]]]) {
        g.strokeStyle = g.fillStyle = '#ffc83d';
        g.beginPath(); g.moveTo(X(ax), Y(ay)); g.lineTo(X(bx), Y(by)); g.stroke();
        g.beginPath(); g.arc(X(bx), Y(by), 6, 0, 7); g.fill();
      }
    };
    cv.addEventListener('pointerdown', (e) => {
      const r = cv.getBoundingClientRect();
      const toCurve = (ev) => [((ev.clientX - r.left) * (280 / r.width) - 20) / 240, (130 - (ev.clientY - r.top) * (170 / r.height)) / 90];
      const b = [...(Array.isArray(k.e) ? k.e : EASES[k.e] || EASES['ease in-out'])];
      const [mx, my] = toCurve(e);
      const h = Math.hypot(mx - b[0], my - b[1]) < Math.hypot(mx - b[2], my - b[3]) ? 0 : 2;
      const move = (ev) => {
        const [x, y] = toCurve(ev);
        b[h] = Math.min(1, Math.max(0, x));
        b[h + 1] = Math.min(1.45, Math.max(-0.45, y));
        k.e = [...b];
        draw();
        app.requestRender();
      };
      move(e);
      drag(e, (dx, dy, ev) => move(ev), () => app.commit());
    });
    draw();
    const names = [...Object.keys(EASES), ...SPECIAL_EASES];
    return [...head,
      el('div', { class: 'hint' }, `Segment ${i + 1} of ${p.k.length - 1}. Drag the yellow handles for a custom curve.`),
      row('Preset', select(Array.isArray(k.e) ? [...names, 'custom'] : names, Array.isArray(k.e) ? 'custom' : k.e, (v) => { if (v !== 'custom') { k.e = v; app.commit(); } })),
      cv];
  }

  function effectCard(clip, fx, i) {
    const def = EFFECTS[fx.type];
    const move = (d) => {
      if (i + d < 0 || i + d >= clip.effects.length) return;
      clip.effects.splice(i + d, 0, ...clip.effects.splice(i, 1));
      app.commit();
    };
    return el('div', { class: 'fx' },
      el('header', {}, el('input', { type: 'checkbox', checked: fx.on, onchange: (e) => { fx.on = e.target.checked; app.commit(); } }), el('b', {}, def.name),
        button('↑', () => move(-1)), button('↓', () => move(1)), button('✕', () => { clip.effects.splice(i, 1); app.commit(); }, 'Remove effect')),
      def.params.map(([key, label, d, min, max, step]) => (typeof d === 'string' ? color(fx.p, key, label) : animated(clip, fx.p, key, label, min, max, step, `${i}.${key}`))));
  }

  function clipPanel(clip) {
    const p = app.project;
    const out = [el('h3', {}, `${clip.type} layer`)];
    out.push(row('Name', el('input', { type: 'text', value: clip.name, onchange: (e) => { clip.name = e.target.value; app.commit(); } })));
    out.push(number(clip, 'start', 'Start (s)', { min: 0 }), number(clip, 'dur', 'Length (s)', { min: 1 / 30 }));
    if (clip.type === 'video' || clip.type === 'audio') {
      out.push(number(clip, 'speed', 'Speed ×', { min: 0.1, max: 8 }), number(clip, 'in', 'Source in (s)', { min: 0 }));
      out.push(row('Reverse', el('input', { type: 'checkbox', checked: clip.reverse, onchange: (e) => { clip.reverse = e.target.checked; app.commit(); } })));
      out.push(animated(clip, clip.props, 'volume', 'Volume', 0, 2, 0.01, 'volume'));
    }
    if (clip.type === 'video' || clip.type === 'image') out.push(choice(clip, 'fit', 'Fit', ['contain', 'cover', 'stretch', 'none']));
    if (clip.type === 'text') {
      const s = clip.text;
      out.push(el('h3', {}, 'Text'), row('Content', el('textarea', { rows: 2, value: s.content, oninput: (e) => { s.content = e.target.value; app.requestRender(); }, onchange: () => app.commit() })),
        choice(s, 'font', 'Font', [...new Set([...FONTS, ...app.fonts, s.font])]), number(s, 'size', 'Size', { min: 4, max: 800, step: 2 }), color(s, 'color', 'Fill'), color(s, 'stroke', 'Stroke'),
        number(s, 'strokeWidth', 'Stroke width', { min: 0, max: 60, step: 1 }), choice(s, 'align', 'Align', ['left', 'center', 'right']),
        choice(s, 'anim', 'Animation', TEXT_ANIMS), number(s, 'stagger', 'Stagger (s)', { min: 0, step: 0.02 }), number(s, 'animDur', 'Anim time (s)', { min: 0.01, step: 0.02 }));
    }
    if (clip.type === 'shape' || clip.type === 'solid') {
      const s = clip.shape;
      out.push(el('h3', {}, 'Shape'));
      if (clip.type === 'shape') out.push(choice(s, 'kind', 'Kind', ['rect', 'ellipse', 'triangle', 'star']), number(s, 'w', 'Width', { min: 2, step: 10 }), number(s, 'h', 'Height', { min: 2, step: 10 }), number(s, 'radius', 'Corner radius', { min: 0, step: 4 }));
      out.push(color(s, 'color', 'Colour top'), color(s, 'color2', 'Colour bottom'));
    }
    if (clip.type !== 'audio') {
      if (clip.type !== 'adjustment') {
        out.push(el('h3', {}, 'Transform'), ...TRANSFORM.filter((t) => clip.type !== 'text' || !t[0].startsWith('anchor')).map(([k, label, min, max, step]) => animated(clip, clip.props, k, label, min, max, step, k)));
      } else out.push(animated(clip, clip.props, 'opacity', 'Opacity', 0, 1, 0.01, 'opacity'));
      out.push(...curveEditor(clip));
      out.push(el('h3', {}, 'Compositing'), choice(clip, 'blend', 'Blend', BLEND_MODES));
      if (clip.type !== 'adjustment') {
        out.push(number(clip, 'motionBlur', 'Motion blur', { min: 0, max: 6 }), number(clip, 'shake', 'Shake (px)', { min: 0, max: 200, step: 1 }));
        const others = p.clips.filter((c) => c.id !== clip.id && c.type !== 'audio' && c.type !== 'adjustment').map((c) => [c.id, `${c.type}: ${c.type === 'text' ? c.text.content : c.name}`]);
        out.push(row('Parent', select([['', 'none'], ...others], clip.parent || '', (v) => { clip.parent = v || null; app.commit(); })));
      }
    }
    if (clip.type === 'video' || clip.type === 'image') {
      out.push(el('h3', {}, 'Cutout (put things behind a subject)'), el('div', { class: 'grid' },
        button('Lift subject to new layer', () => app.liftSubject(clip), 'Copies this layer above, then you trace the subject'),
        button(app.pen ? 'Done editing' : clip.cutout ? 'Edit outline' : 'Trace outline', () => app.togglePen(clip)),
        clip.cutout ? button('Remove cutout', () => { delete clip.cutout; app.pen = null; app.commit(); }) : null));
      if (clip.cutout) {
        out.push(number(clip.cutout, 'feather', 'Feather (px)', { min: 0, max: 80, step: 1 }),
          row('Invert', el('input', { type: 'checkbox', checked: clip.cutout.invert, onchange: (e) => { clip.cutout.invert = e.target.checked; app.commit(); } })),
          row('Track motion', el('input', { type: 'checkbox', checked: clip.cutout.animate, onchange: (e) => { clip.cutout.animate = e.target.checked; app.commit(); } })),
          el('div', { class: 'hint' }, app.pen?.points ? 'Click around the subject, then click the first point or press Enter.' : 'Turn on “Track motion”, move the playhead and drag the outline to follow a moving subject.'));
      }
    }
    out.push(el('h3', {}, 'Transitions'));
    for (const [side, label] of [['tin', 'In'], ['tout', 'Out']]) out.push(choice(clip[side], 'type', label, TRANSITIONS), number(clip[side], 'dur', `${label} time (s)`, { min: 0.03, max: 5 }));
    if (clip.type !== 'audio' && clip.type !== 'null') {
      out.push(el('h3', {}, 'Effects'), ...clip.effects.map((fx, i) => effectCard(clip, fx, i)),
        select([['', '+ Add effect…'], ...Object.entries(EFFECTS).map(([k, v]) => [k, v.name])], '', (v) => { if (v) { clip.effects.push(makeEffect(v)); app.commit(); } }));
    }
    return out;
  }

  function projectPanel() {
    const p = app.project;
    const sizes = [['1080x1080', '1:1 square'], ['1080x1920', '9:16 vertical'], ['1920x1080', '16:9 wide'], ['1080x1350', '4:5 portrait'], ['720x720', '720 square'], ['1280x720', '720p']];
    const now = `${p.w}x${p.h}`;
    return [el('h3', {}, 'Project'),
      row('Name', el('input', { type: 'text', value: p.name, onchange: (e) => { p.name = e.target.value; app.commit(); } })),
      row('Canvas', select(sizes.some((s) => s[0] === now) ? sizes : [...sizes, [now, now]], now, (v) => { [p.w, p.h] = v.split('x').map(Number); app.commit(); app.preview.fit(); })),
      row('FPS', select(['24', '25', '30', '50', '60'], String(p.fps), (v) => { p.fps = Number(v); app.commit(); })),
      color(p, 'bg', 'Background'),
      el('h3', {}, 'Shortcuts'),
      el('div', { class: 'hint' }, 'Space play · ←/→ frame (Shift: 1 s) · S split · Del delete · Shift+Del ripple · Ctrl+C / V / D copy, paste, duplicate · Ctrl+Z / Y undo, redo · M marker · Ctrl+wheel zoom. In the preview, drag to move, drag a corner to scale, Alt-drag a corner to rotate.')];
  }

  function render() {
    const scroll = root.scrollTop;
    refreshers = [];
    const clip = app.project.clips.find((c) => c.id === app.sel[0]);
    root.replaceChildren(...(clip ? clipPanel(clip) : projectPanel()));
    root.scrollTop = scroll;
  }
  return { render, tick: () => refreshers.forEach((f) => f()) };
}
