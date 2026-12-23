// Synthetic slow waves, physiology and MRI samples. No DOM access.
//
// Units: time in seconds, EEG in microvolts, field in picotesla, phase in
// milliradians (mrad). Magnitude is a fractional change in thousandths, which has
// the same noise level as phase in mrad when the image signal-to-noise is high.

import { stream, gaussian } from './rng.js';

export const GAMMA_HZ_PER_T = 42.577e6;
export const TR = 3;
export const N_SLICES = 50;
export const SLICE_GAP = 0.06;
export const REF_TE = 36; // ms
export const REF_UV = 100; // a "typical" slow wave: 100 uV negative peak
export const T2_STAR = 45; // ms, sets how phase noise grows with echo time
export const EDGE = 20; // seconds simulated beyond each end, for the lag scan

// Illustrative assumptions, not values from the conjecture page or a paper.
export const DEFAULTS = Object.freeze({
  seed: 233,
  hours: 4,
  rate: 10, // slow waves per minute
  peakField: 100, // pT at the region of interest, for a 100 uV slow wave
  trueGain: 0.67,
  te: REF_TE,
  noise: 60, // mrad per sample at 36 ms
  sliceFrom: 1,
  sliceTo: N_SLICES,

  physio: false, // heartbeat and breathing present in phase and magnitude
  heartRate: 60,
  heartVar: 8, // % beat-to-beat
  breathRate: 15,
  breathVar: 15, // % breath-to-breath
  cardiacPhase: 0.4, // mrad at 36 ms
  respPhase: 0.55,
  physioMag: 0.3, // magnitude effect relative to the phase effect

  shared: false, // heartbeat and breathing also leak into the EEG
  cardiacEeg: 30, // uV
  respEeg: 30,

  locked: false, // disturbance locked to the slow waves
  lockedAmp: 0.8, // mrad at 36 ms, for a 100 uV slow wave
  lockedDelay: 0.1,
  lockedMag: 1, // magnitude effect relative to the phase effect

  flow: false, // slow-wave-locked term that ignores echo time
  flowAmp: 0.5, // mrad at every echo time
  flowDelay: 0,

  nuisance: true, // RETROICOR regressors in the analysis
  jitter: 0, // % of a cycle, error in recorded heartbeat and breath times
  echoes: Object.freeze([15, 36, 60]),
});

export const PRESETS = Object.freeze({
  A: Object.freeze({}),
  B: Object.freeze({ trueGain: 0, physio: true, shared: true, nuisance: false }),
  C: Object.freeze({ trueGain: 0, locked: true }),
  D: Object.freeze({ physio: true, shared: true, locked: true, flow: true }),
});

export const PRESET_HOURS = 39;

export function presetParams(name, extra = {}) {
  return { ...DEFAULTS, hours: PRESET_HOURS, ...PRESETS[name], ...extra };
}

// phase (mrad) = 2 pi * 42.577 MHz/T * field * echo time
export function fieldToPhase(picotesla, teMs) {
  return 2 * Math.PI * GAMMA_HZ_PER_T * picotesla * 1e-12 * teMs * 1e-3 * 1e3;
}

// Slice numbers count from the bottom: 2, 4, ..., 50, 1, 3, ..., 49.
export function sliceOrder() {
  const order = [];
  for (let s = 2; s <= N_SLICES; s += 2) order.push(s);
  for (let s = 1; s <= N_SLICES; s += 2) order.push(s);
  return order;
}

// ---------------------------------------------------------------- slow waves

// Random events that never overlap. Each is one negative half-wave followed by
// one positive half-wave.
export function makeSlowWaves(p) {
  const rand = stream(p.seed, 'slow-waves');
  const end = p.hours * 3600 + EDGE;
  const meanDuration = Math.log(4) / 1.5; // mean of 1/f for f uniform on 0.5-2 Hz
  const meanGap = Math.max(0.05, 60 / p.rate - meanDuration);
  const start = [];
  const duration = [];
  const negative = [];
  const positive = [];
  const detected = [];
  let t = -EDGE;
  for (;;) {
    t += -Math.log(1 - rand()) * meanGap;
    if (t >= end) break;
    const d = 1 / (0.5 + 1.5 * rand());
    const peakToPeak = 75 + 175 * rand();
    const neg = peakToPeak * (0.5 + 0.2 * rand());
    start.push(t);
    duration.push(d);
    negative.push(neg);
    positive.push(peakToPeak - neg);
    // After Massimini et al. 2004: negative half-wave of 0.3-1.0 s, negative
    // peak below -80 uV, peak-to-peak of at least 140 uV.
    detected.push(d / 2 >= 0.3 && d / 2 <= 1 && neg > 80 && peakToPeak >= 140);
    t += d;
  }
  return { start, duration, negative, positive, detected, count: start.length };
}

// Slow-wave EEG (uV) at sorted times, delayed by `delay` seconds.
export function slowWaveAt(waves, times, delay = 0, out = new Float32Array(times.length)) {
  const { start, duration, negative, positive, count } = waves;
  const n = times.length;
  out.fill(0);
  let i = 0;
  for (let k = 0; k < count && i < n; k++) {
    const from = start[k] + delay;
    const to = from + duration[k];
    while (i < n && times[i] < from) i++;
    for (; i < n && times[i] < to; i++) {
      const s = Math.sin((2 * Math.PI * (times[i] - from)) / duration[k]);
      out[i] = -s * (s > 0 ? negative[k] : positive[k]);
    }
  }
  return out;
}

// ---------------------------------------------------------------- physiology

function makeCycles(p, name, perMinute, variabilityPct) {
  const g = gaussian(stream(p.seed, name));
  const period = 60 / perMinute;
  const end = p.hours * 3600 + EDGE;
  const onsets = [-EDGE - 2 * period];
  while (onsets[onsets.length - 1] <= end + 2 * period) {
    const step = period * (1 + (variabilityPct / 100) * g());
    onsets.push(onsets[onsets.length - 1] + Math.max(0.3 * period, step));
  }
  return Float64Array.from(onsets);
}

// The onsets as a pulse sensor or breathing belt would log them.
function recordCycles(p, name, onsets, perMinute) {
  if (!(p.jitter > 0)) return onsets;
  const g = gaussian(stream(p.seed, `${name}-jitter`));
  const sd = (p.jitter / 100) * (60 / perMinute);
  const out = onsets.map((t) => t + sd * g());
  out.sort();
  return out;
}

// Position within the current cycle, from 0 to 1, at sorted times.
export function cyclePhaseAt(onsets, times, delay = 0, out = new Float32Array(times.length)) {
  const n = times.length;
  let i = 0;
  for (let k = 0; k + 1 < onsets.length && i < n; k++) {
    const from = onsets[k] + delay;
    const to = onsets[k + 1] + delay;
    for (; i < n && times[i] < to; i++) {
      const u = (times[i] - from) / (to - from);
      // Values just below 1 would round up to 1 when stored in 32 bits.
      out[i] = u > 0 && u < 0.9999999 ? u : 0;
    }
  }
  return out;
}

// Second-order Fourier shapes with a peak of about 1, stored as lookup tables.
// The EEG shapes differ from the MRI shapes, so the two only partly line up.
const TABLE = 4096;
function fourierTable(c1, s1, c2, s2) {
  const table = new Float32Array(TABLE);
  let peak = 0;
  for (let i = 0; i < TABLE; i++) {
    const a = (2 * Math.PI * i) / TABLE;
    table[i] = c1 * Math.cos(a) + s1 * Math.sin(a) + c2 * Math.cos(2 * a) + s2 * Math.sin(2 * a);
    peak = Math.max(peak, Math.abs(table[i]));
  }
  return table.map((v) => v / peak);
}
export const SHAPES = {
  cardiacMri: fourierTable(0.3, 0.9, 0.25, 0.3),
  respMri: fourierTable(0.9, 0.3, 0.1, 0.15),
  cardiacEeg: fourierTable(-0.2, 0.8, 0.5, 0.3),
  respEeg: fourierTable(0.9, -0.3, 0.2, 0.1),
};
export function shapeAt(table, phase) {
  return table[(phase * TABLE) | 0];
}

// ---------------------------------------------------------------- sampling

export function sampleTimes(p) {
  const lo = Math.min(p.sliceFrom, p.sliceTo);
  const hi = Math.max(p.sliceFrom, p.sliceTo);
  const offsets = [];
  sliceOrder().forEach((slice, position) => {
    if (slice >= lo && slice <= hi) offsets.push(position * SLICE_GAP);
  });
  const volumes = Math.floor((p.hours * 3600) / TR + 1e-9);
  const times = new Float64Array(volumes * offsets.length);
  let i = 0;
  for (let v = 0; v < volumes; v++) {
    for (const offset of offsets) times[i++] = v * TR + offset;
  }
  return times;
}

// ---------------------------------------------------------------- the world

export function makeWorld(p) {
  const heart = makeCycles(p, 'heart', p.heartRate, p.heartVar);
  const breath = makeCycles(p, 'breath', p.breathRate, p.breathVar);
  return {
    params: p,
    waves: makeSlowWaves(p),
    heart,
    breath,
    heartRecorded: recordCycles(p, 'heart', heart, p.heartRate),
    breathRecorded: recordCycles(p, 'breath', breath, p.breathRate),
  };
}

// Predicted phase (mrad) from the recorded EEG, which includes any leaked
// heartbeat and breathing. This is the regressor used by the analysis.
export function predictedAt(world, times, lag = 0, out = new Float32Array(times.length)) {
  const p = world.params;
  const scale = fieldToPhase(p.peakField, p.te) / REF_UV;
  slowWaveAt(world.waves, times, lag, out);
  if (p.shared) {
    const c = cyclePhaseAt(world.heart, times, lag);
    const r = cyclePhaseAt(world.breath, times, lag);
    for (let i = 0; i < out.length; i++) {
      out[i] += p.cardiacEeg * shapeAt(SHAPES.cardiacEeg, c[i]);
      out[i] += p.respEeg * shapeAt(SHAPES.respEeg, r[i]);
    }
  }
  for (let i = 0; i < out.length; i++) out[i] *= scale;
  return out;
}

// Noise-free parts of the MRI signal at sorted times, all in mrad:
//   field - everything that scales with echo time, given at 36 ms
//   flow  - the part that is the same at every echo time
//   mag   - the magnitude series (never contains the neuronal field)
export function signalAt(world, times) {
  const p = world.params;
  const n = times.length;
  const field = slowWaveAt(world.waves, times);
  const flow = new Float32Array(n);
  const mag = new Float32Array(n);
  const gain = (p.trueGain * fieldToPhase(p.peakField, REF_TE)) / REF_UV;
  for (let i = 0; i < n; i++) field[i] *= gain;

  if (p.physio) {
    const c = cyclePhaseAt(world.heart, times);
    const r = cyclePhaseAt(world.breath, times);
    for (let i = 0; i < n; i++) {
      const v =
        p.cardiacPhase * shapeAt(SHAPES.cardiacMri, c[i]) +
        p.respPhase * shapeAt(SHAPES.respMri, r[i]);
      field[i] += v;
      mag[i] += v * p.physioMag;
    }
  }
  if (p.locked) {
    const w = slowWaveAt(world.waves, times, p.lockedDelay);
    for (let i = 0; i < n; i++) {
      const v = (p.lockedAmp * w[i]) / REF_UV;
      field[i] += v;
      mag[i] += v * p.lockedMag;
    }
  }
  if (p.flow) {
    const w = slowWaveAt(world.waves, times, p.flowDelay);
    for (let i = 0; i < n; i++) flow[i] = (p.flowAmp * w[i]) / REF_UV;
  }
  return { field, flow, mag };
}

// Phase noise is inversely proportional to signal, which decays with echo time.
export function noiseAt(p, te) {
  return p.noise * Math.exp((te - REF_TE) / T2_STAR);
}

export function phaseSeries(p, signal, te, streamName) {
  const g = gaussian(stream(p.seed, streamName));
  const sd = noiseAt(p, te);
  const k = te / REF_TE;
  const out = new Float32Array(signal.field.length);
  for (let i = 0; i < out.length; i++) out[i] = k * signal.field[i] + signal.flow[i] + sd * g();
  return out;
}

export function simulate(p) {
  const world = makeWorld(p);
  const times = sampleTimes(p);
  const signal = signalAt(world, times);
  const phase = phaseSeries(p, signal, p.te, 'phase-noise');
  const g = gaussian(stream(p.seed, 'magnitude-noise'));
  const sd = noiseAt(p, p.te);
  const magnitude = signal.mag.map((v) => v + sd * g());
  return {
    params: p,
    world,
    times,
    signal,
    predicted: predictedAt(world, times),
    phase,
    magnitude,
    cardiac: cyclePhaseAt(world.heartRecorded, times),
    resp: cyclePhaseAt(world.breathRecorded, times),
  };
}

// A 30 s stretch for the example trace: smooth curves at 50 Hz, plus the phase
// samples that the analysis really uses.
export function traceWindow(sim, start, seconds = 30, rate = 50) {
  const { world, times, phase } = sim;
  const { waves } = world;
  const grid = Float64Array.from({ length: seconds * rate + 1 }, (_, i) => start + i / rate);
  const signal = signalAt(world, grid);
  const k = world.params.te / REF_TE;
  const relative = (t) => t - start;
  const inside = [];
  for (let i = 0; i < times.length && times[i] < start + seconds; i++) {
    if (times[i] >= start) inside.push(i);
  }
  const detected = [];
  for (let w = 0; w < waves.count; w++) {
    const peak = waves.start[w] + waves.duration[w] / 4; // the negative peak
    if (waves.detected[w] && peak >= start && peak <= start + seconds) detected.push(peak);
  }
  return {
    start,
    time: Array.from(grid, relative),
    predicted: Array.from(predictedAt(world, grid)),
    actual: Array.from(signal.field, (v, i) => k * v + signal.flow[i]),
    heart: Array.from(cyclePhaseAt(world.heart, grid), (u) => shapeAt(SHAPES.cardiacMri, u)),
    breath: Array.from(cyclePhaseAt(world.breath, grid), (u) => shapeAt(SHAPES.respMri, u)),
    detected: detected.map(relative),
    detectedPredicted: Array.from(predictedAt(world, Float64Array.from(detected))),
    sampleTimes: inside.map((i) => relative(times[i])),
    samples: inside.map((i) => phase[i]),
  };
}
