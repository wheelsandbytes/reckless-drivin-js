// Gamepad support (an addition; the original had USB gamepad support on OS X through HID). The pad
// is read once per simulation tick from input.js, and combined with the keyboard there. Everything
// here is plain functions over pad snapshots, so it can be tested with fake pad objects.

import {
  kForward, kBackward, kLeft, kRight, kKickdown, kBrake, kFire, kMissile, kAbort, kPause, kNumElements,
} from './state.js';

// Standard Gamepad mapping (https://w3c.github.io/gamepad/#remapping) button indices.
export const kPadA = 0;
export const kPadB = 1;
export const kPadStart = 9;
const kPadDpadUp = 12;
const kPadDpadDown = 13;
const kPadDpadLeft = 14;
const kPadDpadRight = 15;

const padButtonNames = [
  'A / Cross', 'B / Circle', 'X / Square', 'Y / Triangle', 'LB / L1', 'RB / R1', 'LT / L2', 'RT / R2',
  'Back / Share', 'Start / Options', 'Left Stick', 'Right Stick', 'D-pad Up', 'D-pad Down', 'D-pad Left',
  'D-pad Right', 'Home',
];

export function padButtonName(button) {
  if (button < 0) return 'None';
  return padButtonNames[button] ?? `Button ${button}`;
}

// Default button per game element (indexed like prefs.keyCodes).
const defaultButtons = {
  [kForward]: 7, // RT
  [kBackward]: 6, // LT
  [kLeft]: kPadDpadLeft,
  [kRight]: kPadDpadRight,
  [kKickdown]: 0, // A
  [kBrake]: 1, // B (handbrake)
  [kFire]: 2, // X (mine)
  [kMissile]: 3, // Y
  [kAbort]: 8, // Back
  [kPause]: kPadStart,
};

export function defaultPadButtons() {
  return Array.from({ length: kNumElements }, (_, e) => defaultButtons[e] ?? -1);
}

// Like the arrow keys on the keyboard, these always work in addition to the assigned buttons.
// The left stick also always steers (see padElement and padSteering).
const alternates = {
  [kForward]: [kPadDpadUp],
  [kBackward]: [kPadDpadDown],
  [kLeft]: [kPadDpadLeft],
  [kRight]: [kPadDpadRight],
};

// The controls guide in the customization panel: [action, buttons] rows for the assigned buttons.
export function padGuide(padButtons) {
  const name = (element) => padButtonName(padButtons[element] ?? -1);
  const dpadSteers = [kLeft, kRight].every((e) => (padButtons[e] ?? -1) < 0 || alternates[e].includes(padButtons[e]));
  return [
    ['Start game', 'A / Cross'],
    ['Steer', dpadSteers ? 'Left Stick, D-pad' : `Left Stick, D-pad, ${name(kLeft)} and ${name(kRight)}`],
    ['Accelerate', name(kForward)],
    ['Brake, reverse', name(kBackward)],
    ['Kickdown', name(kKickdown)],
    ['Handbrake', name(kBrake)],
    ['Mine', name(kFire)],
    ['Missile', name(kMissile)],
    ['Pause', name(kPause)],
    ['Abort', name(kAbort)],
  ];
}

const kButtonThreshold = 0.1; // analog buttons (triggers) count as pressed above this
const kStickDeadZone = 0.2; // analog steering ignores the stick inside this
const kStickDigital = 0.5; // without analog steering, the stick presses Left/Right past this

const buttonValue = (b) => (typeof b === 'number' ? b : (b?.value ?? 0));
const buttonPressed = (b) => (typeof b === 'number' ? b > kButtonThreshold : !!b && (b.pressed || b.value > kButtonThreshold));

// indexes: connected pads; active: the ones with a button or the stick in use; nonStandard: whether
// any pad lacks the standard mapping; standardPressed: buttons held on pads that have it.
export function newPadState() {
  return {
    connected: false, ids: [], indexes: [], active: [], nonStandard: false, pressed: [], standardPressed: [], values: [], stickX: 0,
  };
}

// Merges every connected pad from a navigator.getGamepads() result into one snapshot. Without the
// standard mapping there's no telling what an axis is (a joystick throttle may rest at -1), so only
// the buttons of such pads count, where they are assigned.
export function readPads(pads, state = newPadState()) {
  state.connected = false;
  state.ids.length = 0;
  state.indexes.length = 0;
  state.active.length = 0;
  state.nonStandard = false;
  state.pressed.length = 0;
  state.standardPressed.length = 0;
  state.values.length = 0;
  state.stickX = 0;
  for (const [slot, pad] of [...(pads ?? [])].entries()) {
    if (!pad || pad.connected === false) continue;
    const standard = pad.mapping === 'standard';
    const index = pad.index ?? slot;
    let active = false;
    state.connected = true;
    state.ids.push(pad.id);
    state.indexes.push(index);
    if (!standard) state.nonStandard = true;
    (pad.buttons ?? []).forEach((b, i) => {
      const p = buttonPressed(b);
      if (p) active = true;
      state.pressed[i] = !!state.pressed[i] || p;
      state.standardPressed[i] = !!state.standardPressed[i] || (p && standard);
      state.values[i] = Math.max(state.values[i] ?? 0, p ? buttonValue(b) || 1 : 0);
    });
    const x = standard ? (pad.axes?.[0] ?? 0) : 0;
    if (Math.abs(x) > kStickDeadZone) active = true;
    if (Math.abs(x) > Math.abs(state.stickX)) state.stickX = x;
    if (active) state.active.push(index);
  }
  return state;
}

// The buttons now holding an element down: its assigned one, and the fixed d-pad alternates.
function heldButtons(state, element, padButtons) {
  const b = padButtons?.[element] ?? -1;
  const held = b >= 0 && state.pressed[b] ? [b] : [];
  for (const a of alternates[element] ?? []) if (a !== b && state.standardPressed[a]) held.push(a);
  return held;
}

// Whether the pad holds a game element down, as a digital input.
export function padElement(state, prefs, element) {
  if (!state.connected) return false;
  if (heldButtons(state, element, prefs.padButtons).length) return true;
  if (!prefs.padAnalog) {
    if (element === kLeft && state.stickX < -kStickDigital) return true;
    if (element === kRight && state.stickX > kStickDigital) return true;
  }
  return false;
}

// How far Forward/Backward is pressed, 0..1. Digital buttons give 1; triggers give their travel.
export function padAmount(state, prefs, element) {
  if (!state.connected) return 0;
  let amount = 0;
  for (const b of heldButtons(state, element, prefs.padButtons)) {
    const v = state.values[b] ?? 1;
    amount = Math.max(amount, !prefs.padAnalog || v >= 1 ? 1 : (v - kButtonThreshold) / (1 - kButtonThreshold));
  }
  return Math.min(1, Math.max(0, amount));
}

// Analog steering target in -1..1, or null when analog steering is off or the stick is centered.
export function padSteering(state, prefs) {
  if (!state.connected || !prefs.padAnalog) return null;
  const x = state.stickX;
  if (Math.abs(x) <= kStickDeadZone) return null;
  return Math.sign(x) * Math.min(1, (Math.abs(x) - kStickDeadZone) / (1 - kStickDeadZone));
}

// Moves the steering input toward an analog target at the same rates the keyboard uses: 3/s away
// from center, 8/s back toward it, and the original's instant snap when the sign flips. With
// targets of -1, 0 and 1 this gives exactly the keyboard behavior in input.js.
export function steerToward(steering, target, frameDuration) {
  if (target > steering) {
    if (steering < 0) return target > 0 ? target : Math.min(target, steering + 8 * frameDuration);
    return Math.min(target, steering + 3 * frameDuration);
  }
  if (target < steering) {
    if (steering > 0) return target < 0 ? target : Math.max(target, steering - 8 * frameDuration);
    return Math.max(target, steering - 3 * frameDuration);
  }
  return steering;
}

// Reads navigator.getGamepads(); tests can replace it (or navigator.getGamepads itself).
let source = () => (typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []);

export function setGamepadSource(fn) {
  source = fn;
}

export function getPads() {
  try {
    return source() ?? [];
  } catch {
    return []; // e.g. blocked outside a secure context
  }
}
