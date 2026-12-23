import test from 'node:test';
import assert from 'node:assert/strict';
import { makeClip, equalPoints, gridPoints, cleanPoints, pointsToRanges, hitTimes, snapTo } from '../js/audio-utils.js';

const close = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('equalPoints splits a range into equal pieces', () => {
  const p = equalPoints(2, 10, 4);
  assert.deepEqual(p, [2, 4, 6, 8]);
  assert.equal(equalPoints(0, 1, 0).length, 1);
  assert.equal(equalPoints(0, 1, 500).length, 64);
});

test('gridPoints puts a chop on every beat or bar at the tempo', () => {
  // 120 BPM: a beat is 0.5 s, a bar is 2 s
  assert.deepEqual(gridPoints(0, 8, 120, 4), [0, 2, 4, 6]);
  assert.deepEqual(gridPoints(1, 3, 120, 1), [1, 1.5, 2, 2.5]);
  // a scrap shorter than a quarter step at the end is dropped
  assert.deepEqual(gridPoints(0, 4.2, 120, 4), [0, 2]);
  assert.equal(gridPoints(0, 1000, 120, 0.5, 16).length, 16);
});

test('cleanPoints sorts, drops out-of-range and too-close points, starts at from', () => {
  assert.deepEqual(cleanPoints([5, 1, 3, 3.004, 12, -1], 0, 10), [0, 1, 3, 5]);
  assert.deepEqual(cleanPoints([], 2, 4), [2]);
});

test('pointsToRanges turns chop lines into back-to-back pieces, at most 16', () => {
  assert.deepEqual(pointsToRanges([1, 3], 0, 4), [[0, 1], [1, 3], [3, 4]]);
  const many = Array.from({ length: 30 }, (_, i) => i + 1);
  const r = pointsToRanges(many, 0, 40);
  assert.equal(r.length, 16);
  assert.ok(close(r[15][1], 16));
});

test('hitTimes finds every drum hit, and snapTo pulls a line onto the nearest one', () => {
  const rate = 22050, n = rate * 2;
  const ch = new Float32Array(n);
  const hits = [0.25, 0.75, 1.25, 1.75];
  for (const h of hits) { const at = Math.round(h * rate); for (let i = 0; i < 800; i++) ch[at + i] = (1 - i / 800) * (i % 2 ? 0.8 : -0.8); }
  const found = hitTimes(makeClip([ch], rate));
  for (const h of hits) assert.ok(found.some((t) => Math.abs(t - h) < 0.03), `hit at ${h}`);
  assert.ok(Math.abs(snapTo(0.77, found) - 0.75) < 0.03);
  assert.equal(snapTo(1.0, found), 1.0); // nothing near: stays put
});
