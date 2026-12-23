// Browser test of gamepad edge cases with fake pads: pads coming and going at the menu, while paused
// and in dialogs, two pads, pads without the standard mapping, and buttons held or mashed across
// screens. Each scenario gets its own page, a few at a time.
// Usage: node test/gamepad-edge.mjs [--headed]

import { chromium } from 'playwright';
import { startServer, state } from './smoke.mjs';
import { fakePads } from './fakepads.mjs';

const server = await startServer();
const browser = await chromium.launch({ channel: 'chrome', headless: !process.argv.includes('--headed'), args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [];
const results = [];

async function open() {
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } }); // own storage
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(fakePads);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.RD?.G?.data?.sprites && !window.RD.G.gameOn, null, { timeout: 15000 });
  await page.waitForTimeout(1200);
  const wait = (ms) => page.waitForTimeout(ms);
  const set = (props, name = 'fakePad') => page.evaluate(([n, p]) => Object.assign(window[n], p), [name, props]);
  const t = {
    page, wait, set,
    press: async (button, ms = 150) => {
      await set({ buttons: { [button]: 1 } });
      await wait(ms);
      await set({ buttons: {} });
      await wait(100);
    },
    started: async () => {
      await page.waitForFunction(() => window.RD.G.gameOn && window.RD.G.playerObj && window.RD.G.frameCount >= 1, null, { timeout: 15000 });
      await wait(1500);
    },
    running: async () => {
      const f = (await state(page)).frame;
      await wait(400);
      return (await state(page)).frame > f;
    },
    resumeByMouse: async () => {
      await page.locator('#screen').click();
      await wait(500);
    },
    dialogs: () => page.locator('.rd-dialog').count(),
    controls: async () => {
      await page.keyboard.press('p');
      await page.locator('[name=controls]').click();
    },
    padText: () => page.locator('[name=padStatus]').textContent(),
    close: () => context.close(),
  };
  return t;
}

const scenarios = {
  'pad unplugged at the menu does not pause the next game': async (t, ok) => {
    await t.press(0);
    await t.started();
    await t.press(7, 300);
    await t.page.keyboard.press('Escape');
    await t.page.waitForFunction(() => !window.RD.G.gameOn, null, { timeout: 15000 });
    await t.wait(4000); // game over animation and menu
    await t.set({ connected: false });
    await t.wait(200);
    await t.page.keyboard.press('s');
    await t.started();
    ok(await t.running());
  },
  'pad unplugged while paused: one click resumes for good': async (t, ok) => {
    await t.press(0);
    await t.started();
    await t.press(7, 300);
    await t.press(9);
    await t.wait(600);
    ok(!(await t.running()), 'paused');
    await t.set({ connected: false });
    await t.wait(200);
    await t.resumeByMouse();
    ok(await t.running(), 'resumed');
  },
  'two pads: only losing the one in use pauses': async (t, ok) => {
    await t.set({ connected: true }, 'fakePad2');
    await t.press(0);
    await t.started();
    await t.press(7, 300);
    await t.set({ connected: false }, 'fakePad2');
    await t.wait(300);
    ok(await t.running(), 'idle pad');
    await t.set({ connected: true }, 'fakePad2');
    await t.wait(200);
    await t.set({ connected: false });
    await t.wait(500);
    ok(!(await t.running()), 'pad in use');
    await t.resumeByMouse();
    ok(await t.running(), 'resumed');
  },
  'a non-standard pad resting at -1 does not steer': async (t, ok) => {
    await t.set({ mapping: '', axes: [-1, 0, 0, 0] });
    await t.page.keyboard.press('s');
    await t.started();
    ok((await t.page.evaluate(() => window.RD.G.playerObj.input.steering)) === 0);
  },
  'the dialog explains a non-standard pad': async (t, ok) => {
    await t.set({ mapping: '' });
    await t.controls();
    ok((await t.padText()).includes('not a standard gamepad'));
  },
  'the press that reveals a pad does not answer the dialog': async (t, ok) => {
    await t.set({ connected: false });
    await t.controls();
    ok((await t.padText()).includes('No gamepad found'), 'asks for a pad');
    for (const [button, name] of [[1, 'B'], [0, 'A']]) {
      await t.set({ connected: true, buttons: { [button]: 1 } });
      await t.wait(150);
      await t.set({ buttons: {} });
      await t.wait(400);
      ok((await t.dialogs()) === 2, `first ${name}`);
      if (name === 'B') await t.set({ connected: false });
      await t.wait(200);
    }
    await t.press(1);
    ok((await t.dialogs()) === 1, 'the next B cancels');
  },
  'the panel guide follows Configure Controls, also after a reload': async (t, ok) => {
    const mine = () => t.page.locator('[data-role=padGuide] dt:text-is("Mine") + dd').textContent();
    ok((await mine()) === 'X / Square', 'default');
    await t.controls();
    await t.page.locator('.rd-pad[data-el="6"]').click();
    await t.press(5);
    await t.page.locator('.rd-dialog [name=ok]').last().click();
    ok((await mine()) === 'X / Square', 'unchanged until Preferences is confirmed');
    await t.page.locator('.rd-dialog [name=ok]').click();
    ok((await mine()) === 'RB / R1', 'changed');
    await t.page.reload();
    await t.page.waitForFunction(() => document.querySelector('[data-role=padGuide] dd'), null, { timeout: 15000 });
    ok((await mine()) === 'RB / R1', 'after a reload');
  },
  'a new pad can be assigned with its first press': async (t, ok) => {
    await t.set({ connected: false });
    await t.controls();
    await t.page.locator('.rd-pad[data-el="0"]').click();
    await t.set({ connected: true, buttons: { 5: 1 } });
    await t.wait(200);
    ok((await t.page.locator('.rd-pad[data-el="0"]').textContent()) === 'RB / R1');
  },
  'Start held from the menu does not pause; pressed again it does': async (t, ok) => {
    await t.set({ buttons: { 9: 1 } });
    await t.started();
    ok(await t.running(), 'held');
    await t.set({ buttons: {} });
    await t.wait(200);
    await t.press(9);
    await t.wait(600);
    ok(!(await t.running()), 'pressed again');
  },
  'a pad start takes the keyboard back from the customization panel': async (t, ok) => {
    await t.page.locator('#rd-customize [name=lives]').focus();
    await t.press(0);
    await t.started();
    await t.page.keyboard.press('p');
    await t.wait(600);
    ok(!(await t.running()), 'P pauses');
  },
  'mashing A at game over does not accept the high-score name': async (t, ok) => {
    await t.press(0);
    await t.started();
    await t.page.evaluate(() => void Object.assign(window.RD.G, { playerScore: 4999999, displayScore: 4999999, extraLives: 1e6, endGame: true }));
    const name = t.page.locator('.rd-dialog input[type=text]');
    await name.waitFor({ timeout: 15000 });
    await t.press(0, 100);
    await t.press(0, 100);
    ok((await name.count()) === 1, 'early A');
    await t.wait(900);
    await t.press(0);
    ok((await name.count()) === 0, 'later A');
  },
};

const queue = Object.entries(scenarios);
const worker = async () => {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const [title, run] = next;
    const failed = [];
    let t;
    try {
      t = await open();
      await run(t, (cond, what = 'result') => cond || failed.push(what));
    } catch (e) {
      failed.push(String(e.message).split('\n')[0]);
    }
    await t?.close();
    results.push(!failed.length);
    console.log(`${failed.length ? 'FAIL' : 'ok  '} ${title}${failed.length ? `: ${failed.join(', ')}` : ''}`);
  }
};
try {
  await Promise.all([worker(), worker(), worker()]);
} finally {
  console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no page errors');
  await browser.close();
  server.close();
  if (errors.length || results.includes(false) || results.length !== Object.keys(scenarios).length) process.exitCode = 1;
}
