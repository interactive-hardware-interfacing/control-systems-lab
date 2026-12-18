// SPDX-License-Identifier: GPL-2.0-only
// Every ready tab: it loads with no console errors, and its challenge can be passed by clicking,
// the way a student would. Run with: npx playwright test
import { test, expect } from '@playwright/test';

const key = k => `[data-key="${k}"]`;
const state = obj => `?s=${encodeURIComponent(JSON.stringify(obj))}`;

let errors;
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
});
test.afterEach(() => { expect(errors, errors.join('\n')).toEqual([]); });

// Switching tabs only changes the hash, so wait until the sidebar marks this tab as the current one
// (the shell does that after the tab has rendered), not just for any title to be present.
async function open(page, tab, s = '') {
  await page.goto(`index.html#/${tab}${s}`);
  await expect(page.locator(`.sidebar a[data-tab="${tab}"]`)).toHaveAttribute('aria-current', 'page');
}
const click = async (page, ...keys) => { for (const k of keys) await page.locator(key(k)).click(); };
const passed = page => expect(page.locator('#challengeBadge')).toHaveText('Passed');

test('every tab loads; planned tabs say when they are coming', async ({ page }) => {
  await page.goto('index.html');
  const ids = await page.$$eval('.sidebar a[data-tab]', as => as.map(a => a.dataset.tab));
  expect(ids.length).toBe(17);
  for (const id of ids) {
    await open(page, id);
    await expect(page.locator('#tabBody')).not.toBeEmpty();
    const planned = await page.locator(`.sidebar a[data-tab="${id}"]`).evaluate(a => a.classList.contains('planned'));
    if (planned) {
      await expect(page.locator('.planned-note')).toContainText(/build phase [34]/);
      continue;
    }
    const stray = await page.evaluate(() => document.getElementById('tabBody').innerText.split('\n').filter(l => /^(null|undefined|NaN)$/.test(l.trim())));
    expect(stray, id).toEqual([]);
    await expect(page.locator('#challengeBadge'), `${id} must not start out passed`).toHaveText('Not yet');
  }
});

const setNum = async (page, k, v) => { await page.fill(key(`${k}-n`), String(v)); await page.press(key(`${k}-n`), 'Enter'); };
const msg = page => page.locator('#challengeMsg');

test('1 open vs closed loop: too little gain, too much gain, then just right', async ({ page }) => {
  await open(page, 'open-closed');
  await setNum(page, 'oc-grade', 6);
  await click(page, 'oc-loaded', 'oc-noise');
  await setNum(page, 'oc-kp', 300);
  await expect(msg(page)).toContainText('Raise the gain');
  await setNum(page, 'oc-kp', 700);
  await expect(msg(page)).toContainText('lower it');
  await setNum(page, 'oc-kp', 440);
  await passed(page);
});

test('1 open vs closed loop: Play runs the time cursor forward', async ({ page }) => {
  await open(page, 'open-closed', state({ kp: 100, grade: 4, loaded: false, limit: false, noise: false, t: 0 }));
  await click(page, 'oc-play');
  await expect.poll(async () => Number(await page.locator(key('oc-t-n')).inputValue()), { timeout: 5000 }).toBeGreaterThan(3);
});

test('2 first order: measure the mystery box', async ({ page }) => {
  await open(page, 'first-order');
  await click(page, 'fo-plant-mystery');
  // read the scrambled pick from the link, as the tab does
  const st = JSON.parse(decodeURIComponent((await page.evaluate(() => location.hash)).split('?s=')[1]));
  const n = [...Array(64).keys()].find(i => (i * 37 + 11) % 251 === st.mk);
  const tau = [0.15, 0.25, 0.4, 0.6, 0.8, 1.2, 1.6, 2.0][n >> 3], K = [0.4, 0.6, 0.8, 1.2, 1.5, 2.0, 2.5, 3.0][n & 7];
  await page.fill(key('fo-gK'), String(K * 5)); // the final value, not the gain
  await page.fill(key('fo-gT'), String(tau * 1.02));
  await expect(msg(page)).toContainText('divide by the 5 V step');
  await page.fill(key('fo-gK'), String(K * 0.97));
  await passed(page);
});

test('2 first order: the time cursor reads 63.2% of the final value at t = tau', async ({ page }) => {
  await open(page, 'first-order'); // RC: 10 kOhm x 100 uF = 1 s, 5 V step
  await setNum(page, 'fo-t', 1);
  await expect(page.locator('#tabBody')).toContainText('capacitor voltage = 3.161 V');
});

test('3 second order: underdamped and overdamped fail, about 0.8 passes', async ({ page }) => {
  await open(page, 'second-order');
  await setNum(page, 'so-c', 3);
  await expect(msg(page)).toContainText('add damping');
  await setNum(page, 'so-c', 14);
  await expect(msg(page)).toContainText('overdamped');
  await setNum(page, 'so-c', 8.5);
  await passed(page);
});

test('4 on-off: no band chatters, a wide band swings too far, a middle band passes', async ({ page }) => {
  await open(page, 'on-off');
  await click(page, 'oo-noise');
  await setNum(page, 'oo-band', 0);
  await expect(msg(page)).toContainText('Widen the band');
  await setNum(page, 'oo-band', 2);
  await expect(msg(page)).toContainText('Narrow the band');
  await setNum(page, 'oo-band', 0.7);
  await passed(page);
});

test('5 proportional: too little gain leaves error, too much overshoots, a narrow window passes', async ({ page }) => {
  await open(page, 'proportional');
  await setNum(page, 'pr-kp', 0.15);
  await expect(msg(page)).toContainText('Raise the gain');
  await setNum(page, 'pr-kp', 0.3);
  await expect(msg(page)).toContainText('Lower the gain');
  await setNum(page, 'pr-kp', 1.4);
  await expect(page.locator('#tabBody')).toContainText('Unstable');
  await setNum(page, 'pr-kp', 0.22);
  await passed(page);
});

test('6 PID: without I the load leaves an error; P, I and D together pass', async ({ page }) => {
  await open(page, 'pid');
  await setNum(page, 'pi-kp', 10); await setNum(page, 'pi-kd', 0.3);
  await expect(msg(page)).toContainText('end error');
  await setNum(page, 'pi-ki', 5);
  await passed(page);
});

test('7 discrete PID: slow sampling overshoots, then the limit passes', async ({ page }) => {
  await open(page, 'discrete-pid');
  await setNum(page, 'dp-ts', 25);
  await expect(msg(page)).toContainText('more than 10%');
  await setNum(page, 'dp-ts', 45);
  await expect(page.locator('#tabBody')).toContainText('Unstable at this sample time');
  await setNum(page, 'dp-ts', 10);
  await expect(msg(page)).toContainText('How slow can it go');
  await setNum(page, 'dp-ts', 19);
  await passed(page);
});

test('8 plant gallery: each plant keeps its own gains, and all three can be tuned', async ({ page }) => {
  await open(page, 'plant-gallery');
  await expect(msg(page)).toContainText('0 of 3');
  const tune = async (plant, kp, ki, kd) => {
    await click(page, `pg-plant-${plant}`);
    await setNum(page, `pg-kp-${plant}`, kp); await setNum(page, `pg-ki-${plant}`, ki); await setNum(page, `pg-kd-${plant}`, kd);
    await expect(page.locator('#tabBody p.ok')).toContainText('Meets the goal');
  };
  await tune('motor', 10, 5, 0.3);
  await tune('pendulum', 40, 0, 3);
  await click(page, 'pg-plant-motor');
  await expect(page.locator(key('pg-kp-motor-n'))).toHaveValue('10'); // still there
  await tune('drone', 8, 0.5, 6);
  await passed(page);
});

test('9 poles: dragging a pole moves it; too little damping or decay fails; the region passes', async ({ page }) => {
  await open(page, 'poles');
  const handle = page.locator('[data-handle="p"]');
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 + 20, { steps: 6 });
  await page.mouse.up();
  expect(Number(await page.locator(key('po-re-n')).inputValue())).toBeLessThan(-1.5); // dragged left
  await setNum(page, 'po-re', -5); await setNum(page, 'po-im', 6);
  await expect(msg(page)).toContainText('more damping');
  await setNum(page, 'po-re', -3); await setNum(page, 'po-im', 2);
  await expect(msg(page)).toContainText('further left');
  await setNum(page, 'po-re', -5); await setNum(page, 'po-im', 3);
  await passed(page);
});

test('10 root locus: the motor loop crosses at the Routh gain; K of about 11.4 gives zeta 0.5', async ({ page }) => {
  await open(page, 'root-locus');
  await click(page, 'rl-loop-motor');
  await expect(page.locator('#tabBody')).toContainText('K = 1.227');
  await click(page, 'rl-loop-triple');
  await setNum(page, 'rl-k', 5);
  await expect(msg(page)).toContainText('raise K');
  await setNum(page, 'rl-k', 11.4);
  await passed(page);
});

test('11 Bode: margins agree with tab 5, and K of about 0.32 gives 45 degrees', async ({ page }) => {
  await open(page, 'bode');
  await expect(page.locator('#tabBody')).toContainText('12.3\u00d7');
  await setNum(page, 'bo-k', 0.32);
  await passed(page);
  await setNum(page, 'bo-delay', 0.002); // the check itself asks for no delay
  await expect(msg(page)).toContainText('no delay');
});

test('12 state space: the portrait names the behaviour; state feedback must be neither too slow nor too fast', async ({ page }) => {
  await open(page, 'state-space');
  await expect(page.locator('#tabBody')).toContainText('stable spiral');
  await setNum(page, 'ss-d', 0.5);
  await expect(page.locator('#tabBody')).toContainText('unstable spiral');
  await setNum(page, 'ss-b', -1);
  await expect(page.locator('#tabBody')).toContainText('saddle');
  await click(page, 'ss-part-feedback');
  await setNum(page, 'ss-w', 2.5);
  await expect(msg(page)).toContainText('too slow');
  await setNum(page, 'ss-w', 4.6);
  await expect(msg(page)).toContainText('limit');
  await setNum(page, 'ss-w', 6);
  await expect(msg(page)).toContainText('fell over');
  await setNum(page, 'ss-w', 3.7);
  await passed(page);
});

test('13 MPC: plan once misses with a wrong model, replanning with damping passes', async ({ page }) => {
  await open(page, 'mpc');
  await expect(msg(page)).toContainText('3 kg');
  await setNum(page, 'mp-m', 3);
  await expect(msg(page)).toContainText('overshoot');
  await click(page, 'mp-mode-once');
  await expect(msg(page)).toContainText('Switch to replanning');
  await click(page, 'mp-mode-replan');
  await setNum(page, 'mp-qv', 0.3);
  await setNum(page, 'mp-r', 0.003);
  await passed(page);
  // the time slider shows the plan made at that moment
  await setNum(page, 'mp-t', 1.2);
  await expect(page.locator('#tabBody')).toContainText('plan made at 1.2 s');
  await page.click(key('mp-limit-on'));
  await expect(page.locator('#tabBody')).toContainText('Past the limit');
});

test('14 MPC challenge: a short horizon hits the wall; no margin touches it; a long horizon with a margin parks', async ({ page }) => {
  await open(page, 'mpc-challenge');
  await expect(page.locator('#tabBody')).toContainText('It hit the wall');
  await expect(page.locator('#tabBody')).toContainText('shorter than the time it takes to stop');
  await setNum(page, 'mc-n', 10);
  await setNum(page, 'mc-r', 0.001);
  await expect(msg(page)).toContainText('Leave a margin');
  await setNum(page, 'mc-margin', 3);
  await expect(msg(page)).toContainText('margin is too big');
  await setNum(page, 'mc-margin', 0.5);
  await passed(page);
});

const fillNum = async (page, k, v) => { await page.fill(key(k), String(v)); await page.press(key(k), 'Enter'); };
const run = async (page, prefix) => {
  await click(page, `${prefix}-run`);
  await expect(page.locator('.outcome')).toBeVisible();
};

test('15 cornering: too fast fails, the limit passes, and runs are listed', async ({ page }) => {
  await open(page, 'cornering');
  await expect(page.locator('#tabBody')).toContainText('No runs yet');
  await fillNum(page, 'co-speed', 70);
  await run(page, 'co');
  await expect(page.locator('.outcome')).not.toContainText('held the line');
  await expect(msg(page)).toContainText('Fastest hold so far: none');
  await fillNum(page, 'co-speed', 62);
  await expect(page.locator('.stale')).toBeVisible(); // changed since the last run
  await run(page, 'co');
  await expect(page.locator('.outcome')).toContainText('held the line');
  await expect(page.locator('table.runs tbody tr')).toHaveCount(2);
  await passed(page);
});

test('15 cornering: worn rear tyres spin, worn front tyres run wide', async ({ page }) => {
  await open(page, 'cornering');
  await fillNum(page, 'co-speed', 60);
  await fillNum(page, 'co-gripR', 80);
  await run(page, 'co');
  await expect(page.locator('.outcome')).toContainText('spun');
  await fillNum(page, 'co-gripR', 100);
  await fillNum(page, 'co-gripF', 80);
  await run(page, 'co');
  await expect(page.locator('.outcome')).toContainText('ran wide');
});

test('16 lap: a long lookahead cuts corners, a very short one weaves, a moderate one passes', async ({ page }) => {
  await open(page, 'lap');
  await run(page, 'lp'); // default lookahead 10 m
  await expect(msg(page)).toContainText('more than 0.55 m');
  await fillNum(page, 'lp-lookahead', 1.5);
  await run(page, 'lp');
  await expect(msg(page)).toContainText('Last try (lookahead 1.5 m)');
  await expect(page.locator('#challengeBadge')).toHaveText('Not yet');
  await fillNum(page, 'lp-lookahead', 3);
  await run(page, 'lp');
  await passed(page);
});

test('16 lap: the replay can be scrubbed and the CSV holds the lap', async ({ page }) => {
  await open(page, 'lap');
  await run(page, 'lp');
  await fillNum(page, 'lp-t', 20);
  await expect(page.locator(key('lp-t'))).toHaveValue('20');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#exportCsv').click()]);
  const text = await (await dl.createReadStream()).toArray().then(chunks => Buffer.concat(chunks).toString());
  const lines = text.trim().split('\n');
  expect(lines[0]).toContain('line_error_m');
  expect(lines.length).toBeGreaterThan(1000);
});

test('17 speed planning: a cautious plan is too slow, a bold one passes', async ({ page }) => {
  await open(page, 'planning');
  await run(page, 'pl'); // defaults: 60% of the grip
  await expect(msg(page)).toContainText('Best clean lap so far');
  await fillNum(page, 'pl-grip', 90);
  await fillNum(page, 'pl-brake', 0.8);
  await run(page, 'pl');
  await passed(page);
  await fillNum(page, 'pl-grip', 130);
  await run(page, 'pl');
  await expect(page.locator('.outcome')).not.toHaveText('clean');
});

test('typing is not undone by an animation, and out-of-range numbers are clamped in the box', async ({ page }) => {
  await open(page, 'lap');
  await run(page, 'lp'); // starts a replay that redraws the tab 20 times a second
  await page.locator(key('lp-speed')).click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('999', { delay: 120 }); // slower than the redraws
  await expect(page.locator(key('lp-speed'))).toHaveValue('999');
  await page.keyboard.press('Enter');
  await expect(page.locator(key('lp-speed'))).toHaveValue('150'); // the maximum
  expect(decodeURIComponent(await page.evaluate(() => location.hash))).toContain('"speed":150');
});

test('a slider can be dragged: the plot follows while the drag goes on', async ({ page }) => {
  await open(page, 'second-order');
  const slider = page.locator(key('so-c'));
  const box = await slider.boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 4, y);
  await page.mouse.down();
  const seen = new Set();
  for (let i = 1; i <= 6; i++) {
    await page.mouse.move(box.x + 4 + (i * (box.width - 8)) / 6, y, { steps: 3 });
    seen.add(await page.locator(key('so-c-n')).inputValue());
  }
  await page.mouse.up();
  expect(seen.size, [...seen].join(' ')).toBeGreaterThanOrEqual(5);
  await expect(page.locator(key('so-c-n'))).toHaveValue('40');
});

test('Export CSV downloads the plotted data', async ({ page }) => {
  await open(page, 'first-order');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#exportCsv').click()]);
  const text = await (await dl.createReadStream()).toArray().then(chunks => Buffer.concat(chunks).toString());
  const lines = text.trim().split('\n');
  expect(lines[0]).toBe('t_s,capacitor_voltage_V');
  expect(lines.length).toBeGreaterThan(100);
  const last = lines.at(-1).split(',').map(Number);
  expect(last[1]).toBeCloseTo(5, 1);
});

test('a bad or out-of-date shared link resets the tab instead of breaking it', async ({ page }) => {
  test.setTimeout(180_000);
  const uncaught = [];
  page.on('pageerror', e => uncaught.push(String(e)));
  await page.goto('index.html');
  const ids = await page.$$eval('.sidebar a[data-tab]', as => as.map(a => a.dataset.tab));
  for (const id of ids) {
    await open(page, id);
    const hash = await page.evaluate(() => location.hash);
    if (!hash.includes('?s=')) continue;
    const good = JSON.parse(decodeURIComponent(hash.split('?s=')[1]));
    for (const k of Object.keys(good)) {
      for (const bad of [null, 'x', 7, [], {}]) {
        await page.evaluate(h => { location.hash = h; }, `#/${id}${state({ ...good, [k]: bad })}`);
        await page.waitForTimeout(15);
        const body = await page.locator('#tabBody').innerText();
        expect(body.trim().length, `${id} ${k}=${JSON.stringify(bad)}`).toBeGreaterThan(20);
        expect(body, `${id} ${k}=${JSON.stringify(bad)}`).not.toContain('This tab failed to load');
      }
    }
  }
  expect(uncaught, uncaught.join('\n')).toEqual([]);
  errors.length = 0; // the shell logs what it recovered from; uncaught errors are checked above
});

test('a link with values no control could set is clamped to the tab\'s limits, and draws promptly', async ({ page }) => {
  await page.goto('index.html');
  const ids = await page.$$eval('.sidebar a[data-tab]', as => as.map(a => a.dataset.tab));
  for (const id of ids) {
    const { defaults, limits } = await page.evaluate(async t => {
      const m = (await import(`./ui/tabs/${t}.js`)).default;
      return { defaults: m.defaults(), limits: m.limits };
    }, id);
    expect(limits, `${id} declares limits`).toBeTruthy();
    for (const extreme of [1e9, -1e9]) {
      const bad = Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, typeof v === 'number' ? extreme : typeof v === 'string' ? 'nonsense' : v]));
      bad.unknownKey = 1;
      const t0 = Date.now();
      await page.goto(`index.html#/${id}${state(bad)}`);
      await expect(page.locator(`.sidebar a[data-tab="${id}"]`)).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('#tabBody')).not.toBeEmpty();
      expect(Date.now() - t0, `${id} with ${extreme} draws within 5 s`).toBeLessThan(5000);
      await expect(page.locator('#tabBody')).not.toContainText('This tab failed to load');
      const kept = JSON.parse(decodeURIComponent(await page.evaluate(() => location.hash.split('?s=')[1])));
      expect(Object.keys(kept).sort(), `${id}: unknown keys are dropped`).toEqual(Object.keys(defaults).sort());
      for (const [k, lim] of Object.entries(limits)) {
        if (typeof lim[0] === 'number') {
          expect(kept[k], `${id}.${k}`).toBeGreaterThanOrEqual(Math.min(lim[0], lim[1]));
          expect(kept[k], `${id}.${k}`).toBeLessThanOrEqual(lim[1]);
        } else expect(lim, `${id}.${k}`).toContain(kept[k]);
      }
    }
  }
});

test('a run history in a link counts only for runs that really pass when run again', async ({ page }) => {
  // made-up history: a 75 km/h hold on the wet 50 m curve (the real limit is 62 km/h)
  const fakeCorner = { speed: 75, radius: 50, surface: 'wet', front: 55, gripF: 100, gripR: 100, outcome: 'holds', minV: 75, peakG: 0.6 };
  await open(page, 'cornering', state({ radius: 50, surface: 'wet', history: [fakeCorner] }));
  await expect(page.locator('#challengeBadge')).toHaveText('Not yet');
  await expect(msg(page)).toContainText('Fastest hold so far: none');
  // made-up history: a 20 m lookahead lap marked clean with a tiny error (it really cuts corners by 4 m)
  const fakeLap = { track: 'club', surface: 'dry', ctrl: 'pursuit', lookahead: 20, gain: 2, speed: 35, outcome: 'finished', time: 70, worst: 0.2, offTime: 0, spun: false };
  await open(page, 'lap', state({ history: [fakeLap] }));
  await expect(page.locator('#challengeBadge')).toHaveText('Not yet');
  // made-up history: a timid plan marked as a 30 s lap
  const fakePlan = { track: 'club', surface: 'dry', grip: 60, brake: 0.4, accel: 0.3, top: 120, outcome: 'finished', time: 30, worst: 0.3, offTime: 0, spun: false, peakG: 0.6 };
  await open(page, 'planning', state({ history: [fakePlan] }));
  await expect(page.locator('#challengeBadge')).toHaveText('Not yet');
  // a real passing run in a link is still shown as solved in the link, as before
  const realCorner = { ...fakeCorner, speed: 62, minV: 62 };
  await open(page, 'cornering', state({ radius: 50, surface: 'wet', history: [realCorner] }));
  await expect(page.locator('#challengeBadge')).toHaveText('Solved in link');
});

test('light/dark toggle switches the theme and remembers it', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await open(page, 'open-closed');
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await bg();
  await expect(page.locator('#themeToggle')).toHaveAttribute('aria-label', 'Switch to dark mode');
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await bg()).not.toBe(light);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('#themeToggle')).toHaveAttribute('aria-label', 'Switch to light mode');
  await page.locator('#themeToggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await bg()).toBe(light);
});

test('About page and Source link', async ({ page }) => {
  await page.goto('index.html');
  await expect(page.locator('.brand-sub')).not.toContainText('ECE');
  await expect(page.locator('#sourceBtn')).toHaveAttribute('href', 'https://github.com/interactive-hardware-interfacing/control-systems-lab');
  await page.locator('#aboutBtn').click();
  await expect(page.locator('#tabTitle')).toHaveText('About the Control Systems Lab');
  await expect(page.locator('#aboutBtn')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#challenge')).toBeHidden();
  // a section for every ready tab, each with "What it shows" and "How it is simulated"
  const ids = await page.$$eval('.sidebar a[data-tab]:not(.planned)', as => as.map(a => a.dataset.tab));
  for (const id of ids) {
    const sec = page.locator(`#about-${id}`);
    await expect(sec, id).toBeVisible();
  }
  await expect(page.locator('.about-page h3', { hasText: /how it is simulated/i })).toHaveCount(ids.length);
  // "Open tab" goes to the tab, and the tab tools come back
  await page.locator('#about-second-order a.link').click();
  await expect(page.locator('.sidebar a[data-tab="second-order"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#resetTab')).toBeVisible();
  await expect(page.locator('#aboutBtn')).not.toHaveAttribute('aria-current', 'page');
});

test('Report menu opens each issue form with the tab and page link filled in', async ({ page }) => {
  await open(page, 'second-order');
  await page.fill(key('so-c-n'), '3.3'); await page.press(key('so-c-n'), 'Enter');
  await page.locator('#reportBtn').click();
  const items = page.locator('#reportMenu a');
  await expect(items).toHaveCount(6);
  await expect(items.first()).toBeFocused();
  const here = await page.evaluate(() => location.href);
  const forms = ['1-typo.yml', '2-bug.yml', '3-wrong-result.yml', '4-challenge.yml', '5-idea.yml'];
  for (let i = 0; i < forms.length; i++) {
    const url = new URL(await items.nth(i).getAttribute('href'));
    expect(url.origin + url.pathname).toBe('https://github.com/interactive-hardware-interfacing/control-systems-lab/issues/new');
    expect(url.searchParams.get('template')).toBe(forms[i]);
    expect(url.searchParams.get('tab')).toBe('3. Second-order systems');
    expect(url.searchParams.get('page_link')).toBe(here); // carries the settings
    expect(here).toContain(encodeURIComponent('"c":3.3'));
    expect(await items.nth(i).getAttribute('target')).toBe('_blank');
  }
  await expect(items.last()).toHaveAttribute('href', /issues\/new\/choose$/);
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#reportMenu')).toBeHidden();
  await expect(page.locator('#reportBtn')).toBeFocused();
  // from the About page the tab field says so
  await page.goto('index.html#/about');
  await page.locator('#reportBtn').click();
  expect(new URL(await page.locator('#reportMenu a').first().getAttribute('href')).searchParams.get('tab')).toBe('About page');
  await page.locator('#tabTitle').click(); // clicking elsewhere closes it
  await expect(page.locator('#reportMenu')).toBeHidden();
});

test('no horizontal overflow on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('index.html');
  const ids = await page.$$eval('.sidebar a[data-tab]', as => as.map(a => a.dataset.tab));
  for (const id of [...ids, 'about']) {
    if (id === 'about') await page.goto('index.html#/about'), await expect(page.locator('#tabTitle')).toHaveText('About the Control Systems Lab');
    else await open(page, id);
    const runBtn = page.locator('[data-key$="-run"]');
    if (await runBtn.count()) { await runBtn.click(); await expect(page.locator('.outcome')).toBeVisible(); } // with results and a runs table
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(w, id).toBeLessThanOrEqual(390);
  }
});
