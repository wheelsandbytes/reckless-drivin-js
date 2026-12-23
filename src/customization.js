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
export const kMaxWeapons = 99; // starting mines and missiles; the original starts with none

// level, car, addOns, lives, mines and missiles change the game; sirenVolume (police siren volume in
// percent) and hiRes (high-resolution graphics) don't, so they don't count as a change for high scores.
export function defaultCustomization() {
  return { level: 1, car: kNormalPlayerCarID, addOns: 0, lives: kDefaultLives, mines: 0, missiles: 0, sirenVolume: 100, hiRes: true };
}

const inRange = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const validLives = (n) => inRange(n, 1, kMaxLives);
const validWeapons = (n) => inRange(n, 0, kMaxWeapons);
const validPercent = (n) => inRange(n, 0, 100);

// Fills in missing or bad fields with defaults (prefs saved before this existed have none).
export function normalizeCustomization(c, numLevels = 10) {
  const d = defaultCustomization();
  if (!c || typeof c !== 'object') return d;
  const level = Number.isInteger(c.level) && c.level >= 1 && c.level <= numLevels ? c.level : d.level;
  const car = Number.isInteger(c.car) ? c.car : d.car;
  const addOns = Number.isInteger(c.addOns) ? c.addOns & kAllAddOns : d.addOns;
  const lives = validLives(c.lives) ? c.lives : d.lives;
  const mines = validWeapons(c.mines) ? c.mines : d.mines;
  const missiles = validWeapons(c.missiles) ? c.missiles : d.missiles;
  // Older saves have quietSirens (sirens at half volume) instead of sirenVolume.
  const savedVolume = c.sirenVolume === undefined && c.quietSirens === true ? 50 : c.sirenVolume;
  const sirenVolume = validPercent(savedVolume) ? savedVolume : d.sirenVolume;
  const hiRes = typeof c.hiRes === 'boolean' ? c.hiRes : d.hiRes;
  return { level, car, addOns, lives, mines, missiles, sirenVolume, hiRes };
}

// True if the settings change the game (high scores are then disabled).
export function isCustomized(c) {
  const d = defaultCustomization();
  return (
    c.level !== d.level || c.car !== d.car || c.addOns !== d.addOns || c.lives !== d.lives ||
    c.mines !== d.mines || c.missiles !== d.missiles
  );
}

const isDefault = (c) => {
  const d = defaultCustomization();
  return !isCustomized(c) && c.sirenVolume === d.sirenVolume && c.hiRes === d.hiRes;
};

// Parses the Vehicle# field: a whole number that is an entry in pack 128 (object types), the same
// check as the original's testing dialog. Returns the ID, or null if it isn't one.
export function parseVehicleID(text, hasObjectType) {
  const s = String(text).trim();
  if (!/^-?\d+$/.test(s)) return null;
  const id = Number(s);
  return hasObjectType(id) ? id : null;
}

const parseWhole = (text, valid) => {
  const s = String(text).trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return valid(n) ? n : null;
};

// Parses the lives field: a whole number from 1 to 99. Returns it, or null.
export const parseLives = (text) => parseWhole(text, validLives);

// Parses the Mines and Missiles fields: a whole number from 0 to 99. Returns it, or null.
export const parseWeapons = (text) => parseWhole(text, validWeapons);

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
