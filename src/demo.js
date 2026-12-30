// Original procedural art and music, so the demo ships without third-party assets.
import { newProject, newClip } from './model.js';
import { makeEffect } from './effects.js';
import { uid, hash } from './util.js';

const art = (w, h, draw) => new Promise((resolve) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  c.toBlob(resolve, 'image/png');
});

const box = (g, color, x, y, w, h, r = 0) => { g.fillStyle = color; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
const dot = (g, color, x, y, rx, ry = rx) => { g.fillStyle = color; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill(); };

const room = (g, w, h) => {
  box(g, '#2b2422', 0, 0, w, h);
  for (let i = 0; i < 700; i++) box(g, `rgba(${hash(i) > 0.5 ? '120,100,85' : '0,0,0'},0.12)`, hash(i + 1) * w, hash(i + 2) * h * 0.75, 4 + hash(i + 3) * 30, 10 + hash(i + 4) * 90);
  box(g, '#3d2418', 190, 90, 460, 720);
  box(g, '#0b0807', 240, 140, 360, 670);
  box(g, '#4a3a2e', 0, 800, w, 280);
  for (let y = 800; y < h; y += 46) box(g, '#2a1f19', 0, y, w, 5);
  const v = g.createRadialGradient(w / 2, h / 2, 250, w / 2, h / 2, 800);
  v.addColorStop(0, 'transparent');
  v.addColorStop(1, 'rgba(0,0,0,0.8)');
  box(g, v, 0, 0, w, h);
};

const sky = (g, w, h) => {
  const s = g.createLinearGradient(0, 0, 0, h);
  s.addColorStop(0, '#4f9be8');
  s.addColorStop(0.85, '#d8efff');
  box(g, s, 0, 0, w, h);
  for (let i = 0; i < 40; i++) dot(g, 'rgba(255,255,255,0.12)', hash(i) * w, hash(i + 9) * h * 0.5, 60 + hash(i + 3) * 120, 30 + hash(i + 5) * 50);
  box(g, '#6fbf3a', 0, h - 150, w, 150);
};

const hero = (bg) => (g, w, h) => {
  if (bg) box(g, bg, 0, 0, w, h);
  box(g, '#1d2233', 190, 640, 90, 250, 30);
  box(g, '#1d2233', 320, 640, 90, 250, 30);
  box(g, '#d9dbe6', 150, 330, 300, 350, 90);
  box(g, '#d9dbe6', 90, 360, 90, 250, 45);
  box(g, '#d9dbe6', 420, 360, 90, 250, 45);
  dot(g, '#d9dbe6', 300, 215, 140, 150);
  dot(g, '#c98f6b', 300, 240, 95, 110);
  for (const x of [262, 338]) { dot(g, '#fff', x, 215, 24, 18); dot(g, '#222', x, 217, 9); }
  dot(g, '#3a1712', 300, 300, 30, 36);
};

const scarecrow = (g) => {
  box(g, '#5b3b22', 185, 560, 30, 330);
  box(g, '#b98a3c', 40, 330, 320, 42, 16);
  box(g, '#6d4c7d', 105, 320, 190, 300, 40);
  dot(g, '#d9b46a', 200, 220, 100);
  box(g, '#3a2a1b', 80, 130, 240, 34, 12);
  box(g, '#3a2a1b', 135, 40, 130, 110, 20);
  for (const x of [165, 235]) dot(g, '#14100c', x, 215, 20);
  g.strokeStyle = '#14100c';
  g.lineWidth = 9;
  g.beginPath();
  for (let i = 0; i <= 8; i++) g.lineTo(150 + i * 12.5, 270 + (i % 2) * 18);
  g.stroke();
};

const anvil = (g) => {
  g.fillStyle = '#6b6f78';
  g.beginPath();
  for (const [x, y] of [[10, 20], [330, 20], [390, 50], [280, 80], [250, 150], [300, 200], [60, 200], [110, 150], [90, 80], [10, 60]]) g.lineTo(x, y);
  g.fill();
  box(g, '#9aa0aa', 10, 20, 320, 16);
};

/** 120 BPM kick / snare / hat loop as 16-bit mono WAV. */
function beatWav(seconds, rate = 22050) {
  const n = Math.round(seconds * rate), view = new DataView(new ArrayBuffer(44 + n * 2));
  const text = (o, s) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const t = i / rate, beat = t % 0.5, half = t % 0.25, odd = Math.floor(t / 0.5) % 2;
    let s = odd ? (hash(i) * 2 - 1) * Math.exp(-beat * 22) * 0.45 : Math.sin(2 * Math.PI * (45 * beat + 3 * (1 - Math.exp(-beat * 30)))) * Math.exp(-beat * 11) * 0.9;
    s += (hash(i + 7) * 2 - 1) * Math.exp(-half * 70) * 0.12;
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32000, true);
  }
  return new Blob([view], { type: 'audio/wav' });
}

const keys = (...list) => ({ k: list.map(([t, v, e = 'ease in-out']) => ({ t, v, e })) });
const fx = (type, p = {}) => { const e = makeEffect(type); Object.assign(e.p, p); return e; };

export async function buildDemo(media) {
  const add = async (blob, name) => (await media.add(blob, name)).id;
  const ids = {
    room: await add(await art(1080, 1080, room), 'room.png'),
    sky: await add(await art(1080, 1080, sky), 'sky.png'),
    hero: await add(await art(600, 900, hero()), 'hero.png'),
    green: await add(await art(600, 900, hero('#00ff00')), 'hero-greenscreen.png'),
    scare: await add(await art(400, 900, scarecrow), 'scarecrow.png'),
    anvil: await add(await art(400, 220, anvil), 'anvil.png'),
    beat: await add(beatWav(13), 'beat.wav'),
  };
  const p = newProject();
  p.name = 'Demo edit';
  p.tracks = ['Watermark', 'Adjust', 'Captions', 'Stickers', 'Props', 'Hero', 'Text behind', 'Background', 'Music'].map((name) => ({ id: uid(), name, hidden: false, muted: false }));
  const track = Object.fromEntries(p.tracks.map((t) => [t.name, t.id]));
  const clip = (type, tr, start, dur, extra = {}, props = {}) => {
    const c = newClip(type, track[tr], start, dur, extra);
    Object.assign(c.props, props);
    p.clips.push(c);
    return c;
  };
  const img = (tr, id, start, dur, props, extra = {}) => clip('image', tr, start, dur, { assetId: id, name: media.get(id).name, fit: 'none', ...extra }, props);
  const title = (tr, start, dur, content, style, props, extra = {}) => {
    const c = clip('text', tr, start, dur, { name: content, ...extra }, props);
    Object.assign(c.text, { content }, style);
    return c;
  };

  clip('audio', 'Music', 0, 13, { assetId: ids.beat, name: 'beat.wav' });
  // 1: blur-in, sneaky slide-in with motion blur and hard shadow, sticker.
  img('Background', ids.room, 0, 2.4, { scale: keys([0, 1.02], [2.4, 1.14]) }, { effects: [fx('blur', { radius: keys([0, 40, 'ease out'], [0.5, 0]) })], tout: { type: 'flash white', dur: 0.3 } });
  img('Hero', ids.hero, 0, 2.4, { x: 210, y: 130, scale: keys([0, 1], [2.4, 1.07]) }, { effects: [fx('blur', { radius: keys([0, 30, 'ease out'], [0.5, 0]) })], tout: { type: 'flash white', dur: 0.3 } });
  img('Props', ids.scare, 1.3, 1.1, { x: keys([0, -800, 'back out'], [0.35, -300]), y: 110 }, { motionBlur: 1.5, effects: [fx('shadow', { distance: 34, softness: 1, angle: 180, opacity: 1 })], tout: { type: 'flash white', dur: 0.3 } });
  title('Stickers', 1.65, 0.75, '👀', { size: 150, strokeWidth: 0 }, { x: 195, y: -130, scale: keys([0, 0, 'elastic'], [0.45, 1]) }, { tout: { type: 'flash white', dur: 0.3 } });
  // 2: flash into a chroma-keyed cutout scene.
  img('Background', ids.sky, 2.4, 2.0, {}, { tin: { type: 'flash white', dur: 0.3 }, tout: { type: 'flash white', dur: 0.2 } });
  img('Hero', ids.green, 2.4, 2.0, { x: 180, y: 180, scale: keys([0, 0.55], [2, 0.62]) }, { effects: [fx('chroma'), fx('shadow', { distance: 16, softness: 8, opacity: 0.6 })], tin: { type: 'flash white', dur: 0.3 } });
  img('Props', ids.scare, 2.4, 2.0, { x: keys([0, -310], [1.6, -290, 'sharp in'], [2, -760]), y: 150, scale: 0.85 }, { motionBlur: 1, effects: [fx('shadow', { distance: 30, softness: 0, angle: 180, opacity: 1 })], tin: { type: 'flash white', dur: 0.3 } });
  // 3: tall words BEHIND the subject, then words that drop and tumble in front.
  img('Background', ids.room, 4.4, 2.6, { scale: 1.08 }, { tin: { type: 'luma fade', dur: 0.45 } });
  img('Hero', ids.hero, 4.4, 2.6, { y: 120, scale: keys([0, 0.95], [2.6, 1.05]) }, { effects: [fx('shadow', { distance: 18, softness: 18 })], tin: { type: 'luma fade', dur: 0.45 } });
  title('Text behind', 4.9, 2.1, 'NOT TODAY', { size: 230, color: '#ee0b0b', strokeWidth: 0, anim: 'word by word', stagger: 0.45 }, { scaleY: 3.7, scaleX: 0.98 });
  title('Captions', 5.9, 1.1, 'RUN NOW', { size: 190, strokeWidth: 6, anim: 'drop spin', animDur: 0.35, stagger: 0.18 }, { y: 30 }, { motionBlur: 1, tout: { type: 'flash white', dur: 0.15 } });
  // 4: close-up, handheld shake, spin out, word-by-word caption.
  img('Hero', ids.hero, 7.0, 2.2, { y: 330, scale: keys([0, 1.9, 'sharp out'], [0.5, 1.65], [2.2, 1.8]), rotation: keys([0, -5], [2.2, 4]) }, { shake: 7, tin: { type: 'flash white', dur: 0.3 }, tout: { type: 'spin', dur: 0.35 }, motionBlur: 0.8 });
  clip('solid', 'Background', 7.0, 2.2, { shape: { kind: 'rect', color: '#56493f', color2: '#1d1815', w: 1080, h: 1080, radius: 0 } });
  title('Captions', 7.3, 1.9, 'EVERY LAYER MOVES ON ITS OWN', { size: 78, anim: 'word rise', stagger: 0.2, animDur: 0.2, strokeWidth: 7 }, { y: 440 });
  // 5: falling anvil with gravity and impact.
  img('Background', ids.room, 9.2, 3.8, { scale: keys([0.9, 1.04, 'hold'], [1.0, 1.16, 'sharp out'], [1.4, 1.04]) });
  img('Hero', ids.hero, 9.2, 1.8, { x: -300, y: 190, scale: 0.8, rotation: keys([0, 0], [1.0, 0, 'back out'], [1.4, -12]) });
  img('Props', ids.anvil, 9.6, 3.4, { x: 190, y: keys([0, -760, 'sharp in'], [0.55, 420, 'linear']) }, { motionBlur: 2, effects: [fx('shadow', { distance: 14, softness: 10 })] });
  title('Stickers', 10.2, 0.8, '💥', { size: 260, strokeWidth: 0 }, { x: 190, y: 340, scale: keys([0, 0.2, 'back out'], [0.25, 1]) }, { tout: { type: 'fade', dur: 0.3 } });
  // 6: mirrored replay through an adjustment layer.
  img('Hero', ids.hero, 11.0, 2.0, { x: keys([0, -700, 'sharp out'], [0.6, -220]), y: 150 }, { motionBlur: 1.5 });
  clip('adjustment', 'Adjust', 11.0, 2.0, { name: 'Mirror', effects: [fx('mirror'), fx('rgbsplit', { amount: keys([0, 40, 'sharp out'], [0.5, 0]) }), fx('vignette')], tout: { type: 'flash black', dur: 0.5 } });
  title('Watermark', 0, 13, 'CLIPPA', { size: 46, color: '#7fd6e8', strokeWidth: 0 }, { x: -430, y: 455, rotation: -12, opacity: 0.55 });
  return p;
}
