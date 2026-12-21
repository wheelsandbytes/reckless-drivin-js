// Customization panel settings (an addition, not in the original): starting level, vehicle and
// add-ons that stay on. Saved in localStorage under their own key, apart from the game's prefs and
// high scores. No DOM here; the panel itself is in customize.js.

import { kNormalPlayerCarID, kAddOnTurbo, kAddOnSpikes, kAddOnCop, kAddOnLock } from './state.js';

// Named as in the game's crate messages (TURBO ENGINE, SPIKES, POLICE JAMMER, ADDONS LOCKED).
export const addOnChoices = [
  { bit: kAddOnTurbo, name: 'Turbo Engine' },
  { bit: kAddOnSpikes, name: 'Spikes' },
  { bit: kAddOnCop, name: 'Police Jammer' },
  { bit: kAddOnLock, name: 'Add-ons Lock' },
];
const kAllAddOns = addOnChoices.reduce((m, a) => m | a.bit, 0);

// The original's starting lives (gameinitexit.c StartGame).
export const kDefaultLives = 3;
export const kMaxLives = 99; // the HUD shows two digits

// level, car, addOns and lives change the game; quietSirens only plays the police siren at half
// volume, so it doesn't count as a change for high scores.
export function defaultCustomization() {
  return { level: 1, car: kNormalPlayerCarID, addOns: 0, lives: kDefaultLives, quietSirens: false };
}

const validLives = (n) => Number.isInteger(n) && n >= 1 && n <= kMaxLives;

// Fills in missing or bad fields with defaults (prefs saved before this existed have none).
export function normalizeCustomization(c, numLevels = 10) {
  const d = defaultCustomization();
  if (!c || typeof c !== 'object') return d;
  const level = Number.isInteger(c.level) && c.level >= 1 && c.level <= numLevels ? c.level : d.level;
  const car = Number.isInteger(c.car) ? c.car : d.car;
  const addOns = Number.isInteger(c.addOns) ? c.addOns & kAllAddOns : d.addOns;
  const lives = validLives(c.lives) ? c.lives : d.lives;
  const quietSirens = typeof c.quietSirens === 'boolean' ? c.quietSirens : d.quietSirens;
  return { level, car, addOns, lives, quietSirens };
}

// True if the settings change the game (high scores are then disabled).
export function isCustomized(c) {
  const d = defaultCustomization();
  return c.level !== d.level || c.car !== d.car || c.addOns !== d.addOns || c.lives !== d.lives;
}

const isDefault = (c) => !isCustomized(c) && c.quietSirens === defaultCustomization().quietSirens;

// Parses the Vehicle# field: a whole number that is an entry in pack 128 (object types), the same
// check as the original's testing dialog. Returns the ID, or null if it isn't one.
export function parseVehicleID(text, hasObjectType) {
  const s = String(text).trim();
  if (!/^-?\d+$/.test(s)) return null;
  const id = Number(s);
  return hasObjectType(id) ? id : null;
}

// Parses the lives field: a whole number from 1 to 99. Returns it, or null.
export function parseLives(text) {
  const s = String(text).trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return validLives(n) ? n : null;
}

export const kCustomizeKey = 'rd-customize';

// Reads the saved settings; anything missing or invalid comes back as the default.
export function loadCustomization(storage) {
  try {
    return normalizeCustomization(JSON.parse(storage.getItem(kCustomizeKey)));
  } catch {
    return defaultCustomization();
  }
}

export function saveCustomization(storage, c) {
  try {
    if (!isDefault(c)) storage.setItem(kCustomizeKey, JSON.stringify(c));
    else storage.removeItem(kCustomizeKey);
  } catch {
    // storage unavailable (e.g. private mode)
  }
}
