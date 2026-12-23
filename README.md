# Slow-Wave Phase Lab

A browser simulator of one MRI-phase analysis. It is an independent student project on
[Claude Conjectures #233](https://conjectures.claude.com/genome-gazing/233), "Magnetic fields from
neuronal currents may directly shift MRI phase during human sleep slow waves".

**Everything this tool shows is simulated.** It uses no real data, and its output is not evidence for or
against the conjecture. Its purpose is to show why each control in the analysis works, what each one
misses, and how detection depends on the settings.

The analysis on the conjecture page used the public dataset
[OpenNeuro ds005127](https://openneuro.org/datasets/ds005127). This repository does not contain or
download it.

## The moving version

This branch adds `slow-wave-moving.html`, a version of the simulator in which the waves move. It is one file
with no libraries. Download it and open it in a browser. It needs no server and no internet connection.

- **The recording** scrolls by in real time: the slow waves, the heartbeat, the breathing and the slice being
  scanned.
- **The slopes** settle as one hour of simulated sleep is added every second.
- **The EEG prediction** slides over the phase, and a dot follows the slope at each lag.

It has the same model, regressions and presets as version 1 (`index.html`), but fewer settings and no
echo-time panel. After 39 hours, its phase and magnitude slopes match the table below. Its swapped-EEG slopes
differ a little, because each EEG value there is replaced only by an earlier one.

The first part of its script is a copy of functions from `js/`, so a change to one has to be made in the
other too.

## Run version 1

The page needs a web server, because browsers do not load JavaScript modules or workers from files.

```
python3 -m http.server
```

Then open <http://localhost:8000>. There is nothing to install or build. The charts use
[Plotly](https://plotly.com/javascript/), loaded from a CDN, so the page needs an internet connection.

Run the tests with Node 20 or later (checked with Node 22):

```
node --test
```

## Put it on GitHub Pages

1. Push the repository to GitHub.
2. Open **Settings**, then **Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, then `main` and `/ (root)`.

GitHub Pages works for a private repository only on a paid plan such as GitHub Pro. On the free plan the
repository has to be public. Either way, the published site can be seen by anyone. See
[the GitHub documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site).

## What it simulates

- **Slow waves.** Random events that never overlap. Each is one negative half-wave and then one positive
  half-wave, at 0.5 to 2 Hz, with a peak-to-peak size of 75 to 250 µV. The page can mark those that pass
  criteria like the ones in [Massimini et al. 2004](https://pmc.ncbi.nlm.nih.gov/articles/PMC6729597): a
  negative half-wave of 0.3 to 1 s, a negative peak below −80 µV and at least 140 µV peak to peak.
- **Predicted phase.** Proportional to the frontal EEG, with Δφ = γ · ΔB · TE and
  γ/2π = 42.577 MHz/T. The peak field you set belongs to a slow wave with a 100 µV negative peak. A peak
  of 100 pT at an echo time of 36 ms gives 0.96 milliradians, or 0.055°.
- **Measured phase.** The true gain times the neuronal phase, plus artifacts and random noise.
- **Sampling.** One sample for each included slice in each 3 s volume, at the moment that slice is
  acquired: slices 2, 4, …, 50, 1, 3, …, 49, counted from the bottom, 60 ms apart.
- **Heartbeat and breathing.** Variable cycles with second-order Fourier effects on phase and magnitude.
- **Shared artifact.** Heartbeat and breathing also leak into the EEG, and so into the predicted phase.
- **Slow-wave-locked artifact.** A disturbance with the shape of the slow wave, after a delay you set. It
  stands in for tiny movements or deep breaths, and it can also change the magnitude. It scales with echo
  time, like movement in an uneven magnetic field.
- **Flow-like artifact.** A phase term, also locked to the slow waves, that is the same at every echo time.
- **Magnitude.** Noise, heartbeat, breathing and artifacts, but never the neuronal field.

## What it computes

- **Slope.** Ordinary least squares of phase on predicted phase, with an intercept and, if switched on,
  eight regressors for heartbeat and breathing in the style of RETROICOR (Glover et al. 2000). A slope of 1
  means that phase shifts exactly as predicted.
- **Magnitude control.** The same regression on magnitude.
- **Swapped-EEG control.** Each EEG value is replaced by one from at least 30 s away in the same twelfth of
  the heartbeat cycle and the same twelfth of the breathing cycle. Then the regression is repeated.
- **Half-waves.** Separate slopes for the negative and positive parts of the predicted phase.
- **Hours.** The slope as sleep accumulates.
- **Lag scan.** The slope with the predicted phase moved by −5 to +10 s. A positive lag means that phase
  follows the EEG.
- **Echo times.** A second simulated scan with several echo times. Phase noise grows with echo time as the
  signal decays, with T2* = 45 ms.

## What the presets show

Each preset simulates 39 hours. These are the results with seed 233:

| Preset | Phase slope | Magnitude | Swapped EEG | Point |
| --- | --- | --- | --- | --- |
| A. Neuronal effect only | 0.68 ± 0.17 | −0.01 ± 0.17 | 0.16 ± 0.17 | A real effect passes both controls. |
| B. Shared heartbeat and breathing artifact | 0.64 ± 0.12 | 0.10 ± 0.12 | 0.71 ± 0.12 | The slope survives the swap, so the swap catches it. |
| C. Slow-wave-locked artifact | 0.65 ± 0.17 | 0.63 ± 0.17 | 0.16 ± 0.17 | The swap cannot tell this from A. Here magnitude can. |
| D. Everything at once | 1.84 ± 0.17 | 0.63 ± 0.17 | 0.17 ± 0.16 | The slope mixes real and false effects and still passes the swap. |

The swap breaks the link to the slow waves, so any slope locked to them drops to zero, whether its cause is
neuronal or not. That is why the swap says nothing about preset C. If you also set the artifact's delay
and its magnitude effect to zero, no panel can tell C from A.

## How the defaults were chosen

The default values are illustrative assumptions, not values from the conjecture page or from a paper. Two
of them were picked to put the simulation on a similar scale to the page:

- The **true gain** starts at 0.67, the slope that the page reports.
- The **noise** starts at 60 milliradians per sample, so that 39 hours give a standard error between 0.1
  and 0.2. Those hours hold 2.34 million samples, and the predicted phase has a standard deviation of
  0.23 milliradians, so the error is about 60 / (0.23 × √2,340,000) = 0.17.

The simulated numbers look like the page's because of these choices. The likeness is not a finding.

## Simplifications

- Each slice is an independent, noisy measurement of the same field. In a real scan every slice sees a
  different field, and nearby samples share some of their noise.
- One simulated sleeper stands in for all ten adults, so there are no differences between people.
- Slow waves are single sine-shaped cycles at random times. Real ones come in trains, travel across the
  scalp and change through the night.
- The field is exactly proportional to the frontal EEG, with one source and no delay.
- The EEG has no errors other than the leaked heartbeat and breathing. Scanner artifacts are left out.
- Heartbeat and breathing effects are the same in every cycle, so the regressors remove them completely
  unless you add recording jitter.
- The slow-wave-locked and flow-like artifacts copy the shape of the slow wave. Real movement or breathing
  would be slower and less regular.
- Magnitude is a fractional change in thousandths. On that scale its noise equals the phase noise in
  milliradians, which holds when the image signal is much stronger than its noise.
- There is no blood-flow response, slow drift, head motion or change of sleep stage. All noise is random
  from sample to sample.
- Errors are ordinary regression errors. The page reports ± 0.02 for its swapped-EEG control and does not
  say how that was calculated. The simulated error for that control is as wide as the one for phase.

## Repeatable results

The seed is shown on the page. The same seed and settings give identical results every time in the same
browser. Another browser may differ in the last digits, far beyond those shown.

## Files

- `slow-wave-moving.html`: the moving version, complete in one file
- `index.html` and `css/style.css`: the page of version 1
- `js/rng.js`: seeded random numbers (mulberry32)
- `js/sim.js`: slow waves, physiology, artifacts and samples
- `js/analysis.js`: the regressions and controls
- `js/worker.js`: runs the simulation in the background
- `js/ui.js`: controls and charts
- `test/`: tests for the three core modules, which also run without a browser

## References

- Massimini M. et al. (2004). The sleep slow oscillation as a traveling wave. *Journal of Neuroscience*
  24(31), 6862–6870.
- Glover G. H., Li T. Q., Ress D. (2000). Image-based method for retrospective correction of physiological
  motion effects in fMRI: RETROICOR. *Magnetic Resonance in Medicine* 44(1), 162–167.

## License

MIT. See [LICENSE](LICENSE).
