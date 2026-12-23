import test from 'node:test';
import assert from 'node:assert/strict';
import { LOW_NOISE, peakLag, run, runAll, show, withinSe } from './helpers.js';

test('preset A: swapped EEG and magnitude are within 3 SE of zero', () => {
  for (const extra of [LOW_NOISE, {}]) {
    const r = run('A', extra);
    assert.ok(withinSe(r.swapped, 0), show(r.swapped));
    assert.ok(withinSe(r.magnitude, 0), show(r.magnitude));
  }
});

test('preset A: the lag scan peaks at zero', () => {
  assert.equal(peakLag(runAll('A').lags), 0);
});

test('preset B: the slope survives the swap without nuisance regression', () => {
  const r = run('B');
  assert.ok(r.phase.slope > 10 * r.phase.se, show(r.phase));
  const ratio = r.swapped.slope / r.phase.slope;
  assert.ok(ratio > 0.85 && ratio < 1.15, `${show(r.swapped)} from ${show(r.phase)}`);
});

test('preset B: nuisance regression removes the slope', () => {
  const r = run('B', { ...LOW_NOISE, nuisance: true });
  assert.ok(withinSe(r.phase, 0), show(r.phase));
  assert.ok(withinSe(r.swapped, 0), show(r.swapped));
});

// The swap cannot catch this artifact: it passes exactly as a real effect does.
test('preset C: a clear slope drops to zero after the swap, just as in A', () => {
  const r = run('C');
  assert.ok(r.phase.slope > 10 * r.phase.se, show(r.phase));
  assert.ok(withinSe(r.swapped, 0), show(r.swapped));
});

test('preset C: the lag scan peaks near the delay of the artifact', () => {
  for (const lockedDelay of [0.1, 0.4, 1.5, 4]) {
    const lag = peakLag(runAll('C', { ...LOW_NOISE, lockedDelay }).lags);
    assert.ok(Math.abs(lag - lockedDelay) <= 0.1, `${lag} for ${lockedDelay}`);
  }
});

test('preset C: magnitude catches the artifact only if it changes brightness', () => {
  const visible = run('C').magnitude;
  assert.ok(visible.slope > 10 * visible.se, show(visible));
  const hidden = run('C', { ...LOW_NOISE, lockedMag: 0 }).magnitude;
  assert.ok(withinSe(hidden, 0), show(hidden));
});

test('preset D: the slope mixes real effect and artifacts, yet passes the swap', () => {
  const r = run('D');
  assert.ok(r.phase.slope > 0.67 + 10 * r.phase.se, show(r.phase));
  assert.ok(withinSe(r.swapped, 0), show(r.swapped));
});

test('the same seed and settings give identical results', () => {
  const extra = { hours: 0.5, jitter: 5 };
  assert.deepEqual(runAll('D', extra), runAll('D', extra));
  assert.notEqual(run('D', extra).phase.slope, run('D', { ...extra, seed: 234 }).phase.slope);
});
