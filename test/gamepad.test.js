// Gamepad mapping logic (src/gamepad.js) with fake pad objects, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  readPads, padElement, padAmount, padSteering, steerToward, defaultPadButtons, padButtonName, padGuide,
} from '../src/gamepad.js';
import { kForward, kBackward, kLeft, kRight, kKickdown, kBrake, kFire, kMissile, kAbort, kPause, kFrameDuration } from '../src/state.js';

// A standard-mapping pad: 17 buttons, 4 axes. `pressed` maps button index -> value (1 for digital).
function fakePad({ pressed = {}, axes = [0, 0, 0, 0], connected = true, id = 'Fake Pad', index = 0, mapping = 'standard' } = {}) {
  const buttons = Array.from({ length: 17 }, (_, i) => {
    const value = pressed[i] ?? 0;
    return { pressed: value > 0.1, touched: value > 0, value };
  });
  return { id, index, connected, mapping, buttons, axes, timestamp: 0 };
}

const prefs = (over = {}) => ({ padButtons: defaultPadButtons(), padAnalog: 1, ...over });

test('no pad: nothing is pressed', () => {
  for (const pads of [[], [null, null, null, null], undefined]) {
    const s = readPads(pads);
    assert.equal(s.connected, false);
    for (let e = 0; e <= kPause; e++) assert.equal(padElement(s, prefs(), e), false);
    assert.equal(padSteering(s, prefs()), null);
    assert.equal(padAmount(s, prefs(), kForward), 0);
  }
});

test('default mapping', () => {
  const expect = { [kForward]: 7, [kBackward]: 6, [kLeft]: 14, [kRight]: 15, [kKickdown]: 0, [kBrake]: 1, [kFire]: 2, [kMissile]: 3, [kAbort]: 8, [kPause]: 9 };
  for (const [e, b] of Object.entries(expect)) {
    const s = readPads([fakePad({ pressed: { [b]: 1 } })]);
    for (let other = 0; other <= kPause; other++) assert.equal(padElement(s, prefs(), other), other === Number(e), `button ${b} element ${other}`);
  }
  assert.equal(padButtonName(7), 'RT / R2');
  assert.equal(padButtonName(-1), 'None');
  assert.equal(padButtonName(20), 'Button 20');
});

test('d-pad up/down are fixed alternates for forward/backward', () => {
  const p = prefs({ padButtons: defaultPadButtons().map(() => -1) });
  assert.equal(padElement(readPads([fakePad({ pressed: { 12: 1 } })]), p, kForward), true);
  assert.equal(padElement(readPads([fakePad({ pressed: { 13: 1 } })]), p, kBackward), true);
  assert.equal(padElement(readPads([fakePad({ pressed: { 14: 1 } })]), p, kLeft), true);
  assert.equal(padElement(readPads([fakePad({ pressed: { 7: 1 } })]), p, kForward), false);
});

test('remapped buttons', () => {
  const buttons = defaultPadButtons();
  buttons[kForward] = 0;
  buttons[kKickdown] = 5;
  const s = readPads([fakePad({ pressed: { 0: 1 } })]);
  assert.equal(padElement(s, prefs({ padButtons: buttons }), kForward), true);
  assert.equal(padElement(s, prefs({ padButtons: buttons }), kKickdown), false);
});

test('analog triggers set the throttle amount; digital mode gives 1', () => {
  const s = readPads([fakePad({ pressed: { 7: 0.55 } })]);
  assert.equal(padElement(s, prefs(), kForward), true);
  assert.ok(Math.abs(padAmount(s, prefs(), kForward) - 0.5) < 1e-9);
  assert.equal(padAmount(s, prefs({ padAnalog: 0 }), kForward), 1);
  assert.equal(padAmount(readPads([fakePad({ pressed: { 7: 1 } })]), prefs(), kForward), 1);
  // A resting trigger below the threshold isn't pressed.
  const rest = readPads([fakePad({ pressed: { 6: 0.05 } })]);
  assert.equal(padElement(rest, prefs(), kBackward), false);
  assert.deepEqual(rest.active, []);
});

test('stick: analog target with dead zone, or digital past half', () => {
  const at = (x) => readPads([fakePad({ axes: [x, 0, 0, 0] })]);
  assert.equal(padSteering(at(0.1), prefs()), null);
  assert.equal(padSteering(at(1), prefs()), 1);
  assert.ok(Math.abs(padSteering(at(-0.6), prefs()) + 0.5) < 1e-9);
  assert.equal(padSteering(at(1), prefs({ padAnalog: 0 })), null);
  assert.equal(padElement(at(-0.7), prefs({ padAnalog: 0 }), kLeft), true);
  assert.equal(padElement(at(-0.3), prefs({ padAnalog: 0 }), kLeft), false);
  assert.equal(padElement(at(-0.7), prefs(), kLeft), false); // analog mode steers through padSteering
});

test('several pads are merged; disconnected pads are ignored', () => {
  const s = readPads([fakePad({ pressed: { 0: 1 } }), null, fakePad({ pressed: { 3: 1 }, axes: [-0.9, 0, 0, 0] }), fakePad({ pressed: { 9: 1 }, connected: false })]);
  assert.equal(padElement(s, prefs(), kKickdown), true);
  assert.equal(padElement(s, prefs(), kMissile), true);
  assert.equal(padElement(s, prefs(), kPause), false);
  assert.equal(s.stickX, -0.9);
  assert.equal(s.ids.length, 2);
});

test('older API with numeric buttons', () => {
  const s = readPads([{ id: 'old', buttons: [0, 1, 0, 0, 0, 0, 0, 0.5], axes: [0, 0] }]);
  assert.equal(padElement(s, prefs(), kBrake), true);
  assert.ok(padAmount(s, prefs(), kForward) > 0.4);
});

// The keyboard steering in input.js, for comparison.
function keyboardSteer(steering, axState) {
  if (axState === 1) return Math.min(1, steering + (steering < 0 ? 8 : 3 * kFrameDuration));
  if (axState === -1) return Math.max(-1, steering - (steering > 0 ? 8 : 3 * kFrameDuration));
  return steering > 0 ? Math.max(0, steering - 8 * kFrameDuration) : Math.min(0, steering + 8 * kFrameDuration);
}

test('steerToward with full-lock targets matches keyboard steering', () => {
  let a = 0;
  let b = 0;
  const seq = [...Array(30).fill(1), ...Array(5).fill(0), ...Array(10).fill(-1), ...Array(40).fill(0), ...Array(3).fill(1), ...Array(20).fill(-1)];
  for (const ax of seq) {
    a = keyboardSteer(a, ax);
    b = steerToward(b, ax, kFrameDuration);
    assert.ok(Math.abs(a - b) < 1e-12, `${a} vs ${b}`);
  }
});

test('steerToward stops at partial targets and recenters at the keyboard rate', () => {
  let s = 0;
  for (let i = 0; i < 60; i++) s = steerToward(s, 0.4, kFrameDuration);
  assert.equal(s, 0.4);
  s = steerToward(s, 0.1, kFrameDuration);
  assert.ok(Math.abs(s - (0.4 - 8 * kFrameDuration)) < 1e-12);
  assert.equal(steerToward(0.4, -0.3, kFrameDuration), -0.3); // sign flip snaps, like the keyboard
});

test('pads without the standard mapping: only assigned buttons count, not axes or the d-pad', () => {
  const s = readPads([fakePad({ mapping: '', axes: [-1, 1, -1, 1], pressed: { 5: 1, 12: 1 } })]);
  assert.equal(s.nonStandard, true);
  assert.equal(padSteering(s, prefs()), null);
  for (const padAnalog of [0, 1]) for (const e of [kLeft, kRight, kForward]) assert.equal(padElement(s, prefs({ padAnalog }), e), false);
  const padButtons = defaultPadButtons();
  padButtons[kForward] = 5;
  assert.equal(padElement(s, prefs({ padButtons }), kForward), true);
  assert.equal(padAmount(s, prefs({ padButtons }), kForward), 1);
  // A standard pad next to it keeps working.
  const both = readPads([fakePad({ mapping: '', axes: [-1] }), fakePad({ index: 1, axes: [0.6, 0, 0, 0], pressed: { 12: 1 } })]);
  assert.ok(Math.abs(padSteering(both, prefs()) - 0.5) < 1e-9);
  assert.equal(padElement(both, prefs(), kForward), true);
});

test('tells which pads are connected and which are in use', () => {
  const s = readPads([fakePad(), null, fakePad({ index: 2, pressed: { 7: 1 } }), fakePad({ index: 3, axes: [0.9, 0, 0, 0] })]);
  assert.deepEqual(s.indexes, [0, 2, 3]);
  assert.deepEqual(s.active, [2, 3]);
});

test('the controls guide lists the assigned buttons', () => {
  const guide = (b) => Object.fromEntries(padGuide(b));
  const d = guide(defaultPadButtons());
  assert.equal(d.Steer, 'Left Stick, D-pad');
  assert.equal(d.Accelerate, 'RT / R2');
  assert.equal(d.Pause, 'Start / Options');
  const b = defaultPadButtons();
  b[kFire] = 5;
  b[kMissile] = -1;
  b[kLeft] = 4;
  const c = guide(b);
  assert.equal(c.Mine, 'RB / R1');
  assert.equal(c.Missile, 'None');
  assert.equal(c.Steer, 'Left Stick, D-pad, LB / L1 and D-pad Right');
});
