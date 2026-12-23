// The regression analysis and its controls. No DOM access.

import { stream } from './rng.js';
import { predictedAt, phaseSeries, fieldToPhase, REF_TE } from './sim.js';

export const SWAP_MIN_GAP = 30; // seconds
export const SWAP_BINS = 12; // per cycle, for heartbeat and for breathing

// ---------------------------------------------------------------- regression

const BLOCK = 8192; // work in chunks that fit in the processor cache

function dot(a, b, from, to) {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i] * b[i];
  return s;
}
function sum(a, from, to) {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i];
  return s;
}
function zeros(rows, columns) {
  return Array.from({ length: rows }, () => new Array(columns).fill(0));
}

// Inverse of a symmetric positive-definite matrix, or null if it is singular.
function invert(matrix) {
  const n = matrix.length;
  const a = matrix.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[pivot][c])) pivot = r;
    if (Math.abs(a[pivot][c]) <= 1e-10 * Math.abs(matrix[c][c])) return null;
    [a[c], a[pivot]] = [a[pivot], a[c]];
    const d = a[c][c];
    for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
    for (let r = 0; r < n; r++) {
      const f = a[r][c];
      if (r === c || f === 0) continue;
      for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j];
    }
  }
  return a.map((row) => row.slice(n));
}

// Adds samples from..to of the columns to the sums X'X. Row 0 is the intercept.
function addGram(xx, columns, from, to) {
  xx[0][0] += to - from;
  for (let i = 1; i <= columns.length; i++) {
    xx[0][i] += sum(columns[i - 1], from, to);
    xx[i][0] = xx[0][i];
    for (let j = i; j <= columns.length; j++) {
      xx[i][j] += dot(columns[i - 1], columns[j - 1], from, to);
      xx[j][i] = xx[i][j];
    }
  }
}

// Ordinary least squares with an intercept, for several outcomes that share the
// same regressors. Each is fitted to the first `end` samples for every value in
// `ends`. Returns fits[outcome][end] = { n, beta, se }, with the intercept first.
export function fitMany(columns, outcomes, ends = [outcomes[0].length]) {
  const k = columns.length + 1;
  const xx = zeros(k, k);
  const xy = zeros(outcomes.length, k);
  const yy = new Array(outcomes.length).fill(0);
  const fits = outcomes.map(() => []);
  let done = 0;
  for (const end of ends) {
    while (done < end) {
      const to = Math.min(end, done + BLOCK);
      addGram(xx, columns, done, to);
      outcomes.forEach((y, o) => {
        yy[o] += dot(y, y, done, to);
        xy[o][0] += sum(y, done, to);
        for (let i = 1; i < k; i++) xy[o][i] += dot(columns[i - 1], y, done, to);
      });
      done = to;
    }
    const inverse = end > k ? invert(xx) : null;
    outcomes.forEach((_, o) => {
      if (!inverse) {
        fits[o].push({ n: end, beta: null, se: null });
        return;
      }
      const beta = inverse.map((row) => row.reduce((s, v, j) => s + v * xy[o][j], 0));
      const rss = Math.max(0, yy[o] - beta.reduce((s, b, i) => s + b * xy[o][i], 0));
      const variance = rss / (end - k);
      fits[o].push({ n: end, beta, se: inverse.map((row, i) => Math.sqrt(variance * row[i])) });
    });
  }
  return fits;
}

export function ols(columns, y) {
  return fitMany(columns, [y])[0][0];
}

function slopeOf(fit, index = 1) {
  return fit.beta ? { slope: fit.beta[index], se: fit.se[index] } : { slope: NaN, se: NaN };
}

// ---------------------------------------------------------------- nuisance

// RETROICOR-style regressors: cosine and sine of the recorded cardiac and
// respiratory phase and of twice each phase.
export function retroicor(cardiac, resp) {
  const columns = [];
  for (const phase of [cardiac, resp]) {
    for (const order of [1, 2]) {
      const c = new Float32Array(phase.length);
      const s = new Float32Array(phase.length);
      for (let i = 0; i < phase.length; i++) {
        const a = 2 * Math.PI * order * phase[i];
        c[i] = Math.cos(a);
        s[i] = Math.sin(a);
      }
      columns.push(c, s);
    }
  }
  return columns;
}

export function nuisanceFor(sim) {
  return sim.params.nuisance ? retroicor(sim.cardiac, sim.resp) : [];
}

// ---------------------------------------------------------------- swapped EEG

// For each sample, the index of a random other sample that is at least 30 s away
// and falls in the same heartbeat bin and the same breathing bin, or -1.
export function swapIndex(sim) {
  const { times, cardiac, resp } = sim;
  const n = times.length;
  const rand = stream(sim.params.seed, 'swap');
  const nBins = SWAP_BINS * SWAP_BINS;
  const bin = new Uint16Array(n);
  const offsets = new Uint32Array(nBins + 1);
  for (let i = 0; i < n; i++) {
    bin[i] = ((cardiac[i] * SWAP_BINS) | 0) * SWAP_BINS + ((resp[i] * SWAP_BINS) | 0);
    offsets[bin[i] + 1]++;
  }
  for (let b = 0; b < nBins; b++) offsets[b + 1] += offsets[b];
  const fill = offsets.slice();
  const members = new Uint32Array(n);
  for (let i = 0; i < n; i++) members[fill[bin[i]]++] = i;

  const partner = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const from = offsets[bin[i]];
    const size = offsets[bin[i] + 1] - from;
    for (let attempt = 0; attempt < 100; attempt++) {
      const j = members[from + ((rand() * size) | 0)];
      if (Math.abs(times[j] - times[i]) >= SWAP_MIN_GAP) {
        partner[i] = j;
        break;
      }
    }
  }
  return partner;
}

// The main regression again, with every EEG value replaced by its swap partner.
// Samples with no partner (possible only in very short scans) are left out.
export function swappedFit(sim, nuisance, partner = swapIndex(sim)) {
  let matched = 0;
  for (let i = 0; i < partner.length; i++) if (partner[i] >= 0) matched++;
  const keep = new Uint32Array(matched);
  for (let i = 0, m = 0; i < partner.length; i++) if (partner[i] >= 0) keep[m++] = i;
  const swapped = new Float32Array(matched);
  for (let m = 0; m < matched; m++) swapped[m] = sim.predicted[partner[keep[m]]];
  const pick = (a) => {
    if (matched === a.length) return a;
    const out = new Float32Array(matched);
    for (let m = 0; m < matched; m++) out[m] = a[keep[m]];
    return out;
  };
  const fit = ols([swapped, ...nuisance.map(pick)], pick(sim.phase));
  return { ...slopeOf(fit), unmatched: partner.length - matched };
}

// ---------------------------------------------------------------- half-waves

// One slope for the negative half-waves and one for the positive half-waves.
export function halfWaves(sim, nuisance) {
  const n = sim.predicted.length;
  const negative = new Float32Array(n);
  const positive = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = sim.predicted[i];
    if (v < 0) negative[i] = v;
    else positive[i] = v;
  }
  const fit = ols([negative, positive, ...nuisance], sim.phase);
  return { negative: slopeOf(fit, 1), positive: slopeOf(fit, 2) };
}

// ---------------------------------------------------------------- lag scan

// Steps of 0.1 s near zero, where the peak is narrow, and 0.25 s elsewhere.
export function lagValues(from = -5, to = 10) {
  const lags = [];
  for (let ms = from * 1000; ms <= to * 1000; ms += ms >= -1000 && ms < 2000 ? 100 : 250) {
    lags.push(ms / 1000);
  }
  return lags;
}

// Slope against lag, one lag at a time. A positive lag means that phase FOLLOWS
// the predicted field. Nuisance terms are projected out, which gives the same
// slope and error as refitting the full model at each lag.
export function* lagScan(sim, nuisance, lags = lagValues()) {
  const { world, times, phase: y } = sim;
  const n = y.length;
  const k = nuisance.length + 1;
  const nn = zeros(k, k);
  const ny = new Array(k).fill(0);
  let yy = 0;
  for (let from = 0; from < n; from += BLOCK) {
    const to = Math.min(n, from + BLOCK);
    addGram(nn, nuisance, from, to);
    yy += dot(y, y, from, to);
    ny[0] += sum(y, from, to);
    for (let i = 1; i < k; i++) ny[i] += dot(nuisance[i - 1], y, from, to);
  }
  const inverse = invert(nn);
  const inner = (a, b) => {
    let s = 0;
    for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) s += a[i] * inverse[i][j] * b[j];
    return s;
  };
  if (inverse) yy -= inner(ny, ny);

  const x = new Float32Array(n);
  for (const lag of lags) {
    if (!inverse) {
      yield { lag, slope: NaN, se: NaN };
      continue;
    }
    predictedAt(world, times, lag, x);
    const nx = new Array(k).fill(0);
    let xx = 0;
    let xy = 0;
    for (let from = 0; from < n; from += BLOCK) {
      const to = Math.min(n, from + BLOCK);
      xx += dot(x, x, from, to);
      xy += dot(x, y, from, to);
      nx[0] += sum(x, from, to);
      for (let i = 1; i < k; i++) nx[i] += dot(nuisance[i - 1], x, from, to);
    }
    xx -= inner(nx, nx);
    xy -= inner(nx, ny);
    const slope = xy / xx;
    const se = Math.sqrt(Math.max(0, yy - slope * xy) / (n - k - 1) / xx);
    yield { lag, slope, se };
  }
}

// ---------------------------------------------------------------- echo times

// Weighted straight line through the echo times: shift = intercept + perMs * TE.
// Field effects show up in perMs, and flow-like effects in the intercept.
export function weightedLine(points) {
  let w = 0, wx = 0, wy = 0, wxx = 0, wxy = 0;
  for (const { te, shift, se } of points) {
    const v = 1 / (se * se);
    w += v;
    wx += v * te;
    wy += v * shift;
    wxx += v * te * te;
    wxy += v * te * shift;
  }
  const d = w * wxx - wx * wx;
  if (!(d > 1e-12 * w * wxx)) return null;
  return {
    intercept: (wxx * wy - wx * wxy) / d,
    interceptSe: Math.sqrt(wxx / d),
    perMs: (w * wxy - wx * wy) / d,
    perMsSe: Math.sqrt(w / d),
  };
}

// ---------------------------------------------------------------- everything

// All results except the lag scan, which takes longest.
export function mainResults(sim, nuisance = nuisanceFor(sim), steps = 24) {
  const p = sim.params;
  const n = sim.phase.length;
  const ends = Array.from({ length: steps }, (_, i) => Math.round((n * (i + 1)) / steps));
  // The echo-time panel stands for a second scan of the same night, with its own
  // noise. The last two fits are noise-free, which only a simulation can provide.
  const echoes = p.echoes.map((te, i) => phaseSeries(p, sim.signal, te, `echo-noise-${i}`));
  const outcomes = [sim.phase, sim.magnitude, sim.signal.field, sim.signal.flow, ...echoes];
  const [phase, magnitude, field, flow, ...echoFits] = fitMany(
    [sim.predicted, ...nuisance],
    outcomes,
    ends,
  );
  const last = (fits) => slopeOf(fits[steps - 1]);

  // Slope times the predicted phase at the peak field gives the shift in mrad.
  const unit = fieldToPhase(p.peakField, p.te);
  const points = p.echoes.map((te, i) => {
    const { slope, se } = last(echoFits[i]);
    return {
      te,
      shift: slope * unit,
      se: se * unit,
      field: (last(field).slope * unit * te) / REF_TE,
      flow: last(flow).slope * unit,
      predicted: fieldToPhase(p.peakField, te),
    };
  });

  const { count, detected } = sim.world.waves;
  return {
    phase: last(phase),
    magnitude: last(magnitude),
    swapped: swappedFit(sim, nuisance),
    half: halfWaves(sim, nuisance),
    // Fits to a handful of samples say nothing, so they are left out.
    hours: phase
      .filter((fit) => fit.n === n || fit.n >= 20 * (nuisance.length + 2))
      .map((fit) => ({ hours: (p.hours * fit.n) / n, ...slopeOf(fit) })),
    echo: { points, line: weightedLine(points) },
    samples: n,
    waves: count,
    detected: detected.filter(Boolean).length,
  };
}

export function analyze(sim) {
  const nuisance = nuisanceFor(sim);
  return { ...mainResults(sim, nuisance), lags: [...lagScan(sim, nuisance)] };
}
