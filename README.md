# Control Systems Lab

Browser-only labs for an introduction to feedback control. Students change gains, time constants and damping on simulated physical systems (a car on a hill, RC circuits, DC motors, a mass on a spring, a heated room, a car on a race track) on their own laptop or Chromebook. No hardware, accounts or installs are needed.

It follows the same pattern as the other labs in this organization (digital-logic-lab, intro-emf-lab, led-iv-lab): one topic per tab, plain HTML and JavaScript, hosted on GitHub Pages.

## Tabs

| # | Unit | Tab | Status |
|---|------|-----|--------|
| 1 | A. Feedback ideas | Open vs closed loop: cruise control on a hill, with load, speedometer noise and an engine force limit | Ready |
| 2 | A | First-order systems: RC circuit, DC motor speed, and a mystery box to measure | Ready |
| 3 | A | Second-order systems: mass-spring-damper and series RLC, with poles and step-response measurements | Ready |
| 4 | A | On-off control with hysteresis: a thermostat, a radiator that stores heat, and sensor noise | Ready |
| 5 | B. PID | Proportional control of a DC motor's speed: steady error 1/(1 + K Kp), overshoot, and the Routh critical gain | Ready |
| 6 | B | PI and PID position control against a load: what each term does, integral windup, derivative kick | Ready |
| 7 | B | Discrete-time PID: a sampled PI loop rings, then goes unstable, as the sample time grows | Ready |
| 8 | B | Plant gallery: PID on a motor, an inverted pendulum on a cart, and a drone's altitude | Ready |
| 9 | C. Analysis | Poles and step response: drag poles (and a zero) around the s-plane and watch overshoot and settling follow | Ready |
| 10 | C | Root locus: closed-loop poles as the gain rises, for two textbook loops and the tab 5 motor | Ready |
| 11 | C | Bode and margins: gain and phase margins, and how a loop delay eats phase margin | Ready |
| 12 | C | State space: phase portraits from eigenvalues, then pole placement that balances the cart-pole and brings it home | Ready |
| 13 | D. Optimal and predictive | Basic MPC, closed loop: a cart moved 1 m by plans N steps ahead, replanned every step or played back once, with force and position limits and a wrong model | Ready |
| 14 | D | MPC challenge: park a cart arriving at 2 m/s against a wall without touching it, under a 6 N force limit | Ready |
| 15 | E. Vehicles on a track | Cornering physics: one curve, speed, radius, grip and balance in; held the line, ran wide or spun out, against √(μgR) | Ready |
| 16 | E | Steering around a lap: pure pursuit or Stanley on an oval and a club circuit | Ready |
| 17 | E | Speed planning: braking for curves from a curvature-based speed profile | Ready |

Every ready tab has the same four parts: controls, live plots, a Challenge box with an automatic check, and a Theory drawer. A planned tab would appear in the sidebar marked "soon"; at the moment every tab is ready. In Unit E students type numbers and press Run: each run is replayed on a top view of the track, and the last eight runs are listed so they can be compared.

The **About** button opens a page describing each tab, how it is simulated, how the numbers are checked, and what is deliberately simplified. Its text lives in `ui/about.js`, next to the per-tab notes on how each simulation works; update them together when a tab changes. **Source** links to this repository. **Report** opens a menu of issue forms (typo or wording, something broken, a result that looks wrong, a challenge that won't pass, an idea); each opens on GitHub with the tab and the page's link filled in. The forms are in `.github/ISSUE_TEMPLATE/` and use GitHub's default labels (`documentation`, `bug`, `question`, `enhancement`). If you rename a form file, update `REPORTS` in `ui/app.js`.

## Run it locally

The page loads ES modules and `topics.json`, so it must be served over HTTP. Opening `index.html` straight from disk will not work.

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

## Deployment

The site is deployed to GitHub Pages by the `deploy` job in `.github/workflows/test.yml`, at
https://interactive-hardware-interfacing.github.io/control-systems-lab/

- It runs on every push to `main`, after the engine, reference and browser tests pass. A failing test blocks the deploy, and the live site keeps the last good version.
- `scripts/build-site.mjs` builds the upload: only `index.html`, `topics.json`, `LICENSE`, `ui/` and `engine/`. It then runs `scripts/stamp-version.mjs`, which adds `?v=<commit>` to every module import, the stylesheet and the `topics.json` fetch in that copy, so a browser never mixes files from two deploys. The source itself is unchanged and needs no build step. Tests, package files and `docs/` (the instructor notes, which include challenge answers) are not put on the site. They are still public in the repository.
- After deploying, `scripts/smoke-live.mjs` checks the live site: it waits until Pages serves this commit's `index.html`, then fetches every module the page can load at its stamped URL, and confirms that `docs/` and the tests are not published. If any of that fails, the run is marked failed even though the deploy went through.
- Repository setting needed once: Settings → Pages → Build and deployment → Source: **GitHub Actions**.
- To redeploy without a code change, run the workflow from the Actions tab (Run workflow).

## Sharing a setup

Every change is saved in the URL hash (`#/second-order?s=…`). **Copy link** in the top bar copies a link that reopens the exact setup. Use it to post homework starting points, or to ask students to send you their state. A link's settings are checked against what each tab's controls allow (`limits` in each tab, cleaned by `ui/state.js`) before the tab uses them, so an old, mistyped or made-up link falls back to defaults or is clamped into range rather than breaking or stalling the page.

**Export JSON** downloads the tab's state and whether the challenge was passed. **Export CSV** downloads the plotted data for lab reports.

Passed challenges are ticked in the sidebar. The ticks are kept in the browser's local storage, so they belong to that student and that browser only. A challenge counts only when it goes from not passed to passed on the page: a link that opens with the answer already in it shows "Solved in link" and earns no tick until the tab is reset and solved. In the track tabs, where a challenge is judged from the list of runs, a listed run counts only after it has been run again in the browser and really passes, so a made-up run in a link never counts. Everything runs in the browser, so ticks and exported JSON can still be edited by a determined student; treat them as a self-check, not proof.

## How it simulates

Each plant is a set of differential equations in SI units (`engine/plants.js`), integrated with fixed-step fourth-order Runge-Kutta (`engine/sim.js`). The controller runs only at its own sample times and holds its output in between (a zero-order hold), as a microcontroller would. Sensor noise is Gaussian and seeded, so the same settings always give the same run. Experiments shared by a tab and its tests (cruise control, thermostat) live in `engine/scenarios.js`.

Unit C's analysis tools are in `engine/linear.js`: polynomial roots (Durand-Kerner, polished by Newton's method), frequency response and Bode plots with an exact delay, gain and phase margins, closed loops, a first-order Padé delay, step responses of any proper transfer function (from its controllable canonical form), and small-matrix tools for eigenvalues and Ackermann pole placement. Tab 12 places poles on the cart-pole linearized about upright (`cartPoleLinear` in `engine/plants.js`) and then runs the gains on the full nonlinear model.

Unit D's model predictive control is in `engine/mpc.js`. The cart (m v′ = F − b v) is discretized exactly over each 0.1 s sample, the N planned forces are the unknowns of a quadratic program (the cost and limits as functions of the forces, worked out once per run), and a small primal-dual interior-point solver with Mehrotra's predictor-corrector solves it at every sample. A position limit is soft: one slack variable, priced far above anything else, lets the controller still brake as hard as it can when no plan can keep the cart behind the limit. Each run keeps every plan it made, so the tabs can show what was planned at any moment.

The track car (`engine/vehicle.js`) is a dynamic bicycle model: forward and sideways speed, yaw rate and a 0.15 s steering lag, with Pacejka magic-formula tyres and a friction circle on each axle. `engine/track.js` builds tracks from straights and arcs, finds the nearest point on the centre line, and plans speed profiles; `engine/drive.js` has the steering controllers (pure pursuit, Stanley, and an expert driver with curvature feedforward), a speed controller with traction control, and the run loop.

## Tests

There are three suites, and GitHub Actions runs them all on every push and pull request (`.github/workflows/test.yml`).

**Engine tests.** The simulation lives in `engine/` with no DOM access, so it runs in Node 18 or later with no dependencies:

```sh
npm test                 # node --test tests/*.test.js
```

They compare the engine with closed-form answers, not with itself:

- RK4 against e<sup>−t</sup> to 10<sup>−12</sup>, and its fourth-order convergence.
- The controller runs only every Ts and holds its output in between; saturation clamps; noise is seeded, zero-mean, with the requested spread.
- RC and DC motor steps against 1 − e<sup>−t/τ</sup>, with the 63.2% point at t = τ within 0.5%, and the motor's τ and gain formulas.
- Second-order overshoot and peak time against their formulas for ζ from 0.1 to 0.9; under-, critically and over-damped RLC responses against the exact solution; rise and settling times of a first-order step against ln 9·τ and ln 50·τ.
- The cruise car's steady speed on a long hill against its force balance; throttle jitter proportional to the gain; with the force limit on, no gain holds speed on a hill the engine cannot climb.
- The thermostat's on and off times against the first-order formula; hysteresis stopping noise-driven chatter.
- PID: P control's steady error 1/(1 + K Kp) on the full motor; the Routh critical gain and its oscillation frequency; sampled P control following its exact difference equation and going unstable where K Kp passes (1 + a)/(1 − a); sampled PI converging to the continuous loop's exact response as Ts → 0; integral action removing load error; anti-windup; derivative kick (and its size, set by the filter); the pendulum's fall rate; the drone's hover.
- Tracks: both close exactly; curvature, nearest-point offsets and the speed profile's limits (including its peak speed, worked out by hand).
- The car: the tyre's slope, peak and sliding force; steady cornering against the yaw-rate gain v / (L + K v²) for under-, over- and neutral-steer cars; sideways acceleration never above μg; the expert driver within 5% of √(μgR), and never past it in the curve; worn rear tyres spin, worn front tyres run wide.
- Every challenge's passing range, so a model change cannot quietly make one impossible.

**Browser tests.** Playwright opens every tab, fails on any console error, solves each challenge by clicking as a student would (including a wrong answer first), drags a slider, exports a CSV, feeds every tab broken shared links and links with values far outside the controls' ranges, checks that made-up runs in a link do not pass a challenge, and checks the layout at phone width:

```sh
npm ci
npx playwright install chromium   # once
npm run test:browser
# or, with a Chrome you already have:
CHROME_PATH=/path/to/chrome npm run test:browser
```

CI runs the browser tests twice: on the source, and on the copy that is deployed (built and stamped by `scripts/build-site.mjs`). To do the second locally:

```sh
node scripts/build-site.mjs _site test && SITE_DIR=_site npm run test:browser
```

If a browser test fails in CI, the HTML report is attached to the run as an artifact.

**Reference checks.** `tests/reference/check.py` writes every linear plant (RC, DC motor speed, the full DC motor with its coil, load and sensor, mass-spring-damper, series RLC, heated room) as state-space matrices from its physical parameters and solves it exactly with SciPy's matrix exponential; the nonlinear plants (the cruise-control car, the cart-pole, the drone, and the track car at steering hard enough to push the tyres past their peak) are written out again in Python and solved with SciPy's `solve_ivp` at tight tolerances. Each engine trajectory must match to 10<sup>−6</sup> of its range (they agree to about 10<sup>−10</sup>). Unit C's tools are checked too: closed-loop poles against NumPy, Bode plots against `scipy.signal.freqs`, margins against crossings found independently, step responses against `scipy.signal.step`, and the cart-pole pole placement against `scipy.signal.place_poles`. Each MPC plan must be feasible, cost no more than SciPy's SLSQP finds, and pass an optimality certificate (non-negative multipliers on the active limits, from SciPy's `nnls`); with a long horizon and no active limits the first planned force must equal the LQR feedback from `scipy.linalg.solve_discrete_are`. It needs Python 3, NumPy and SciPy:

```sh
python3 -m venv .venv && .venv/bin/pip install -r tests/reference/requirements.txt
.venv/bin/python tests/reference/check.py
```

## Layout

```
index.html          tab shell
topics.json         tab list, summaries, challenge text, theory notes
engine/             pure JS: sim (RK4, sampled controller, noise), plants, metrics, scenarios, pid,
                    linear (roots, Bode, margins, step responses, pole placement),
                    mpc (QP solver, MPC of a cart, closed-loop runs),
                    track, vehicle (bicycle model, tyres), drive (steering, speed control, laps)
ui/                 app.js (router, URL state), state.js (cleaning settings from links), lab.js
                    (name and repository), components, styles,
                    drive-ui.js (number inputs, Run and replay, run history, track view),
                    splane.js (s-plane view with draggable poles), mpc-ui.js (track and plan plots)
ui/tabs/<id>.js     one module per tab
tests/              node:test unit tests for engine/
tests/browser/      Playwright tests for every tab
tests/reference/    Python checks against SciPy
scripts/            build, cache-busting stamp and live-site check used by CI
docs/instructor.md  learning goals, demos and assignments per tab
```

## Adding a tab

1. Add or update its entry in `topics.json` and set `"status": "ready"`.
2. Create `ui/tabs/<id>.js` that exports `defaults()`, `limits` (the range of every number and the choices for every string setting, matching its controls), `render(root, state, api)`, `check(state)` and, optionally, `sanitize(state)` (for nested settings such as lists of runs) and `csv(state)`.
3. Call `api.set(patch)` to change state. The shell redraws the tab in place (so a slider keeps its drag), updates the URL and re-runs the check. An element that attaches its own event listeners with `addEventListener`, or keeps a reference to itself, needs the attribute `data-fresh` so it is replaced on each redraw instead.
4. Put any new simulation logic in `engine/` and add tests for it, against a closed form or the SciPy reference.
5. Add the tab's "How it is simulated" text to `HOW` in `ui/about.js`.

## License

GPL-2.0-only. See [LICENSE](LICENSE).
