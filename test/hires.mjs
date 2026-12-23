// High-resolution graphics: replays the same game (fixed random seed, clock and key presses) with
// them on and off, and checks that the simulation is identical, that play uses the larger canvas and
// menus don't, and that the panel's checkbox applies at once and is remembered. Screenshots go to
// test/out/. With --baseline=<url> it also checks that "off" draws exactly the same 640x480 frames
// as another copy of the game (e.g. main, served separately).
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { launch, hidePads } from './smoke.mjs';

const out = new URL('./out/', import.meta.url).pathname;
await mkdir(out, { recursive: true });
const { server, browser, page, errors } = await launch(process.argv.includes('--headed'));
const base = page.url();
const baseline = process.argv.find((a) => a.startsWith('--baseline='))?.slice(11);
const P = '#rd-customize';
const atMenu = (p) => p.waitForFunction(() => window.RD?.G?.data?.sprites && !window.RD.G.gameOn && document.querySelector('#rd-customize [data-role=status]')?.textContent, null, { timeout: 30000 });

// Runs in the page before the game: a seeded Math.random, a clock that moves 1/60 s per animation
// frame, scripted keys, and a record of the state (and a hash of the 640x480 frame) at every tick.
function lockstep({ frames, hiRes }) {
  if (!hiRes) localStorage.setItem('rd-customize', JSON.stringify({ hiRes: false }));
  let seed = 12345;
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let now = 1000;
  performance.now = () => now;
  const raf = window.requestAnimationFrame.bind(window);
  let queue = [];
  window.requestAnimationFrame = (cb) => queue.push(cb);
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true }));
  const keys = { 5: ['keydown', 'ArrowUp'], 200: ['keydown', 'ArrowLeft'], 212: ['keyup', 'ArrowLeft'], 300: ['keydown', 'Space'], 330: ['keyup', 'Space'], 420: ['keydown', 'ArrowRight'], 440: ['keyup', 'ArrowRight'] };
  const trace = (window.__trace = {});
  const tick = () => {
    const G = window.RD?.G;
    if (G?.gameOn && G.playerObj && G.frameCount <= frames && !trace[G.frameCount]) {
      const objs = [];
      for (let o = G.firstObj.next; o !== G.firstObj; o = o.next) objs.push(o.pos.x, o.pos.y, o.dir, o.frame);
      let hash = 0;
      const { front } = window.RD.screen;
      for (let i = 0; i < front.length; i++) hash = (Math.imul(hash, 31) + front[i]) | 0;
      trace[G.frameCount] = { sim: JSON.stringify([objs, G.playerScore, G.playerLives, G.gameTime]), hash };
      if (keys[G.frameCount]) key(...keys[G.frameCount]);
    }
    if (G?.frameCount > frames && G.gameOn) return; // done: freeze
    now += 1000 / 60;
    const q = queue;
    queue = [];
    for (const cb of q) cb(now);
    raf(tick);
  };
  raf(tick);
}

async function replay(url, hiRes, frames = 900) {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.addInitScript(hidePads);
  await p.addInitScript(lockstep, { frames, hiRes });
  await p.goto(url);
  await atMenu(p);
  await p.waitForTimeout(500);
  await p.keyboard.press('KeyS');
  await p.waitForFunction((n) => window.RD.G.gameOn && window.RD.G.frameCount > n, frames, { timeout: 60000, polling: 100 });
  const trace = await p.evaluate(() => window.__trace);
  await p.close();
  return trace;
}

const compare = (a, b, field) => {
  const ticks = Object.keys(a).filter((n) => b[n]);
  assert.ok(ticks.length > 800, `only ${ticks.length} ticks in common`);
  for (const n of ticks) assert.ok(a[n][field] === b[n][field], `${field} differs at tick ${n}`);
  return ticks.length;
};

const shown = () => page.evaluate(() => {
  const c = document.getElementById('screen-hires');
  return { on: getComputedStyle(c).display !== 'none', width: c.width };
});
const shot = (name) => page.locator('#game').screenshot({ path: join(out, `hires-${name}.png`) });
const start = async () => {
  await page.keyboard.press('KeyS');
  await page.waitForFunction(() => window.RD.G.gameOn && window.RD.G.frameCount > 30, null, { timeout: 15000 });
};

try {
  const on = await replay(base, true);
  const off = await replay(base, false);
  console.log('simulation identical on/off:', compare(on, off, 'sim'), 'ticks');
  if (baseline) {
    const other = await replay(baseline, false);
    console.log('simulation identical to baseline:', compare(off, other, 'sim'), 'ticks');
    console.log('640x480 frames identical to baseline:', compare(off, other, 'hash'), 'ticks');
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await atMenu(page);
  await page.waitForTimeout(800);
  assert.equal((await shown()).on, false, 'menu uses the original canvas');
  assert.equal(await page.isChecked(`${P} [name=hiRes]`), true, 'on by default');
  await start();
  await shot('slide-in');
  await page.waitForTimeout(1500);
  assert.deepEqual(await shown(), { on: true, width: 1280 });
  await shot('on');
  // The checkbox applies at once and keeps high scores.
  await page.uncheck(`${P} [name=hiRes]`);
  await page.waitForTimeout(200);
  assert.equal((await shown()).on, false);
  await shot('off');
  assert.match(await page.textContent(`${P} [data-role=status]`), /High Scores are enabled/);
  await page.check(`${P} [name=hiRes]`);
  await page.waitForTimeout(200);
  assert.equal((await shown()).on, true);
  await page.evaluate(() => document.activeElement?.blur());

  // Pause shows its picture, then play goes on.
  await page.keyboard.press('KeyP');
  await page.waitForTimeout(800);
  assert.equal((await shown()).on, false);
  await page.locator('#screen').click({ force: true });
  await page.waitForTimeout(400);
  assert.equal((await shown()).on, true);

  // Level finished board (text and panel layer), next level, game over animation.
  await page.evaluate(() => {
    const { G } = window.RD;
    const y = G.levelData.levelEnd - 100;
    const r = Math.trunc(y / 2) * 4;
    Object.assign(G.playerObj.pos, { x: (G.roadData[r] + G.roadData[r + 1]) / 2, y });
    G.playerObj.velo = { x: 0, y: 40 };
    G.playerObj.dir = 0;
  });
  await page.waitForFunction(() => window.RD.G.finishDelay > 6.5, null, { timeout: 20000 });
  await shot('level-finished');
  await page.waitForFunction(() => window.RD.G.levelID === 1 && !window.RD.G.finishDelay && window.RD.G.frameCount > 60, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await shot('level-2');
  await page.evaluate(() => {
    window.RD.G.playerScore = 0;
    window.RD.G.endGame = true;
  });
  await page.waitForTimeout(1200);
  assert.equal((await shown()).on, true, 'game over animation stays sharp');
  await shot('game-over');
  await page.waitForFunction(() => !window.RD.G.gameOn, null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  assert.equal((await shown()).on, false, 'back at the menu');

  // Off is remembered; a 1:1 view has no extra pixels to use, so it stays at 640x480.
  if (await page.$('.rd-dialog')) await page.keyboard.press('Enter');
  await page.uncheck(`${P} [name=hiRes]`);
  await page.reload();
  await atMenu(page);
  assert.equal(await page.isChecked(`${P} [name=hiRes]`), false);
  await page.click(`${P} [name=reset]`);
  assert.equal(await page.isChecked(`${P} [name=hiRes]`), true);
  await page.goto(`${base}?scale=off`);
  await atMenu(page);
  await page.waitForTimeout(800);
  await start();
  await page.waitForTimeout(1200);
  assert.equal((await shown()).on, false);
  console.log('high-resolution test passed');
} finally {
  const errs = errors.filter((e) => !e.includes('404'));
  console.log(errs.join('\n') || 'no errors');
  await browser.close();
  server.close();
  if (errs.length) process.exitCode = 1;
}
