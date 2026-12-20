// Browser test with a fake gamepad: menu start, analog/digital driving, pause/resume, disconnect,
// Configure Controls. The pad is injected by replacing navigator.getGamepads before the game loads.
// Usage: node test/gamepad.mjs [--headed]

import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { startServer, state } from './smoke.mjs';

const out = new URL('./out/', import.meta.url).pathname;
await mkdir(out, { recursive: true });
const server = await startServer();
const browser = await chromium.launch({ channel: 'chrome', headless: !process.argv.includes('--headed'), args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
await page.addInitScript(() => {
  // window.fakePad.buttons: index -> value; .axes; .connected.
  window.fakePad = { connected: true, buttons: {}, axes: [0, 0, 0, 0] };
  navigator.getGamepads = () => {
    const f = window.fakePad;
    if (!f.connected) return [null, null, null, null];
    const buttons = Array.from({ length: 17 }, (_, i) => ({ value: f.buttons[i] ?? 0, pressed: (f.buttons[i] ?? 0) > 0.1, touched: false }));
    return [{ id: 'Fake Standard Pad', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(), buttons, axes: [...f.axes] }, null, null, null];
  };
});
await page.goto(`http://127.0.0.1:${server.address().port}/`);
const shot = (name) => page.locator('#game').screenshot({ path: join(out, `${name}.png`) });
const pad = (fn) => page.evaluate(fn);
const press = async (button, ms = 150) => {
  await page.evaluate((b) => (window.fakePad.buttons[b] = 1), button);
  await page.waitForTimeout(ms);
  await page.evaluate((b) => (window.fakePad.buttons[b] = 0), button);
  await page.waitForTimeout(100);
};
const input = () => page.evaluate(() => ({ ...window.RD.G.playerObj.input }));
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` ${detail}` : ''}`);
};

try {
  await page.waitForFunction(() => window.RD?.G?.data?.sprites && !window.RD.G.gameOn, null, { timeout: 15000 });
  await page.waitForTimeout(1200);

  // Configure Controls: open with the keyboard, assign RB to Forward, toggle analog off and on.
  await page.keyboard.press('p');
  await page.locator('[name=controls]').click();
  await shot('pad-01-configure');
  check('column header', (await page.locator('.rd-head .rd-pad').textContent()) === 'Gamepad');
  check('dialog shows the pad', (await page.locator('[name=padStatus]').textContent()).includes('Fake Standard Pad'));
  await page.locator('.rd-pad[data-el="0"]').click();
  await press(5);
  check('pad button assigned', (await page.locator('.rd-pad[data-el="0"]').textContent()) === 'RB / R1');
  await page.locator('.rd-pad[data-el="0"]').click();
  await page.keyboard.press('Delete');
  check('Delete clears it', (await page.locator('.rd-pad[data-el="0"]').textContent()) === 'None');
  await page.locator('[name=defaults]').click();
  check('Defaults restores RT', (await page.locator('.rd-pad[data-el="0"]').textContent()) === 'RT / R2');
  await press(0); // A: OK in Configure Controls
  check('A confirms Configure Controls', (await page.locator('.rd-dialog').count()) === 1);
  await press(0); // A: OK in Preferences
  await page.waitForTimeout(800);
  check('A confirms Preferences', (await page.locator('.rd-dialog').count()) === 0);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('recklessDrivin.prefs')));
  check('pad prefs saved', JSON.stringify(saved.padButtons) === '[7,6,14,15,0,1,2,3,8,9]' && saved.padAnalog === 1);

  // Start from the menu with A.
  await press(0);
  await page.waitForFunction(() => window.RD.G.gameOn && window.RD.G.frameCount > 30, null, { timeout: 15000 });
  check('A starts a game', true);

  // Half trigger: throttle input follows the trigger.
  await pad(() => (window.fakePad.buttons[7] = 0.55));
  await page.waitForTimeout(1000);
  const half = await input();
  check('half RT gives half throttle', Math.abs(half.throttle - 0.5) < 0.01, `throttle ${half.throttle.toFixed(3)}`);
  await pad(() => (window.fakePad.buttons[7] = 1));
  await page.waitForTimeout(2000);
  const full = await state(page);
  check('full RT drives', full.player.speed > 30, `speed ${full.player.speed}`);
  await shot('pad-02-driving');

  // Half stick left: steering settles at (0.5 - 0.2) / 0.8 = 0.375.
  await pad(() => (window.fakePad.axes[0] = -0.5));
  await page.waitForTimeout(400);
  const steer = await input();
  check('half stick steers partially', Math.abs(steer.steering + 0.375) < 1e-6, `steering ${steer.steering}`);
  await pad(() => (window.fakePad.axes[0] = 0));
  await page.waitForTimeout(300);
  check('stick release recenters', (await input()).steering === 0);
  await shot('pad-03-steered');

  // D-pad right is digital: full lock.
  await pad(() => (window.fakePad.buttons[15] = 1));
  await page.waitForTimeout(500);
  check('d-pad right steers fully', (await input()).steering === 1);
  await pad(() => (window.fakePad.buttons[15] = 0));

  // Start pauses; A resumes.
  await pad(() => (window.fakePad.buttons[7] = 0));
  await press(9);
  await page.waitForTimeout(800);
  const f1 = (await state(page)).frame;
  await page.waitForTimeout(500);
  check('Start pauses', (await state(page)).frame === f1);
  await shot('pad-04-paused');
  await press(0);
  await page.waitForTimeout(800);
  check('A resumes', (await state(page)).frame > f1);

  // Unplugging the pad that was in use pauses; Start resumes after it's back.
  await pad(() => (window.fakePad.connected = false));
  await page.waitForTimeout(800);
  const f2 = (await state(page)).frame;
  await page.waitForTimeout(500);
  check('disconnect pauses', (await state(page)).frame === f2);
  await pad(() => (window.fakePad.connected = true));
  await page.waitForTimeout(200);
  await press(9);
  await page.waitForTimeout(800);
  const f3 = (await state(page)).frame;
  await page.waitForTimeout(300);
  check('Start resumes and stays resumed', (await state(page)).frame > f3);

  // Digital mode: the stick presses Left past half way.
  await page.evaluate(() => (window.RD.G.prefs.padAnalog = 0));
  await pad(() => (window.fakePad.axes[0] = -0.7));
  await page.waitForTimeout(500);
  check('digital stick steers fully', (await input()).steering === -1);
  await pad(() => (window.fakePad.axes[0] = -0.3));
  await page.waitForTimeout(300);
  check('digital stick dead zone', (await input()).steering === 0);
  await page.evaluate(() => (window.RD.G.prefs.padAnalog = 1));
  await pad(() => (window.fakePad.axes[0] = 0));

  // Keyboard still works with a pad connected.
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(500);
  check('keyboard steers with a pad connected', (await input()).steering === -1);
  await page.keyboard.up('ArrowLeft');

  // Back aborts the game.
  await press(8);
  await page.waitForFunction(() => !window.RD.G.gameOn, null, { timeout: 15000 });
  check('Back aborts', true);
} finally {
  console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no console errors');
  await browser.close();
  server.close();
  if (errors.length || results.includes(false)) process.exitCode = 1;
}
