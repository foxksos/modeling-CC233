// Runs the simulation away from the page, so the page stays responsive.
//
// In:  { type: 'run', id, params, traceStart }   { type: 'trace', id, start }
// Out: 'trace', 'main', 'lags' (repeated as the scan fills in), 'done', 'error'

import { simulate, traceWindow } from './sim.js';
import { lagScan, lagValues, mainResults, nuisanceFor } from './analysis.js';

let sim = null;

// Lets a waiting message, such as a move of the time slider, be handled.
const pause = () => new Promise((resolve) => setTimeout(resolve));

async function run({ id, params, traceStart }) {
  const began = performance.now();
  sim = simulate(params);
  postMessage({ type: 'trace', id, trace: traceWindow(sim, traceStart) });

  const nuisance = nuisanceFor(sim);
  postMessage({ type: 'main', id, results: mainResults(sim, nuisance) });

  const values = lagValues();
  const lags = [];
  let shown = performance.now();
  for (const point of lagScan(sim, nuisance, values)) {
    lags.push(point);
    if (performance.now() - shown > 250) {
      postMessage({ type: 'lags', id, lags, total: values.length });
      await pause();
      shown = performance.now();
    }
  }
  postMessage({ type: 'lags', id, lags, total: values.length });
  postMessage({ type: 'done', id, seconds: (performance.now() - began) / 1000 });
}

onmessage = async ({ data }) => {
  try {
    if (data.type === 'run') await run(data);
    else if (sim) postMessage({ type: 'trace', id: data.id, trace: traceWindow(sim, data.start) });
  } catch (error) {
    postMessage({ type: 'error', id: data.id, message: String(error?.message ?? error) });
  }
};
