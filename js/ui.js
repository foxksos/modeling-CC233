// The page: controls, charts and messages to and from the worker.

import { DEFAULTS, N_SLICES, TR, presetParams } from './sim.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- settings

const check = (key, label) => ({ type: 'check', key, label });
const slider = (key, label, min, max, step, unit = '', needs = null) =>
  ({ type: 'range', key, label, min, max, step, unit, needs });

const GROUPS = [
  ['Recording', [
    { type: 'seed' },
    { ...slider('hours', 'Hours of non-REM sleep', 0.25, 40, 0.25, 'h'), button: ['39 h', 39] },
    slider('rate', 'Slow waves per minute', 2, 20, 1),
    { type: 'slices' },
  ]],
  ['Field and phase', [
    slider('peakField', 'Peak field of a typical slow wave', 10, 300, 5, 'pT'),
    slider('trueGain', 'True gain (1 = exactly as predicted)', 0, 1.5, 0.01),
    slider('te', 'Echo time', 10, 80, 1, 'ms'),
    slider('noise', 'Phase noise per sample at 36 ms', 1, 150, 1, 'mrad'),
  ]],
  ['Heartbeat and breathing', [
    check('physio', 'They change the MRI signal'),
    slider('cardiacPhase', 'Heartbeat effect on phase', 0, 3, 0.05, 'mrad', 'physio'),
    slider('respPhase', 'Breathing effect on phase', 0, 3, 0.05, 'mrad', 'physio'),
    slider('physioMag', 'Effect on magnitude, relative to phase', 0, 2, 0.05, '', 'physio'),
    check('shared', 'They also leak into the EEG (shared artifact)'),
    slider('cardiacEeg', 'Heartbeat in the EEG', 0, 100, 1, 'µV', 'shared'),
    slider('respEeg', 'Breathing in the EEG', 0, 100, 1, 'µV', 'shared'),
    slider('heartRate', 'Heart rate', 40, 100, 1, '/min'),
    slider('heartVar', 'Beat-to-beat variability', 0, 20, 1, '%'),
    slider('breathRate', 'Breathing rate', 8, 25, 1, '/min'),
    slider('breathVar', 'Breath-to-breath variability', 0, 40, 1, '%'),
  ]],
  ['Slow-wave-locked artifact', [
    check('locked', 'A small disturbance follows each slow wave'),
    slider('lockedAmp', 'Effect on phase', 0, 3, 0.05, 'mrad', 'locked'),
    slider('lockedDelay', 'Delay after the slow wave', 0, 8, 0.05, 's', 'locked'),
    slider('lockedMag', 'Effect on magnitude, relative to phase', 0, 2, 0.05, '', 'locked'),
  ]],
  ['Flow-like artifact', [
    check('flow', 'A phase term that ignores echo time'),
    slider('flowAmp', 'Effect on phase', 0, 3, 0.05, 'mrad', 'flow'),
    slider('flowDelay', 'Delay after the slow wave', 0, 8, 0.05, 's', 'flow'),
  ]],
  ['Analysis', [
    check('nuisance', 'Remove heartbeat and breathing (RETROICOR regressors)'),
    slider('jitter', 'Error in the recorded beat and breath times', 0, 30, 1, '% of a cycle'),
    { type: 'echoes' },
  ]],
];

const NOTES = {
  start: 'Only the neuronal effect is switched on, with 4 hours of sleep. That is too little to find an effect of this size, so expect all three slopes to be lost in the noise. Try the 39 h button.',
  A: 'Only the neuronal effect is present. Look for a phase slope near the true gain, magnitude and swapped slopes near 0, and a lag peak near 0 s.',
  B: 'There is no neuronal effect. Heartbeat and breathing leak into both the EEG and the phase, and the regressors that would remove them are switched off. Look for a phase slope that survives the swap. Then switch the regressors on under Analysis, and both slopes should fall to about 0.',
  C: 'There is no neuronal effect. A small disturbance follows each slow wave by 0.1 s. Look for a swapped slope near 0, just as in A, so the swap cannot catch this artifact. Magnitude does catch it here, but only because the artifact also changes brightness. Set that effect and the delay to 0, and no panel can tell C from A.',
  D: 'The neuronal effect and every artifact are present. Look for a phase slope well above the true gain of 0.67 that still passes the swap. Nothing in the slope says which part is neuronal.',
};

let params = { ...DEFAULTS };
let preset = null; // the preset loaded last, if any
const rows = []; // { show(), needs, element }: hidden while the option it needs is off

function element(tag, properties = {}, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

function set(changes) {
  params = { ...params, ...changes };
  showSettings();
  $('preset-note').textContent = preset
    ? `${NOTES[preset]} Settings have been changed since this preset was loaded.`
    : 'Settings have been changed from the starting values.';
  markPreset(null);
  schedule();
}

function format(value, step) {
  const digits = step >= 1 ? 0 : step === 0.25 || step < 0.1 ? 2 : 1;
  return value.toFixed(digits);
}

function buildRange(item) {
  const id = `set-${item.key}`;
  const input = element('input', {
    type: 'range', id, min: item.min, max: item.max, step: item.step,
  });
  const output = element('output');
  output.htmlFor = id;
  const label = element('label', { htmlFor: id }, item.label);
  const text = (v) => `${format(v, item.step)}${item.unit ? ` ${item.unit}` : ''}`;
  const show = () => {
    input.value = params[item.key];
    output.textContent = text(params[item.key]);
  };
  input.addEventListener('input', () => { output.textContent = text(+input.value); });
  input.addEventListener('change', () => set({ [item.key]: +input.value }));
  let value = output;
  if (item.button) {
    const [caption, target] = item.button;
    const button = element('button', { type: 'button' }, caption);
    button.addEventListener('click', () => set({ [item.key]: target }));
    value = element('div', { className: 'value' }, output, button);
  }
  const row = element('div', { className: 'row' }, label, input, value);
  rows.push({ show, needs: item.needs, element: row });
  return row;
}

function buildCheck(item) {
  const input = element('input', { type: 'checkbox', id: `set-${item.key}` });
  input.addEventListener('change', () => set({ [item.key]: input.checked }));
  rows.push({ show: () => { input.checked = params[item.key]; } });
  return element('p', { className: 'check' }, element('label', {}, input, ` ${item.label}`));
}

function wholeNumber(input, min, max, fallback) {
  const v = Math.round(input.valueAsNumber);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

function buildSeed() {
  const max = 4294967295;
  const input = element('input', { type: 'number', id: 'set-seed', min: 0, max, step: 1 });
  input.addEventListener('change', () => set({ seed: wholeNumber(input, 0, max, params.seed) }));
  const button = element('button', { type: 'button' }, 'New seed');
  button.addEventListener('click', () => set({ seed: Math.floor(Math.random() * 1e6) }));
  rows.push({ show: () => { input.value = params.seed; } });
  return element('div', { className: 'row wide' },
    element('label', { htmlFor: 'set-seed' }, 'Random seed'),
    element('div', { className: 'group' }, input, button));
}

function buildSlices() {
  const make = (key, name) => {
    const input = element('input', {
      type: 'number', id: `set-${key}`, min: 1, max: N_SLICES, step: 1, ariaLabel: name,
    });
    input.addEventListener('change', () => set({ [key]: wholeNumber(input, 1, N_SLICES, params[key]) }));
    rows.push({ show: () => { input.value = params[key]; } });
    return input;
  };
  return element('div', { className: 'row wide' },
    element('span', {}, 'Slices included, counted from the bottom'),
    element('div', { className: 'group' }, make('sliceFrom', 'First slice included'), 'to',
      make('sliceTo', 'Last slice included')));
}

function buildEchoes() {
  const input = element('input', { type: 'text', id: 'set-echoes' });
  const hint = element('span', { className: 'hint' });
  input.addEventListener('change', () => {
    const values = input.value.split(/[\s,;]+/).filter(Boolean).map(Number);
    const echoes = [...new Set(values)].sort((a, b) => a - b);
    const valid = echoes.length >= 2 && echoes.length <= 6 && echoes.every((v) => v >= 1 && v <= 150);
    input.setAttribute('aria-invalid', String(!valid));
    hint.textContent = valid ? '' : 'Enter 2 to 6 echo times between 1 and 150 ms.';
    if (valid) set({ echoes });
  });
  rows.push({
    show: () => {
      input.value = params.echoes.join(', ');
      input.setAttribute('aria-invalid', 'false');
      hint.textContent = '';
    },
  });
  return element('div', { className: 'row wide' },
    element('label', { htmlFor: 'set-echoes' }, 'Echo times in panel 5 (ms)'),
    element('div', { className: 'group' }, input, hint));
}

const BUILD = {
  range: buildRange, check: buildCheck, seed: buildSeed, slices: buildSlices, echoes: buildEchoes,
};

function showSettings() {
  for (const row of rows) {
    row.show();
    if (row.needs) row.element.hidden = !params[row.needs];
  }
}

function markPreset(name) {
  for (const button of document.querySelectorAll('[data-preset]')) {
    button.setAttribute('aria-pressed', String(button.dataset.preset === name));
  }
}

function usePreset(name) {
  // The seed is kept, so any preset can be repeated with different random draws.
  params = name ? presetParams(name, { seed: params.seed }) : { ...DEFAULTS };
  preset = name;
  showSettings();
  markPreset(name);
  $('preset-note').textContent = NOTES[name ?? 'start'];
  schedule();
}

// ---------------------------------------------------------------- worker

const PANELS = ['trace', 'slopes', 'hours', 'lag', 'echo'];
let worker = null;
let busy = false;
let runId = 0;
let timer = 0;
let shown = null; // the settings that the charts on the page belong to
let traceWaiting = false;
let traceAgain = false;

function stale(ids, value) {
  for (const id of ids) $(id).classList.toggle('stale', value);
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(startRun, 120);
}

function startRun() {
  // A run that is no longer wanted is stopped at once by replacing the worker.
  if (busy && worker) {
    worker.terminate();
    worker = null;
  }
  if (!worker) {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = receive;
    worker.onerror = (event) => fail(event.message || 'The worker could not be loaded.');
  }
  busy = true;
  traceWaiting = false;
  traceAgain = false;
  runId++;
  shown = params;
  const slice = Math.abs(params.sliceTo - params.sliceFrom) + 1;
  const samples = Math.floor((params.hours * 3600) / TR) * slice;
  $('status').textContent = `Simulating ${samples.toLocaleString('en-US')} samples.`;
  $('summary').textContent = '';
  stale(PANELS, true);

  const input = $('trace-start');
  input.max = params.hours * 3600 - 30;
  showTraceStart();
  worker.postMessage({ type: 'run', id: runId, params, traceStart: +input.value });
}

function fail(message) {
  busy = false;
  worker?.terminate();
  worker = null;
  $('status').textContent = `The simulation stopped: ${message} Change a setting to try again.`;
}

function receive({ data }) {
  if (data.id !== runId) return;
  if (data.type === 'trace') {
    drawTrace(data.trace);
    stale(['trace'], false);
    traceWaiting = false;
    if (traceAgain) requestTrace();
  } else if (data.type === 'main') {
    showMain(data.results);
    stale(['slopes', 'hours', 'echo'], false);
  } else if (data.type === 'lags') {
    drawLags(data.lags);
    stale(['lag'], false);
    const complete = data.lags.length === data.total;
    $('lag-reading').textContent = complete
      ? readLags(data.lags)
      : `Scanning lag ${data.lags.length} of ${data.total}.`;
    if (!complete) $('status').textContent = 'The lag scan is still running. The other panels are ready.';
  } else if (data.type === 'done') {
    busy = false;
    $('status').textContent = `Done in ${Math.max(0.1, data.seconds).toFixed(1)} s. All results below are simulated, with seed ${shown.seed}.`;
  } else if (data.type === 'error') {
    fail(data.message);
  }
}

function requestTrace() {
  showTraceStart();
  if (!worker) return;
  if (traceWaiting) {
    traceAgain = true;
    return;
  }
  traceWaiting = true;
  traceAgain = false;
  worker.postMessage({ type: 'trace', id: runId, start: +$('trace-start').value });
}

function showTraceStart() {
  const s = +$('trace-start').value;
  const pad = (v) => String(v).padStart(2, '0');
  $('trace-start-value').textContent =
    `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

// ---------------------------------------------------------------- numbers

const number = (v, digits = 2) =>
  Number.isFinite(v) ? v.toFixed(digits).replace(/^-(?=[0.]*$)/, '').replace('-', '−') : 'n/a';
const withError = ({ slope, se }) => `${number(slope)} ± ${number(se)}`;

function showMain(r) {
  $('summary').textContent =
    `Simulated slopes: phase ${withError(r.phase)}, magnitude ${withError(r.magnitude)}, swapped EEG ${withError(r.swapped)}.`;
  $('detected-count').textContent =
    `(${r.detected.toLocaleString('en-US')} of ${r.waves.toLocaleString('en-US')} in this simulation)`;

  const line = (name, value, className = '') =>
    element('tr', { className }, element('th', { scope: 'row' }, name), element('td', {}, value));
  const left = r.swapped.unmatched
    ? ` (${r.swapped.unmatched.toLocaleString('en-US')} samples had no match and were left out)` : '';
  $('slope-table').replaceChildren(
    line('Phase', withError(r.phase)),
    line('Phase, negative half-waves', withError(r.half.negative)),
    line('Phase, positive half-waves', withError(r.half.positive)),
    line('Magnitude control', withError(r.magnitude)),
    line('Swapped-EEG control', withError(r.swapped) + left),
    line('Predicted shift', '1', 'predicted'),
  );
  drawSlopes(r);
  drawHours(r.hours);
  drawEcho(r.echo.points);
  const { line: fit, points: [truth] } = r.echo;
  $('echo-reading').textContent = fit
    ? `A straight line through the points gives an offset of ${number(fit.intercept)} ± ${number(fit.interceptSe)} mrad at an echo time of 0, and growth of ${number(fit.perMs * 10)} ± ${number(fit.perMsSe * 10)} mrad for every 10 ms. Without noise it would be ${number(truth.flow)} and ${number((truth.field * 10) / truth.te)}.`
    : '';
}

function readLags(lags) {
  const valid = lags.filter((l) => Number.isFinite(l.slope));
  if (!valid.length) return '';
  const best = valid.reduce((a, b) => (b.slope > a.slope ? b : a));
  const weak = best.slope < 4 * best.se
    ? ' That is less than 4 standard errors, so noise alone could have placed the peak.' : '';
  return `The largest slope is ${withError(best)}, at a lag of ${String(best.lag).replace('-', '−')} s.${weak}`;
}

// ---------------------------------------------------------------- charts

const COLOR = {
  phase: '#C87552',
  band: 'rgba(200, 117, 82, 0.2)',
  magnitude: '#3F6FA8',
  swapped: '#5F7F3A',
  predicted: '#5F5A52',
  heart: '#8A8171',
  breath: '#3F6FA8',
  ink: '#1F1E1D',
  muted: '#5F5A52',
  grid: '#E6E2D8',
  zero: '#A9A294',
  paper: '#FAF9F5',
};
const FONT = '"Lucida Grande", "Lucida Sans Unicode", Verdana, Helvetica, sans-serif';

const axis = (title, extra = {}) => ({
  title: { text: title, font: { size: 12, color: COLOR.muted }, standoff: 8 },
  gridcolor: COLOR.grid, zerolinecolor: COLOR.zero, zerolinewidth: 1,
  tickfont: { size: 11, color: COLOR.muted }, fixedrange: true, automargin: true, ...extra,
});

const note = (text, extra) => ({
  text, showarrow: false, font: { size: 11, color: COLOR.muted }, ...extra,
});
// Drawn inside every chart, so that a screenshot still says what it shows.
const SIMULATED = note('Simulated data', {
  xref: 'paper', yref: 'paper', x: 1, y: 1, xanchor: 'right', yanchor: 'bottom', yshift: 6,
});
const predictedLine = (y) => ({
  type: 'line', xref: 'paper', x0: 0, x1: 1, y0: y, y1: y,
  line: { color: COLOR.predicted, width: 1.5, dash: 'dash' },
});
// In the right margin, where no bar or point can cover it.
const predictedLabel = (y) => note('predicted<br>shift', {
  xref: 'paper', x: 1, y, xanchor: 'left', yanchor: 'middle', xshift: 6, align: 'left',
});
const LABEL_MARGIN = { l: 56, r: 72, t: 30, b: 44 };

function draw(id, traces, layout) {
  if (!window.Plotly) {
    $(id).textContent = 'The chart library could not be loaded. The numbers on this page still work.';
    $(id).style.height = 'auto';
    return;
  }
  window.Plotly.react(id, traces, {
    margin: { l: 56, r: 12, t: 30, b: 44 },
    paper_bgcolor: COLOR.paper,
    plot_bgcolor: COLOR.paper,
    font: { family: FONT, size: 12, color: COLOR.ink },
    hoverlabel: { bgcolor: '#fff', bordercolor: COLOR.zero, font: { family: FONT, size: 12, color: COLOR.ink } },
    showlegend: false,
    dragmode: false,
    ...layout,
    annotations: [SIMULATED, ...(layout.annotations ?? [])],
  }, { displayModeBar: false, responsive: true });
}

// The range of a set of values, padded, and always including `include`.
function span(values, include) {
  const all = [...values.filter(Number.isFinite), ...include];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  return [lo - 0.08 * (hi - lo), hi + 0.08 * (hi - lo)];
}

let lastTrace = null;
function drawTrace(t) {
  lastTrace = t;
  const title = (text, y) => note(text, {
    xref: 'paper', yref: 'paper', x: 0, y, xanchor: 'left', yanchor: 'bottom', font: { size: 12, color: COLOR.ink },
  });
  const range = span([...t.predicted, ...t.actual], [-1.5, 1]);
  const traces = [
    {
      name: 'Applied by the simulation', x: t.time, y: t.actual, mode: 'lines',
      line: { color: COLOR.phase, width: 2 }, hovertemplate: '%{y:.2f} mrad',
    },
    {
      name: 'Predicted from EEG', x: t.time, y: t.predicted, mode: 'lines',
      line: { color: COLOR.predicted, width: 1.5, dash: 'dash' }, hovertemplate: '%{y:.2f} mrad',
    },
    {
      name: 'Phase sample', x: t.sampleTimes, y: t.samples, mode: 'markers', yaxis: 'y2',
      marker: { color: COLOR.phase, size: 4 }, showlegend: false, hovertemplate: '%{y:.0f} mrad',
    },
    {
      name: 'Heartbeat', x: t.time, y: t.heart, mode: 'lines', yaxis: 'y3',
      line: { color: COLOR.heart, width: 1 }, hoverinfo: 'skip',
    },
    {
      name: 'Breathing', x: t.time, y: t.breath, mode: 'lines', yaxis: 'y3',
      line: { color: COLOR.breath, width: 2 }, hoverinfo: 'skip',
    },
  ];
  if ($('mark-detected').checked) {
    traces.push({
      name: 'Detected slow wave', x: t.detected, y: t.detected.map(() => range[0]), mode: 'markers', cliponaxis: false,
      marker: { symbol: 'triangle-up', size: 9, color: COLOR.ink }, hoverinfo: 'skip',
    });
  }
  draw('chart-trace', traces, {
    margin: { l: 56, r: 12, t: 30, b: 80 },
    showlegend: true,
    legend: { orientation: 'h', x: 0, y: -0.13, yanchor: 'top', font: { size: 11 } },
    hovermode: 'closest',
    xaxis: axis('Time in the window (s)', { range: [0, 30], anchor: 'y3' }),
    yaxis: axis('mrad', { domain: [0.68, 1], range }),
    yaxis2: axis('mrad', { domain: [0.3, 0.58] }),
    yaxis3: axis('', { domain: [0, 0.2], showticklabels: false, showgrid: false, range: [-1.15, 1.15] }),
    annotations: [
      title('Phase shift without noise', 1.01),
      title('Phase samples with noise', 0.59),
      title('Heartbeat and breathing', 0.21),
    ],
  });
}

function drawSlopes(r) {
  const bars = [
    ['Phase', r.phase, COLOR.phase],
    ['Magnitude<br>control', r.magnitude, COLOR.magnitude],
    ['Swapped-EEG<br>control', r.swapped, COLOR.swapped],
  ];
  const top = ([, v]) => Math.max(0, v.slope + v.se);
  draw('chart-slopes', [{
    type: 'bar', width: 0.45,
    x: bars.map(([name]) => name),
    y: bars.map(([, v]) => v.slope),
    marker: { color: bars.map(([, , color]) => color) },
    error_y: { type: 'data', array: bars.map(([, v]) => v.se), color: COLOR.ink, thickness: 1.5, width: 6 },
    hovertemplate: '%{x}: %{y:.2f} ± %{error_y.array:.2f}<extra></extra>',
  }], {
    margin: LABEL_MARGIN,
    xaxis: axis('', { tickfont: { size: 12, color: COLOR.ink }, showgrid: false }),
    yaxis: axis('Slope', {
      range: span(bars.flatMap(([, v]) => [v.slope - v.se, v.slope + v.se]), [-0.2, 1.3]),
    }),
    shapes: [predictedLine(1)],
    annotations: [
      predictedLabel(1),
      ...bars.filter(([, v]) => Number.isFinite(v.slope)).map((bar) => note(withError(bar[1]), {
        x: bar[0], y: top(bar), yanchor: 'bottom', yshift: 4, font: { size: 12, color: COLOR.ink },
        bgcolor: COLOR.paper,
      })),
    ],
  });
}

function drawHours(points) {
  const ok = points.filter((p) => Number.isFinite(p.slope));
  draw('chart-hours', [{
    x: ok.map((p) => p.hours), y: ok.map((p) => p.slope), mode: 'lines+markers',
    line: { color: COLOR.phase, width: 1.5 }, marker: { color: COLOR.phase, size: 7 },
    error_y: { type: 'data', array: ok.map((p) => p.se), color: COLOR.phase, thickness: 1.5, width: 3 },
    hovertemplate: '%{x:.1f} h: %{y:.2f} ± %{error_y.array:.2f}<extra></extra>',
  }], {
    margin: LABEL_MARGIN,
    xaxis: axis('Hours of simulated non-REM sleep', { range: [0, shown.hours * 1.02] }),
    yaxis: axis('Phase slope ± standard error', {
      range: span(ok.flatMap((p) => [p.slope - p.se, p.slope + p.se]), [-0.2, 1.3]),
    }),
    shapes: [predictedLine(1)],
    annotations: [predictedLabel(1)],
  });
}

function drawLags(lags) {
  const ok = lags.filter((l) => Number.isFinite(l.slope));
  const x = ok.map((l) => l.lag);
  const shapes = [];
  const annotations = [];
  const range = span(ok.flatMap((l) => [l.slope - l.se, l.slope + l.se]), [-0.3, 1]);
  if (shown.locked) {
    shapes.push({
      type: 'line', yref: 'paper', y0: 0, y1: 1, x0: shown.lockedDelay, x1: shown.lockedDelay,
      line: { color: COLOR.predicted, width: 1.5, dash: 'dash' },
    });
    annotations.push(note('delay set for the artifact', {
      x: shown.lockedDelay, yref: 'paper', y: 1, xanchor: 'left', yanchor: 'top', xshift: 5,
    }));
  }
  draw('chart-lag', [
    { x, y: ok.map((l) => l.slope - l.se), mode: 'lines', line: { width: 0 }, hoverinfo: 'skip' },
    {
      x, y: ok.map((l) => l.slope + l.se), mode: 'lines', line: { width: 0 },
      fill: 'tonexty', fillcolor: COLOR.band, hoverinfo: 'skip',
    },
    {
      x, y: ok.map((l) => l.slope), customdata: ok.map((l) => l.se), mode: 'lines',
      line: { color: COLOR.phase, width: 2 },
      hovertemplate: 'lag %{x} s: %{y:.2f} ± %{customdata:.2f}<extra></extra>',
    },
  ], {
    hovermode: 'x',
    xaxis: axis('Lag of phase behind the predicted field (s)', { range: [-5, 10], dtick: 1 }),
    yaxis: axis('Phase slope ± standard error', { range }),
    shapes,
    annotations,
  });
}

function drawEcho(points) {
  const longest = points[points.length - 1];
  const ends = [0, longest.te * 1.08];
  const through = (value) => ends.map((te) => (value * te) / longest.te);
  draw('chart-echo', [
    {
      name: 'All effects, with noise', x: points.map((p) => p.te), y: points.map((p) => p.shift),
      mode: 'markers', marker: { color: COLOR.phase, size: 10 },
      error_y: { type: 'data', array: points.map((p) => p.se), color: COLOR.phase, thickness: 1.5, width: 5 },
      hovertemplate: '%{x} ms: %{y:.2f} ± %{error_y.array:.2f} mrad<extra></extra>',
    },
    {
      name: 'Field terms only', x: ends, y: through(longest.field), mode: 'lines',
      line: { color: COLOR.phase, width: 2 }, hovertemplate: '%{y:.2f} mrad',
    },
    {
      name: 'Flow-like term only', x: ends, y: ends.map(() => longest.flow), mode: 'lines',
      line: { color: COLOR.magnitude, width: 2 }, hovertemplate: '%{y:.2f} mrad',
    },
    {
      name: 'Predicted shift', x: ends, y: through(longest.predicted), mode: 'lines',
      line: { color: COLOR.predicted, width: 1.5, dash: 'dash' }, hovertemplate: '%{y:.2f} mrad',
    },
  ], {
    margin: { l: 56, r: 12, t: 30, b: 88 },
    showlegend: true,
    legend: { orientation: 'h', x: 0, y: -0.24, yanchor: 'top', font: { size: 11 } },
    xaxis: axis('Echo time (ms)', { range: ends }),
    yaxis: axis('Phase shift at the peak field (mrad)', {
      range: span(points.flatMap((p) => [p.shift - p.se, p.shift + p.se, p.predicted]), [-0.1]),
    }),
  });
}

// ---------------------------------------------------------------- start

for (const [name, items] of GROUPS) {
  $('controls').append(element('fieldset', {}, element('legend', {}, name),
    ...items.map((item) => BUILD[item.type](item))));
}
$('controls').addEventListener('submit', (event) => event.preventDefault());
$('preset-buttons').addEventListener('click', ({ target }) => {
  if (target.dataset.preset) usePreset(target.dataset.preset);
});
$('reset').addEventListener('click', () => usePreset(null));
$('trace-start').addEventListener('input', requestTrace);
for (const [id, step] of [['earlier', -30], ['later', 30]]) {
  $(id).addEventListener('click', () => {
    $('trace-start').value = +$('trace-start').value + step;
    requestTrace();
  });
}
$('mark-detected').addEventListener('change', () => { if (lastTrace) drawTrace(lastTrace); });
usePreset(null);
