import { simulate, presetParams } from '../js/sim.js';
import { analyze, mainResults } from '../js/analysis.js';

// Low noise, so that a test checks how a control behaves and not luck.
export const LOW_NOISE = { hours: 4, noise: 6 };

export function run(preset, extra = LOW_NOISE) {
  return mainResults(simulate(presetParams(preset, extra)));
}
export function runAll(preset, extra = LOW_NOISE) {
  return analyze(simulate(presetParams(preset, extra)));
}
export function withinSe(result, expected, k = 3) {
  return Math.abs(result.slope - expected) <= k * result.se;
}
export function peakLag(lags) {
  return lags.reduce((best, l) => (l.slope > best.slope ? l : best)).lag;
}
export const show = ({ slope, se }) => `${slope.toFixed(3)} ± ${se.toFixed(3)}`;
