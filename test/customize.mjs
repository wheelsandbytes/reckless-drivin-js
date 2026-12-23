// Customization panel: the side panel next to the game. Picks a level, a vehicle, lives and
// add-ons, starts games and checks they apply (the level only as the starting level; vehicle and
// add-ons on every later level and after a respawn), that high scores are disabled (but not by the
// siren volume), that the game and panel never overlap, that the game's prefs/high-score storage
// is untouched, and that reset restores the defaults. Screenshots go to test/out/.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { launch, state } from './smoke.mjs';

const out = new URL('./out/', import.meta.url).pathname;
await mkdir(out, { recursive: true });
const { server, browser, page, errors } = await launch(process.argv.includes('--headed'));

const kAddOnLock = 1 << 3;
const kAddOnTurbo = 1 << 5;
const kAddOnSpikes = 1 << 6;
const kVehicle = 129;
const forced = kAddOnTurbo | kAddOnSpikes | kAddOnLock;
const P = '#rd-customize';
const G = (expr) => page.evaluate(`(() => { const G = window.RD.G; return ${expr}; })()`);
const atMenu = () => page.waitForFunction(() => window.RD?.G?.data?.sprites && !window.RD.G.gameOn && !document.querySelector('.rd-dialog') && document.querySelector('#rd-customize [data-role=status]')?.textContent, null, { timeout: 30000 });
const started = async () => {
  await page.waitForFunction(() => window.RD.G.gameOn && window.RD.G.playerObj && window.RD.G.frameCount > 30, null, { timeout: 15000 });
  await page.waitForTimeout(300);
};
const abort = async () => {
  await page.keyboard.press('Escape');
  await atMenu();
  await page.waitForTimeout(500);
};
const blur = () => page.evaluate(() => document.activeElement?.blur());
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('rd-customize')));
// The siren slider: its value, the percentage shown next to it, and whether it has the focus.
const siren = () => page.evaluate(() => {
  const el = document.querySelector('#rd-customize [name=sirenVolume]');
  return [el.value, document.querySelector('#rd-customize [data-role=sirenPercent]').textContent, document.activeElement === el];
});
const gameStorage = () => page.evaluate(() => localStorage.getItem('recklessDrivin.prefs'));
const statusText = () => page.textContent(`${P} [data-role=status]`);
const collapsed = () => page.evaluate(() => document.getElementById('rd-customize').classList.contains('rd-collapsed'));
// Game and panel must not overlap, and the game must keep 4:3 inside the window.
const checkLayout = async (label) => {
  const r = await page.evaluate(() => {
    const g = document.getElementById('game').getBoundingClientRect();
    const p = document.getElementById('rd-customize').getBoundingClientRect();
    return { g: { l: g.left, r: g.right, t: g.top, b: g.bottom, w: g.width, h: g.height }, p: { l: p.left, r: p.right, w: p.width }, winW: innerWidth, winH: innerHeight };
  });
  assert.ok(r.g.r <= r.p.l + 0.01, `${label}: game (right ${r.g.r}) overlaps panel (left ${r.p.l})`);
  assert.ok(r.g.l >= 0 && r.g.t >= -0.01 && r.g.b <= r.winH + 0.01 && r.p.r <= r.winW + 0.01, `${label}: off-window ${JSON.stringify(r)}`);
  assert.ok(Math.abs(r.g.w / r.g.h - 4 / 3) < 0.01, `${label}: aspect ${r.g.w / r.g.h}`);
  console.log(label, `game ${r.g.w.toFixed(0)}x${r.g.h.toFixed(0)} at x=${r.g.l.toFixed(0)}, panel ${r.p.w}px at x=${r.p.l}`);
  return r;
};
// Clicks the START plate (around game pixel 488,152) through the canvas's on-screen rect.
const clickStart = async () => {
  const b = await page.locator('#screen').boundingBox();
  await page.mouse.click(b.x + (488 / 640) * b.width, b.y + (152 / 480) * b.height);
};
// Drives off the road into the grass until a life is lost (as in flow.mjs).
const crash = async () => {
  await page.keyboard.down('ArrowUp');
  await page.keyboard.down('ArrowLeft');
  await page.waitForFunction(() => window.RD.G.playerDeathDelay > 0, null, { timeout: 15000 });
  await page.keyboard.up('ArrowUp');
  await page.keyboard.up('ArrowLeft');
};
// Moves the player onto the road just before the finish line (as in flow.mjs).
const teleportToFinish = () =>
  page.evaluate(() => {
    const G = window.RD.G;
    const y = G.levelData.levelEnd - 150;
    const r = Math.trunc(y / 2) * 4;
    const road = G.roadData;
    const p = G.playerObj;
    p.pos.x = road[r + 1] !== road[r + 2] ? (road[r] + road[r + 1]) / 2 : (road[r] + road[r + 3]) / 2;
    p.pos.y = y;
    p.dir = 0;
    p.velo = { x: 0, y: 30 };
    const up = G.trackUp.track;
    p.target = Math.max(1, up.findIndex((t) => t.y > y));
  });

try {
  await atMenu();
  await page.waitForTimeout(800);
  const prefsBefore = await gameStorage();

  // Panel visible next to the game, at defaults.
  assert.equal(await collapsed(), false);
  assert.equal(await saved(), null);
  assert.match(await statusText(), /High Scores are enabled/);
  assert.equal(await page.inputValue(`${P} [name=level]`), '1');
  assert.equal(await page.inputValue(`${P} [name=car]`), '128');
  assert.equal(await page.inputValue(`${P} [name=lives]`), '3');
  assert.equal((await page.$$(`${P} [name=addon]`)).length, 4);
  assert.equal((await page.$$(`${P} [name=level] option`)).length, 10);
  assert.equal(await G('G.sirenVolume'), 1);
  assert.deepEqual(await siren(), ['100', '100%', false]);
  assert.ok(await page.$eval(`${P} .rd-panel-body`, (b) => b.scrollWidth <= b.clientWidth), 'nothing sticks out of the panel');
  for (const [w, h] of [[800, 600], [1440, 900], [1200, 400], [700, 900]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(300);
    await checkLayout(`${w}x${h}`);
  }
  await page.setViewportSize({ width: 800, height: 600 });
  await page.waitForTimeout(300);

  // Invalid vehicle IDs and lives are reported and not saved.
  await page.fill(`${P} [name=car]`, '9999');
  assert.match(await page.textContent(`${P} [data-role=carError]`), /No such vehicle/);
  for (const bad of ['0', '100', 'x', '2.5']) {
    await page.fill(`${P} [name=lives]`, bad);
    assert.match(await page.textContent(`${P} [data-role=livesError]`), /Enter 1 to 99/, bad);
  }
  for (const name of ['mines', 'missiles']) {
    for (const bad of ['-1', '100', 'x', '2.5']) {
      await page.fill(`${P} [name=${name}]`, bad);
      assert.match(await page.textContent(`${P} [data-role=${name}Error]`), /Enter 0 to 99/, `${name} ${bad}`);
    }
  }
  assert.equal(await saved(), null);
  await page.screenshot({ path: join(out, 'customize-panel-invalid-800x600.png') });

  // The siren volume alone: saved, applied at once, and high scores stay on.
  await page.fill(`${P} [name=lives]`, '3');
  await page.fill(`${P} [name=car]`, '128');
  await page.fill(`${P} [name=mines]`, '0');
  await page.fill(`${P} [name=missiles]`, '0');
  assert.equal(await page.getByRole('slider', { name: 'Police siren volume', exact: true }).count(), 1);
  for (const v of [0, 35]) {
    await page.fill(`${P} [name=sirenVolume]`, String(v));
    assert.equal(await G('G.sirenVolume'), v / 100);
    assert.equal((await siren())[1], `${v}%`);
    assert.match(await statusText(), /High Scores are enabled/);
    assert.equal((await saved()).sirenVolume, v);
    await page.reload();
    await atMenu();
    assert.deepEqual(await siren(), [String(v), `${v}%`, false], 'kept after a reload');
    assert.equal(await G('G.sirenVolume'), v / 100);
  }
  await page.fill(`${P} [name=sirenVolume]`, '100');
  assert.equal(await G('G.sirenVolume'), 1);
  assert.equal(await saved(), null);
  // The older half-volume checkbox: checked becomes 50%, unchecked 100%.
  for (const [old, v] of [[true, 50], [false, 100]]) {
    await page.evaluate((quietSirens) => localStorage.setItem('rd-customize', JSON.stringify({ level: 1, quietSirens })), old);
    await page.reload();
    await atMenu();
    assert.deepEqual(await siren(), [String(v), `${v}%`, false], `quietSirens ${old}`);
    assert.equal(await G('G.sirenVolume'), v / 100);
    assert.match(await statusText(), /High Scores are enabled/);
    const c = await saved();
    assert.ok(old ? c.sirenVolume === 50 && !('quietSirens' in c) : c === null, 'saved in the new form');
  }
  await page.fill(`${P} [name=sirenVolume]`, '35');
  await page.waitForTimeout(800);

  // Level 9, vehicle 129, Turbo Engine + Spikes + Add-ons Lock; saved under its own key.
  await page.selectOption(`${P} [name=level]`, '9');
  await page.fill(`${P} [name=car]`, String(kVehicle));
  assert.equal(await page.textContent(`${P} [data-role=carError]`), '');
  for (const bit of [kAddOnTurbo, kAddOnSpikes, kAddOnLock]) await page.check(`${P} [name=addon][value="${bit}"]`);
  assert.match(await statusText(), /High Scores are disabled/);
  assert.deepEqual(await saved(), { level: 9, car: kVehicle, addOns: forced, lives: 3, mines: 0, missiles: 0, sirenVolume: 35, hiRes: true });
  for (const [w, h] of [[800, 600], [1440, 900], [640, 480]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(out, `customize-panel-${w}x${h}.png`) });
  }
  await page.setViewportSize({ width: 800, height: 600 });
  await page.waitForTimeout(300);

  // Keys typed in the panel don't reach the game (S would start it); Esc hands them back.
  await page.focus(`${P} [name=car]`);
  await page.keyboard.press('KeyS');
  await page.waitForTimeout(500);
  assert.equal(await G('G.gameOn'), false, 'S typed into the panel did not start a game');
  await page.fill(`${P} [name=car]`, String(kVehicle));
  await page.keyboard.press('Escape');
  await page.keyboard.press('KeyS');
  await started();
  let s = await state(page);
  console.log('started', s);
  assert.equal(s.level, 9);
  assert.equal(s.player.type, kVehicle);
  assert.equal(s.lives, 3);
  assert.equal((await G('G.playerAddOns')) & forced, forced);
  assert.equal(await G('G.lCheat'), true, 'high scores disabled');
  assert.ok(await G('!!G.spikeObj'), 'spikes are drawn');
  await page.screenshot({ path: join(out, 'customize-game.png') });

  // Changes made during a game wait for the next start (the siren volume applies at once).
  await page.selectOption(`${P} [name=level]`, '2');
  await page.uncheck(`${P} [name=addon][value="${kAddOnTurbo}"]`);
  await page.fill(`${P} [name=lives]`, '7');
  await page.fill(`${P} [name=mines]`, '12');
  await page.fill(`${P} [name=missiles]`, '7');
  await page.fill(`${P} [name=car]`, '128'); // the standard car dies reliably in the grass
  await page.fill(`${P} [name=sirenVolume]`, '100');
  await blur();
  assert.equal(await G('G.sirenVolume'), 1);
  assert.equal(await G('G.forcedAddOns'), forced);
  assert.equal(await G('G.playerLives'), 3);

  // A siren that is already playing follows the slider.
  const gains = await page.evaluate(async () => {
    const { PlaySound, BeQuiet, StartCarChannels } = await import('/src/sound.js');
    const made = [];
    const { createGain } = BaseAudioContext.prototype;
    BaseAudioContext.prototype.createGain = function () {
      const g = createGain.call(this);
      made.push(g);
      return g;
    };
    BeQuiet();
    PlaySound(window.RD.G.cameraObj.pos, { x: 0, y: 0 }, 1, 1, 131);
    BaseAudioContext.prototype.createGain = createGain;
    const slider = document.querySelector('#rd-customize [name=sirenVolume]');
    const read = {};
    for (const v of [100, 50, 0, 100]) {
      slider.value = v;
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      (read[v] ??= []).push(made.map((g) => g.gain.value));
    }
    BeQuiet();
    StartCarChannels();
    return read;
  });
  console.log('playing siren gains', JSON.stringify(gains));
  assert.equal(gains[100][0].length, 2);
  assert.ok(gains[100][0][0] > 0);
  assert.deepEqual(gains[100][1], gains[100][0]);
  assert.deepEqual(gains[50][0], gains[100][0].map((g) => Math.trunc(g * 128) / 256));
  assert.deepEqual(gains[0][0], [0, 0]);

  // Dragging the slider updates it on the way and gives the arrow keys back to the game on release,
  // even outside the slider. Arrow keys on the focused slider adjust it and don't reach the game.
  await page.evaluate(() => {
    window.gameKeys = [];
    window.addEventListener('keydown', (e) => window.gameKeys.push(e.code));
  });
  await page.locator(`${P} [name=sirenVolume]`).scrollIntoViewIfNeeded();
  const box = await page.locator(`${P} [name=sirenVolume]`).boundingBox();
  const midY = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width - 8, midY);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, midY, { steps: 4 });
  const [half, halfText, focused] = await siren();
  assert.ok(Math.abs(half - 50) <= 3, `dragged to the middle: ${half}`);
  assert.equal(halfText, `${half}%`);
  assert.equal(await G('G.sirenVolume'), half / 100);
  assert.equal(focused, true);
  await page.mouse.move(box.x - 60, midY - 40, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  assert.deepEqual(await siren(), ['0', '0%', false]);
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await siren(), ['0', '0%', false]);
  assert.deepEqual(await page.evaluate('window.gameKeys'), ['ArrowRight'], 'arrow keys drive again');
  await page.focus(`${P} [name=sirenVolume]`);
  for (const key of ['ArrowRight', 'ArrowUp', 'ArrowLeft']) await page.keyboard.press(key);
  assert.deepEqual(await siren(), ['1', '1%', true]);
  assert.equal(await G('G.sirenVolume'), 0.01);
  assert.deepEqual(await page.evaluate('window.gameKeys'), ['ArrowRight'], 'slider keys stay in the panel');
  await page.keyboard.press('Escape');
  assert.equal((await siren())[2], false, 'Esc leaves the slider');
  assert.equal(await G('G.gameOn'), true);
  await page.fill(`${P} [name=sirenVolume]`, '100');
  await blur();

  // Lose a life: the lock is used up, but every forced add-on (the lock too) is back on respawn.
  await page.evaluate(() => {
    const G = window.RD.G;
    G.playerAddOns &= ~(1 << 3); // as KillObject does with the lock
    G.playerDeathDelay = 0.1;
  });
  await page.waitForFunction(() => window.RD.G.playerDeathDelay === 0, null, { timeout: 15000 });
  await page.waitForTimeout(200);
  s = await state(page);
  assert.equal(s.player.type, kVehicle);
  assert.equal((await G('G.playerAddOns')) & forced, forced, 'add-ons back on after respawn');

  // Finish level 9: level 10 follows (the panel's level is only the start), same car and add-ons.
  await teleportToFinish();
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => window.RD.G.finishDelay > 0, null, { timeout: 10000 });
  await page.keyboard.up('ArrowUp');
  await page.waitForFunction(() => window.RD.G.levelID === 9 && !window.RD.G.finishDelay, null, { timeout: 60000 });
  await page.waitForTimeout(300);
  s = await state(page);
  console.log('level 10', s);
  assert.equal(s.level, 10);
  assert.equal(s.player.type, kVehicle);
  assert.equal((await G('G.playerAddOns')) & forced, forced, 'add-ons still on next level');

  // Game over with a top score: no high-score entry, and the game's own storage is as it was.
  await page.evaluate(() => {
    const G = window.RD.G;
    G.playerScore = 1e6;
    G.extraLives = 1e6 / 5000; // no extra lives for that score
    G.playerLives = 0; // out of lives: the game ends when the death delay runs out
    G.playerDeathDelay = 0.1;
  });
  await atMenu();
  await page.waitForTimeout(1500);
  assert.equal(await page.$('.rd-dialog'), null, 'no high score entry');
  assert.equal(await gameStorage(), prefsBefore, 'prefs and high scores untouched');

  // The next game uses the changes made during the last one: level 2, 7 lives, no turbo.
  await page.keyboard.press('KeyS');
  await started();
  s = await state(page);
  assert.equal(s.level, 2);
  assert.equal(s.player.type, 128);
  assert.equal(s.lives, 7);
  assert.equal((await G('G.playerAddOns')) & kAddOnTurbo, 0);
  assert.deepEqual(await G('[G.numMines, G.numMissiles]'), [12, 7]);
  await page.waitForTimeout(1500); // let the level-start effect finish
  await page.locator('#screen').screenshot({ path: join(out, 'customize-hud-12-mines-7-missiles.png') });
  // Fire one of each (Z drops a mine, X fires a missile).
  await page.keyboard.press('KeyZ');
  await page.waitForTimeout(200);
  await page.keyboard.press('KeyX');
  await page.waitForTimeout(200);
  assert.deepEqual(await G('[G.numMines, G.numMissiles]'), [11, 6]);
  await crash();
  await page.waitForTimeout(300);
  assert.equal((await state(page)).lives, 6, 'one life lost');
  // 99 lives plus an extra life: the two-digit HUD shows 99.
  await page.waitForFunction(() => window.RD.G.playerDeathDelay === 0, null, { timeout: 15000 });
  await page.evaluate(() => {
    const G = window.RD.G;
    G.playerLives = 99;
    G.playerScore = (G.extraLives + 1) * 5000 + 1;
  });
  await page.waitForFunction(() => window.RD.G.playerLives === 100, null, { timeout: 5000 });
  await page.waitForTimeout(300);
  await page.locator('#screen').screenshot({ path: join(out, 'customize-hud-100-lives.png') });
  // 99 mines and missiles, then a crate's +5: the counters just get a third digit, as in the
  // original (they're drawn as text, not fixed-width digits).
  await page.evaluate(() => {
    const G = window.RD.G;
    G.numMines = 99;
    G.numMissiles = 99;
  });
  await page.waitForTimeout(300);
  await page.locator('#screen').screenshot({ path: join(out, 'customize-hud-99-weapons.png') });
  await page.evaluate(() => {
    const G = window.RD.G;
    G.numMines += 5;
    G.numMissiles += 5;
  });
  await page.waitForTimeout(300);
  await page.locator('#screen').screenshot({ path: join(out, 'customize-hud-104-weapons.png') });
  assert.deepEqual(await G('[G.numMines, G.numMissiles]'), [104, 104]);
  await abort();

  // Lives only (everything else default) still disables high scores.
  await page.click(`${P} [name=reset]`);
  await page.fill(`${P} [name=lives]`, '5');
  assert.match(await statusText(), /High Scores are disabled/);
  // So do mines or missiles alone; 99 is accepted and saved.
  for (const name of ['mines', 'missiles']) {
    await page.click(`${P} [name=reset]`);
    await page.fill(`${P} [name=${name}]`, '99');
    assert.equal(await page.textContent(`${P} [data-role=${name}Error]`), '');
    assert.equal((await saved())[name], 99);
    assert.match(await statusText(), /High Scores are disabled/, name);
  }
  // Starting with 99 of each.
  await page.fill(`${P} [name=mines]`, '99');
  await blur();
  await page.keyboard.press('KeyS');
  await started();
  assert.deepEqual(await G('[G.numMines, G.numMissiles]'), [99, 99]);
  assert.equal(await G('G.lCheat'), true);
  await abort();

  // Reset to defaults clears the key, and the next game is the normal one.
  await page.fill(`${P} [name=sirenVolume]`, '35');
  await page.click(`${P} [name=reset]`);
  assert.equal(await saved(), null);
  assert.equal(await G('G.sirenVolume'), 1);
  assert.deepEqual(await siren(), ['100', '100%', false]);
  assert.match(await statusText(), /High Scores are enabled/);
  assert.equal(await page.inputValue(`${P} [name=level]`), '1');
  assert.equal(await page.inputValue(`${P} [name=car]`), '128');
  assert.equal(await page.inputValue(`${P} [name=lives]`), '3');
  assert.equal(await page.inputValue(`${P} [name=mines]`), '0');
  assert.equal(await page.inputValue(`${P} [name=missiles]`), '0');
  assert.equal((await page.$$(`${P} input[type=checkbox]:checked:not([name=hiRes])`)).length, 0);
  assert.equal(await page.isChecked(`${P} [name=hiRes]`), true);
  await blur();
  await page.keyboard.press('KeyS');
  await started();
  s = await state(page);
  assert.equal(s.level, 1);
  assert.equal(s.player.type, 128);
  assert.equal(s.lives, 3);
  assert.deepEqual(await G('[G.numMines, G.numMissiles]'), [0, 0]);
  assert.equal(await G('G.playerAddOns'), 0);
  assert.equal(await G('G.lCheat'), false, 'high scores enabled again');
  await abort();

  // The Option-click testing dialog still works as before.
  await page.keyboard.down('Alt');
  await page.keyboard.press('KeyS');
  await page.keyboard.up('Alt');
  await page.waitForSelector('.rd-dialog [name=level]');
  assert.equal(await page.inputValue('.rd-dialog [name=level]'), '1');
  assert.equal(await page.inputValue('.rd-dialog [name=car]'), '128');
  await page.fill('.rd-dialog [name=level]', '2');
  await page.click('.rd-dialog button');
  await started();
  assert.equal((await state(page)).level, 2);
  assert.equal(await G('G.lCheat'), true);
  await abort();

  // Mouse mapping with the panel open: clicking START through the scaled canvas starts a game.
  await clickStart();
  await started();
  await abort();

  // Collapsing: the game gets the width, clicks still map, and the state is remembered.
  await page.click(`${P} .rd-tab`);
  await page.waitForTimeout(300);
  const r = await checkLayout('collapsed');
  assert.ok(r.p.w < 40, 'collapsed to a tab');
  await page.screenshot({ path: join(out, 'customize-collapsed-800x600.png') });
  await clickStart();
  await started();
  await abort();
  await page.reload();
  await atMenu();
  assert.equal(await collapsed(), true, 'collapsed state remembered');
  await page.click(`${P} .rd-tab`);
  await page.waitForTimeout(300);
  await checkLayout('expanded again');

  // A narrow window with no saved choice starts collapsed.
  await page.evaluate(() => localStorage.removeItem('rd-customize-collapsed'));
  await page.setViewportSize({ width: 500, height: 600 });
  await page.reload();
  await atMenu();
  assert.equal(await collapsed(), true, 'narrow window starts collapsed');
  await checkLayout('narrow');
  await page.screenshot({ path: join(out, 'customize-narrow-500x600.png') });
  await page.setViewportSize({ width: 800, height: 600 });

  // Invalid saved values count as the defaults.
  for (const bad of ['{"level":"x","car":1.5,"addOns":null,"lives":0}', 'not json']) {
    await page.evaluate((v) => localStorage.setItem('rd-customize', v), bad);
    await page.reload();
    await atMenu();
    assert.match(await statusText(), /High Scores are enabled/, bad);
  }
  await page.waitForTimeout(500);
  await page.keyboard.press('KeyS');
  await started();
  assert.equal(await G('G.lCheat'), false);
  assert.equal((await state(page)).level, 1);
  assert.equal((await state(page)).lives, 3);
  await abort();
  assert.equal(await gameStorage(), prefsBefore, 'prefs and high scores untouched');

  // ?scale=off: the panel sits to the right of the fixed 640x480 game.
  await page.evaluate(() => localStorage.setItem('rd-customize-collapsed', '0'));
  await page.setViewportSize({ width: 1000, height: 600 });
  await page.goto(new URL('/?scale=off', page.url()).href);
  await atMenu();
  const off = await checkLayout('scale=off');
  assert.equal(off.g.w, 640);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(out, 'customize-scale-off-1000x600.png') });
  await clickStart();
  await started();

  console.log('customize test passed');
} finally {
  const errs = errors.filter((e) => !e.includes('404'));
  console.log(errs.join('\n') || 'no errors');
  await browser.close();
  server.close();
  if (errs.length) process.exitCode = 1;
}
