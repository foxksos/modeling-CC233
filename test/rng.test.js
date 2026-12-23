import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, stream, gaussian } from '../js/rng.js';

test('mulberry32 repeats for the same seed and stays in [0, 1)', () => {
  const a = mulberry32(233);
  const b = mulberry32(233);
  for (let i = 0; i < 10000; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
});

test('named streams differ from each other and from other seeds', () => {
  const first = (seed, name) => stream(seed, name)();
  const values = [first(1, 'a'), first(1, 'b'), first(2, 'a'), first(2, 'b')];
  assert.equal(new Set(values).size, 4);
});

test('gaussian draws have mean 0 and standard deviation 1', () => {
  const g = gaussian(stream(1, 'g'));
  const n = 200000;
  let s = 0;
  let ss = 0;
  for (let i = 0; i < n; i++) {
    const v = g();
    s += v;
    ss += v * v;
  }
  assert.ok(Math.abs(s / n) < 0.01);
  assert.ok(Math.abs(Math.sqrt(ss / n) - 1) < 0.01);
});
