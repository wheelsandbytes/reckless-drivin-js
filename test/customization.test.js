import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addOnChoices, defaultCustomization, normalizeCustomization, isCustomized, parseVehicleID, parseLives, parseWeapons,
  loadCustomization, saveCustomization, kCustomizeKey,
} from '../src/customization.js';
import { kAddOnTurbo, kAddOnSpikes, kAddOnCop, kAddOnLock } from '../src/state.js';

test('one checkbox per add-on, named as in the game', () => {
  assert.deepEqual(
    addOnChoices.map((a) => [a.name, a.bit]),
    [['Turbo Engine', kAddOnTurbo], ['Spikes', kAddOnSpikes], ['Police Jammer', kAddOnCop], ['Add-ons Lock', kAddOnLock]],
  );
});

test('defaults are the normal game and are not customized', () => {
  assert.deepEqual(defaultCustomization(), { level: 1, car: 128, addOns: 0, lives: 3, mines: 0, missiles: 0, sirenVolume: 100, hiRes: true });
  assert.equal(isCustomized(defaultCustomization()), false);
});

test('any change from the defaults counts as customized', () => {
  const d = defaultCustomization();
  assert.equal(isCustomized({ ...d, level: 2 }), true);
  assert.equal(isCustomized({ ...d, car: 129 }), true);
  assert.equal(isCustomized({ ...d, addOns: kAddOnSpikes }), true);
  assert.equal(isCustomized({ ...d, lives: 7 }), true);
  assert.equal(isCustomized({ ...d, mines: 12 }), true);
  assert.equal(isCustomized({ ...d, missiles: 1 }), true);
});

test('the siren volume is audio only and keeps high scores', () => {
  for (const sirenVolume of [0, 35, 100]) assert.equal(isCustomized({ ...defaultCustomization(), sirenVolume }), false);
});

test('the siren volume is a whole percentage from 0 to 100', () => {
  for (const v of [0, 1, 35, 100]) assert.equal(normalizeCustomization({ sirenVolume: v }).sirenVolume, v);
  for (const bad of [-1, 101, 2.5, '50', null, true, NaN]) assert.equal(normalizeCustomization({ sirenVolume: bad }).sirenVolume, 100, String(bad));
});

test('the older quietSirens setting becomes a siren volume', () => {
  const d = defaultCustomization();
  assert.deepEqual(normalizeCustomization({ quietSirens: true }), { ...d, sirenVolume: 50 });
  assert.deepEqual(normalizeCustomization({ quietSirens: false }), d);
  assert.deepEqual(normalizeCustomization({ quietSirens: 1 }), d);
  assert.equal(normalizeCustomization({ quietSirens: true, sirenVolume: 80 }).sirenVolume, 80);
});

test('high-resolution graphics are on by default, keep high scores, and turning them off is saved', () => {
  const off = { ...defaultCustomization(), hiRes: false };
  assert.equal(isCustomized(off), false);
  assert.equal(normalizeCustomization({ hiRes: 0 }).hiRes, true);
  assert.equal(normalizeCustomization({ hiRes: false }).hiRes, false);
  let saved = null;
  const storage = { getItem: () => saved, setItem: (k, v) => { saved = v; }, removeItem: () => { saved = null; } };
  saveCustomization(storage, off);
  assert.deepEqual(loadCustomization(storage), off);
});

test('normalize fills in missing or bad fields (older or damaged saves)', () => {
  assert.deepEqual(normalizeCustomization(undefined), defaultCustomization());
  assert.deepEqual(normalizeCustomization(null), defaultCustomization());
  const d = defaultCustomization();
  assert.deepEqual(normalizeCustomization({ level: 4 }), { ...d, level: 4 });
  assert.deepEqual(normalizeCustomization({ level: 11, car: '130', addOns: 1.5, lives: 100, sirenVolume: 101 }), d);
  assert.deepEqual(normalizeCustomization({ lives: 0 }), d);
  assert.deepEqual(normalizeCustomization({ mines: -1, missiles: 100 }), d);
  assert.deepEqual(normalizeCustomization({ mines: 99, missiles: 0 }), { ...d, mines: 99 });
  assert.deepEqual(
    normalizeCustomization({ level: 0, car: 200, addOns: kAddOnTurbo | 1, lives: 99, sirenVolume: 0 }),
    { ...d, car: 200, addOns: kAddOnTurbo, lives: 99, sirenVolume: 0 },
  );
});

test('vehicle IDs must be whole numbers that exist', () => {
  const has = (id) => id === 128 || id === 1000;
  assert.equal(parseVehicleID('128', has), 128);
  assert.equal(parseVehicleID(' 1000 ', has), 1000);
  assert.equal(parseVehicleID('129', has), null);
  assert.equal(parseVehicleID('12x', has), null);
  assert.equal(parseVehicleID('1e3', has), null);
  assert.equal(parseVehicleID('', has), null);
});

test('lives must be whole numbers from 1 to 99', () => {
  assert.equal(parseLives('7'), 7);
  assert.equal(parseLives(' 99 '), 99);
  assert.equal(parseLives('1'), 1);
  for (const bad of ['0', '100', '-1', '2.5', 'x', '']) assert.equal(parseLives(bad), null, bad);
});

test('mines and missiles must be whole numbers from 0 to 99', () => {
  assert.equal(parseWeapons('0'), 0);
  assert.equal(parseWeapons('12'), 12);
  assert.equal(parseWeapons(' 99 '), 99);
  for (const bad of ['100', '-1', '2.5', 'x', '', '1e1']) assert.equal(parseWeapons(bad), null, bad);
});

test('storage: own key, defaults remove it, bad data reads as defaults', () => {
  const m = new Map();
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  assert.equal(kCustomizeKey, 'rd-customize');
  assert.deepEqual(loadCustomization(storage), defaultCustomization());
  const c = { ...defaultCustomization(), level: 5, sirenVolume: 35 };
  saveCustomization(storage, c);
  assert.deepEqual([...m.keys()], ['rd-customize']);
  assert.deepEqual(loadCustomization(storage), c);
  const silent = { ...defaultCustomization(), sirenVolume: 0 };
  saveCustomization(storage, silent);
  assert.deepEqual(loadCustomization(storage), silent, 'the siren volume alone is still saved');
  saveCustomization(storage, defaultCustomization());
  assert.equal(m.size, 0);
  m.set('rd-customize', '{oops');
  assert.deepEqual(loadCustomization(storage), defaultCustomization());
});
