import { test } from 'node:test';
import assert from 'node:assert/strict';
import { valueAt, setValue, toggleKey, bezierEase, ease, EASES, SPECIAL_EASES } from '../src/anim.js';
import { newProject, newClip, splitClip, removeClips, sourceTime, History } from '../src/model.js';

test('keyframes interpolate, add and remove', () => {
  const p = { k: [{ t: 0, v: 0, e: 'linear' }, { t: 2, v: 10, e: 'linear' }] };
  assert.equal(valueAt(p, 1), 5);
  assert.equal(valueAt(p, -1), 0);
  assert.equal(valueAt(p, 9), 10);
  assert.equal(setValue(p, 1, 8).k.length, 3);
  assert.equal(setValue(3, 1, 8), 8);
  assert.equal(toggleKey(toggleKey(4, 1), 1), 4);
});

test('every easing starts at 0 and ends at 1', () => {
  for (const e of [...Object.keys(EASES), ...SPECIAL_EASES]) {
    assert.ok(Math.abs(ease(e, 0)) < 1e-6, e);
    assert.ok(Math.abs(ease(e, 1) - 1) < 1e-6, e);
  }
  assert.ok(Math.abs(bezierEase([0, 0, 1, 1], 0.3) - 0.3) < 1e-4);
});

test('split keeps source time and animation continuous', () => {
  for (const reverse of [false, true]) {
    const p = newProject();
    const c = newClip('video', p.tracks[0].id, 1, 4, { in: 2, speed: 2, reverse });
    c.props.x = { k: [{ t: 0, v: 0, e: 'linear' }, { t: 4, v: 400, e: 'linear' }] };
    c.cutout = { path: [{ t: 0, pts: [[0, 0]] }] };
    p.clips.push(c);
    const before = sourceTime(c, 2, 100);
    const right = splitClip(p, c.id, 2.5);
    assert.equal(c.dur, 1.5);
    assert.equal(right.dur, 2.5);
    assert.ok(Math.abs(sourceTime(right, 0.5, 100) - before) < 1e-9);
    assert.equal(valueAt(right.props.x, 0.5), 200);
    assert.equal(valueAt(c.props.x, 1), 100);
    assert.equal(right.cutout.path[0].t, -1.5);
  }
});

test('ripple delete closes the gap; history undoes and redoes', () => {
  const p = newProject();
  const [a, b] = [0, 2].map((s) => newClip('text', p.tracks[0].id, s, 2));
  p.clips.push(a, b);
  const h = new History();
  h.reset(p);
  removeClips(p, [a.id], true);
  assert.equal(p.clips[0].start, 0);
  h.commit(p);
  assert.equal(h.undo().clips.length, 2);
  assert.equal(h.redo().clips.length, 1);
});
