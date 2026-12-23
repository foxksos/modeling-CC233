import test from 'node:test';
import assert from 'node:assert/strict';
import { gaussian, stream } from '../js/rng.js';
import { DEFAULTS, simulate, presetParams, fieldToPhase, REF_TE } from '../js/sim.js';
import {
  SWAP_BINS, SWAP_MIN_GAP, fitMany, lagScan, nuisanceFor, ols, swapIndex,
} from '../js/analysis.js';
import { LOW_NOISE, run, show, withinSe } from './helpers.js';

test('least squares recovers known coefficients within 3 SE', () => {
  const g = gaussian(stream(7, 'ols'));
  const n = 20000;
  const x = Float32Array.from({ length: n }, g);
  const other = x.map((v) => 0.5 * v + g());
  const y = x.map((v, i) => 2 + 0.67 * v - 1.5 * other[i] + 3 * g());
  const fit = ols([x, other], y);
  [2, 0.67, -1.5].forEach((expected, i) => {
    assert.ok(Math.abs(fit.beta[i] - expected) < 3 * fit.se[i], `coefficient ${i}`);
  });
});

test('fitting part of the data equals fitting that part on its own', () => {
  const g = gaussian(stream(8, 'ols'));
  const x = Float32Array.from({ length: 30000 }, g);
  const y = x.map((v) => v + g());
  const [[part]] = fitMany([x], [y], [12345, 30000]);
  const alone = ols([x.slice(0, 12345)], y.slice(0, 12345));
  assert.ok(Math.abs(part.beta[1] - alone.beta[1]) < 1e-10);
  assert.ok(Math.abs(part.se[1] - alone.se[1]) < 1e-10);
});

test('the analysis recovers the chosen gain within 3 SE', () => {
  for (const trueGain of [0, 0.67, 1.2]) {
    const { phase } = run('A', { ...LOW_NOISE, trueGain });
    assert.ok(withinSe(phase, trueGain), `${show(phase)} for ${trueGain}`);
  }
});

test('the two half-waves each recover the chosen gain', () => {
  const { half } = run('A');
  assert.ok(withinSe(half.negative, 0.67), show(half.negative));
  assert.ok(withinSe(half.positive, 0.67), show(half.positive));
});

test('stated errors match the real scatter of the slope across seeds', () => {
  const z = { phase: [], magnitude: [], swapped: [] };
  for (let seed = 1; seed <= 150; seed++) {
    const r = run('A', { hours: 0.25, seed });
    z.phase.push((r.phase.slope - 0.67) / r.phase.se);
    z.magnitude.push(r.magnitude.slope / r.magnitude.se);
    z.swapped.push(r.swapped.slope / r.swapped.se);
  }
  for (const [name, values] of Object.entries(z)) {
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    const sd = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length);
    assert.ok(Math.abs(mean) < 0.3, `${name} mean ${mean}`);
    assert.ok(sd > 0.8 && sd < 1.2, `${name} sd ${sd}`);
  }
});

test('the error halves with four times the hours', () => {
  const short = run('A', { hours: 2 }).phase.se;
  const long = run('A', { hours: 8 }).phase.se;
  assert.ok(Math.abs(long / short - 0.5) < 0.05, `ratio ${long / short}`);
});

test('default noise gives an error of 0.1 to 0.2 at 39 hours', () => {
  const { phase } = run('A', {});
  assert.ok(phase.se > 0.1 && phase.se < 0.2, show(phase));
});

test('swap partners are 30 s away in the same heartbeat and breathing bins', () => {
  const sim = simulate(presetParams('B', { hours: 0.5 }));
  const partner = swapIndex(sim);
  const bin = (v) => Math.floor(v * SWAP_BINS);
  partner.forEach((j, i) => {
    assert.ok(j >= 0);
    assert.ok(Math.abs(sim.times[j] - sim.times[i]) >= SWAP_MIN_GAP);
    assert.equal(bin(sim.cardiac[j]), bin(sim.cardiac[i]));
    assert.equal(bin(sim.resp[j]), bin(sim.resp[i]));
  });
});

test('the lag scan at zero lag equals the main regression', () => {
  const sim = simulate(presetParams('D', { hours: 0.5 }));
  const nuisance = nuisanceFor(sim);
  const [zero] = lagScan(sim, nuisance, [0]);
  const fit = ols([sim.predicted, ...nuisance], sim.phase);
  assert.ok(Math.abs(zero.slope - fit.beta[1]) < 1e-9);
  assert.ok(Math.abs(zero.se - fit.se[1]) < 1e-9);
});

test('field-induced phase scales with echo time and the flow term does not', () => {
  const { echo } = run('A', { ...LOW_NOISE, flow: true });
  const [a, b, c] = echo.points;
  assert.ok(Math.abs(b.field / a.field - 36 / 15) < 1e-9);
  assert.ok(Math.abs(c.field / a.field - 60 / 15) < 1e-9);
  assert.equal(a.flow, b.flow);
  assert.equal(a.flow, c.flow);
  assert.ok(a.flow > 0.1);
  // The noisy points alone also separate the two: growth is field, offset is flow.
  const { line } = echo;
  const field = (0.67 * fieldToPhase(DEFAULTS.peakField, REF_TE)) / REF_TE;
  assert.ok(Math.abs(line.perMs - field) < 3 * line.perMsSe);
  assert.ok(Math.abs(line.intercept - a.flow) < 3 * line.interceptSe);
});

test('without a flow term the line through the echo times starts at zero', () => {
  const { line } = run('A').echo;
  assert.ok(Math.abs(line.intercept) < 3 * line.interceptSe);
});
