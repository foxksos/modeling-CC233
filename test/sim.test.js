import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULTS, EDGE, N_SLICES, SLICE_GAP, TR,
  cyclePhaseAt, fieldToPhase, makeSlowWaves, sampleTimes, simulate, sliceOrder, slowWaveAt,
  presetParams, traceWindow,
} from '../js/sim.js';

test('field converts to phase as 2 pi * 42.577 MHz/T * field * echo time', () => {
  assert.ok(Math.abs(fieldToPhase(100, 36) - 0.96307) < 1e-4); // mrad
  assert.ok(Math.abs(fieldToPhase(200, 36) / fieldToPhase(100, 36) - 2) < 1e-12);
  assert.ok(Math.abs(fieldToPhase(100, 72) / fieldToPhase(100, 36) - 2) < 1e-12);
});

test('slices are acquired 2, 4, ..., 50, 1, 3, ..., 49', () => {
  const order = sliceOrder();
  assert.equal(order.length, N_SLICES);
  assert.deepEqual(order.slice(0, 3), [2, 4, 6]);
  assert.deepEqual(order.slice(24, 27), [50, 1, 3]);
  assert.equal(order[49], 49);
});

test('each sample is taken when its slice is acquired', () => {
  const all = sampleTimes({ ...DEFAULTS, hours: 1 });
  assert.equal(all.length, 1200 * 50);
  assert.equal(all[0], 0);
  assert.ok(Math.abs(all[49] - 49 * SLICE_GAP) < 1e-9);
  assert.equal(all[50], TR);
  // Slice 1 is the 26th slice acquired, 1.5 s into each volume.
  const one = sampleTimes({ ...DEFAULTS, hours: 1, sliceFrom: 1, sliceTo: 1 });
  assert.equal(one.length, 1200);
  assert.ok(Math.abs(one[0] - 25 * SLICE_GAP) < 1e-9);
});

test('slow waves never overlap, stay in range and occur at the chosen rate', () => {
  for (const rate of [2, 10, 20]) {
    const p = { ...DEFAULTS, hours: 20, rate };
    const w = makeSlowWaves(p);
    for (let k = 0; k < w.count; k++) {
      if (k) assert.ok(w.start[k] >= w.start[k - 1] + w.duration[k - 1]);
      const peakToPeak = w.negative[k] + w.positive[k];
      assert.ok(w.duration[k] >= 0.5 && w.duration[k] <= 2);
      assert.ok(peakToPeak >= 75 && peakToPeak <= 250);
      if (w.detected[k]) assert.ok(w.negative[k] > 80 && peakToPeak >= 140);
    }
    const perMinute = w.count / ((p.hours * 3600 + 2 * EDGE) / 60);
    assert.ok(Math.abs(perMinute / rate - 1) < 0.06, `${perMinute} for ${rate}`);
  }
});

test('a slow wave goes down first, then up, and a delay moves it later', () => {
  const wave = { start: [10], duration: [1], negative: [100], positive: [60], count: 1 };
  const times = Float64Array.from([9.9, 10.25, 10.75, 11.1]);
  const [before, down, up, after] = slowWaveAt(wave, times);
  assert.equal(before, 0);
  assert.ok(Math.abs(down + 100) < 1e-4);
  assert.ok(Math.abs(up - 60) < 1e-4);
  assert.equal(after, 0);
  assert.ok(Math.abs(slowWaveAt(wave, times.map((t) => t + 2), 2)[1] + 100) < 1e-4);
});

test('cycle position runs from 0 to 1 and never reaches 1', () => {
  const onsets = Float64Array.from([0, 1, 3]);
  const times = Float64Array.from([0, 0.5, 1 - 1e-12, 1, 2]);
  assert.deepEqual([...cyclePhaseAt(onsets, times)], [0, 0.5, 0, 0, 0.5]);
});

test('no sample is ever undefined or infinite, even with every option on', () => {
  const p = presetParams('D', { hours: 1, jitter: 20, heartVar: 30, breathVar: 40 });
  const sim = simulate(p);
  for (const name of ['predicted', 'phase', 'magnitude', 'cardiac', 'resp']) {
    assert.ok(sim[name].every(Number.isFinite), name);
  }
});

test('magnitude never contains the neuronal field', () => {
  const sim = simulate(presetParams('A', { hours: 0.5, trueGain: 1.5 }));
  assert.ok(sim.signal.mag.every((v) => v === 0));
});

test('the example trace shows the same samples as the analysis', () => {
  const sim = simulate(presetParams('D', { hours: 0.5 }));
  const trace = traceWindow(sim, 600);
  const first = sim.times.findIndex((t) => t >= 600);
  assert.equal(trace.sampleTimes[0], sim.times[first] - 600);
  assert.equal(trace.samples[0], sim.phase[first]);
  assert.equal(trace.samples.length, 500);
});
