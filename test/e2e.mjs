import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { resolve } from 'node:path';
import { writeFile } from 'node:fs/promises';

const [out, video] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.text().includes('GPU stall due to ReadPixels') && errors.push(m.text()));
page.on('dialog', (d) => d.accept());
await page.goto('file://' + resolve('dist/clippa.html'));
await page.waitForFunction(() => window.clippa?.ready);
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${extra}`); if (!ok) process.exitCode = 1; };
const state = (fn, arg) => page.evaluate(fn, arg);
const settle = () => page.waitForTimeout(400);

await page.click('text=Demo edit');
await page.waitForFunction(() => window.clippa.project.clips.length > 10);
check('demo loads', true, `${await state(() => clippa.project.clips.length)} clips`);
for (const t of [0.15, 2.1, 3.3, 6.45, 8.4, 9.9, 11.8]) {
  await state((t) => clippa.seek(t), t);
  await settle();
  await page.locator('#preview').screenshot({ path: `${out}/t${t}.png` });
}
await state(() => { clippa.sel = [clippa.project.clips.find((c) => c.name === 'scarecrow.png').id]; clippa.seek(1.9); clippa.refresh(); });
await settle();
await page.screenshot({ path: `${out}/ui.png` });

// orientation: an image with a red top and blue bottom must come out the same way up
const px = await state(async () => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); g.fillStyle = '#f00'; g.fillRect(0, 0, 64, 32); g.fillStyle = '#00f'; g.fillRect(0, 32, 64, 32);
  const blob = await new Promise((r) => c.toBlob(r));
  const a = await clippa.media.add(blob, 'orient.png', 'orient');
  const p = structuredClone(clippa.project);
  p.clips = [{ ...structuredClone(p.clips.find((k) => k.type === 'image')), assetId: a.id, start: 0, dur: 1, fit: 'stretch', effects: [], motionBlur: 0, shake: 0, tin: { type: 'none', dur: 0 }, tout: { type: 'none', dur: 0 }, props: { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1, anchorX: 0.5, anchorY: 0.5, volume: 1 } }];
  p.clips[0].trackId = p.tracks[0].id;
  const cv = document.querySelector('#preview');
  clippa.renderer.render(p, 0);
  const read = document.createElement('canvas'); read.width = cv.width; read.height = cv.height;
  const r = read.getContext('2d', { willReadFrequently: true }); r.drawImage(cv, 0, 0);
  const at = (y) => [...r.getImageData(cv.width / 2, y, 1, 1).data].slice(0, 3);
  const out = [at(cv.height * 0.25), at(cv.height * 0.75)];
  clippa.media.assets.delete(a.id);
  clippa.requestRender();
  return out;
});
check('layers render the right way up', px[0][0] > 200 && px[0][2] < 50 && px[1][2] > 200 && px[1][0] < 50, JSON.stringify(px));

// playback
await state(() => clippa.seek(0));
await page.click('#transport button.primary');
await page.waitForFunction(() => clippa.time > 1, null, { timeout: 20000 }).catch(() => {});
const played = await state(() => clippa.time);
await page.click('#transport button.primary');
check('playback advances', played > 0.6, played.toFixed(2));

// edit commands
const count = () => state(() => clippa.project.clips.length);
const before = await count();
await state(() => { clippa.sel = [clippa.project.clips.find((c) => c.assetId && c.type === 'audio').id]; clippa.seek(5); clippa.refresh(); });
await page.keyboard.press('s');
check('split', (await count()) === before + 1);
await page.keyboard.press('Control+z');
check('undo', (await count()) === before);
await page.keyboard.press('Control+y');
check('redo', (await count()) === before + 1);
await page.keyboard.press('Control+z');
await page.click('text=Auto beats');
check('auto beats', (await state(() => clippa.project.markers.length)) > 15, await state(() => clippa.project.markers.length));
const clip = page.locator('.clip.image').first();
const box = await clip.boundingBox();
const startBefore = await state((id) => clippa.project.clips.find((c) => c.id === id).dur, await clip.getAttribute('data-id'));
const id = await clip.getAttribute('data-id');
await page.mouse.move(box.x + box.width - 3, box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + box.width - 40, box.y + box.height / 2, { steps: 5 });
await page.mouse.up();
check('trim by dragging', (await state((id) => clippa.project.clips.find((c) => c.id === id).dur, id)) < startBefore);

// cutout: trace a polygon on the preview
await state(() => { clippa.seek(5.5); clippa.sel = [clippa.project.clips.find((c) => c.name === 'hero.png' && c.start === 4.4).id]; clippa.refresh(); });
await page.click('text=Lift subject to new layer');
const pv = await page.locator('#gizmo').boundingBox();
const at = (u, v) => [pv.x + u * pv.width, pv.y + v * pv.height];
for (const p of [[0.35, 0.3], [0.65, 0.3], [0.65, 0.95], [0.35, 0.95]]) await page.mouse.click(...at(...p));
await page.keyboard.press('Enter');
await settle();
check('cutout path saved', (await state(() => clippa.project.clips.find((c) => c.id === clippa.sel[0]).cutout?.path[0].pts.length)) === 4);
await page.screenshot({ path: `${out}/cutout.png` });

// every effect and transition compiles and renders
const fxErrors = await state(async () => {
  const { project, renderer } = clippa;
  const c = project.clips.find((k) => k.name === 'hero.png' && k.start === 4.4);
  const keep = structuredClone(c);
  const select = [...document.querySelectorAll('#inspector select')];
  clippa.sel = [c.id]; clippa.refresh();
  const add = [...document.querySelectorAll('#inspector select')].find((s) => s.options[0].textContent.startsWith('+ Add'));
  const names = [...add.options].slice(1).map((o) => o.value);
  const bad = [];
  for (const n of names) {
    const s = [...document.querySelectorAll('#inspector select')].find((s) => s.options[0].textContent.startsWith('+ Add'));
    s.value = n; s.dispatchEvent(new Event('change'));
  }
  try { renderer.render(clippa.project, 5.5); } catch (e) { bad.push(e.message); }
  const live = clippa.project.clips.find((k) => k.id === c.id);
  for (const t of ['fade', 'flash white', 'flash black', 'blur', 'zoom', 'zoom blur', 'luma fade', 'wipe', 'slide left', 'slide up', 'spin', 'glitch']) {
    live.tin = { type: t, dur: 1 };
    try { renderer.render(clippa.project, 4.6); } catch (e) { bad.push(t + ': ' + e.message); }
  }
  const count = live.effects.length;
  live.effects = keep.effects; live.tin = keep.tin;
  clippa.commit();
  return { bad, count, total: names.length };
});
check('all effects and transitions render', !fxErrors.bad.length && fxErrors.count >= fxErrors.total, JSON.stringify(fxErrors));

// persistence
await state(() => clippa.flush());
const saved = await count();
await page.reload();
await page.waitForFunction(() => window.clippa?.ready);
check('autosave restores after reload', (await count()) === saved && (await state(() => clippa.media.assets.size)) === 7, `clips ${await count()}/${saved} assets ${await state(() => clippa.media.assets.size)}`);
const [projectDl] = await Promise.all([page.waitForEvent('download'), page.click('#toolbar >> text=Save')]);
await projectDl.saveAs(`${out}/demo.clippa`);
await page.click('#toolbar >> text=New');
const chooser = page.waitForEvent('filechooser');
await page.click('#toolbar >> text=Open');
await (await chooser).setFiles(`${out}/demo.clippa`);
await page.waitForFunction((n) => clippa.project.clips.length === n, saved);
check('project file round trip', true);

const runExport = async (name) => {
  await page.click('#toolbar >> text=Export');
  const dl = page.waitForEvent('download', { timeout: 600000 });
  const t0 = Date.now();
  await page.click('#dialog button.primary');
  const d = await dl;
  const file = `${out}/${name}.${d.suggestedFilename().split('.').pop()}`;
  await d.saveAs(file);
  console.log(`exported ${file} in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  await page.click('#dialog >> text=Close');
};
await runExport('demo');

// real video import + export
await page.click('#toolbar >> text=New');
const pick = page.waitForEvent('filechooser');
await page.click('text=Import video, image, audio');
await (await pick).setFiles(video);
await page.waitForFunction(() => clippa.project.clips.length === 1, null, { timeout: 60000 });
check('video import', true, JSON.stringify(await state(() => { const a = [...clippa.media.assets.values()].pop(); return { d: a.duration, w: a.width, audio: !!a.audio }; })));
await state(() => { const c = clippa.project.clips[0]; c.speed = 2; c.dur = 1.4; clippa.commit(); });
await runExport('video');
await state(() => { clippa.sel = []; clippa.refresh(); });
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/phone.png` });

check('no console errors', !errors.length, errors.slice(0, 5).join(' | '));
await writeFile(`${out}/errors.txt`, errors.join('\n'));
await browser.close();
