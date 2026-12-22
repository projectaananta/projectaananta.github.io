#!/usr/bin/env node
/**
 * Drives Two Blades headlessly: opens /play/?tbtest in headless Chrome, waits for the room
 * to load, starts a match, runs a scenario against window.__room and prints the result,
 * the game state, the tail of the event log and any console errors as JSON.
 *
 * Needs playwright-core installed in the folder you run it from (it's resolved from the
 * current directory, not from this file), and Chrome or Chromium:
 *
 *   npm i playwright-core
 *   node tb-run.mjs [--url http://localhost:4321] [--weapon 0-4] [--scenario file.js]
 *                   [--log 40] [--chrome /usr/bin/google-chrome]
 *
 * A scenario file is the body of an async function that receives `r` (window.__room) and
 * returns what to print, e.g.:   r.sim(3); r.press('j'); r.sim(1); return r.st;
 * See ../references/tbtest-api.md for what `r` offers.
 *
 * Exit code: 0 when the scenario ran and the page logged no errors, 1 otherwise.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};

const BASE = opt('url', 'http://localhost:4321').replace(/\/+$/, '');
const WEAPON = opt('weapon', null);
const LOG_LINES = Number(opt('log', 40));
const CHROME =
  opt('chrome', null) ??
  [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => fs.existsSync(p));

// The default: let the guards walk in, strike six times, parry, dodge, settle.
const DEFAULT_SCENARIO = `
  r.sim(3);
  for (let i = 0; i < 6; i++) { r.press('j'); r.sim(0.6); }
  r.press('k'); r.sim(1);
  r.press(' '); r.sim(1);
  r.sim(3);
  return { guards: r.soldiers.map((s) => ({ slot: s.slot, st: s.st, hp: s.hp })) };
`;
const scenarioFile = opt('scenario', null);
const scenario = scenarioFile
  ? fs.readFileSync(path.resolve(scenarioFile), 'utf8')
  : DEFAULT_SCENARIO;

let chromium;
try {
  ({ chromium } = createRequire(path.join(process.cwd(), 'noop.js'))('playwright-core'));
} catch {
  console.error(
    'playwright-core not found in this folder. Run `npm i playwright-core` here first.'
  );
  process.exit(1);
}
if (!CHROME) {
  console.error('No Chrome or Chromium found. Pass --chrome <path>.');
  process.exit(1);
}

// SwiftShader gives headless Chrome a software WebGL, enough for the room to run.
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const errors = [];
let code = 0;
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // Skip the site's first-visit intro, which would cover the page.
  await ctx.addInitScript(() => localStorage.setItem('aananta-boot', '1'));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  const t0 = Date.now();
  await page.goto(`${BASE}/play/?tbtest`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () => {
      const go = document.querySelector('[data-play-go]');
      return go && !go.disabled;
    },
    null,
    { timeout: 120_000 }
  );
  const loadMs = Date.now() - t0;
  await page.click('[data-play-go]');

  const out = await page.evaluate(
    async ({ body, weapon, logLines }) => {
      const r = globalThis.__room;
      if (!r) return { error: 'window.__room is missing: is ?tbtest in the URL?' };
      if (weapon !== null) r.setWeapon(Number(weapon));
      let result;
      try {
        result = await new Function('r', `return (async () => { ${body} })();`)(r);
      } catch (e) {
        return { error: String(e && e.stack ? e.stack : e) };
      }
      return { result, state: r.st, log: r.log.slice(-logLines) };
    },
    { body: scenario, weapon: WEAPON, logLines: LOG_LINES }
  );

  console.log(JSON.stringify({ loadMs, ...out, errors }, null, 2));
  if (out.error || errors.length) code = 1;
} catch (e) {
  console.error(String(e));
  code = 1;
} finally {
  await browser.close();
}
process.exit(code);
