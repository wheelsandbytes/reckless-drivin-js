// Customization panel (an addition, not in the original): an HTML side panel to the right of the
// game to pick the starting level and vehicle and keep add-ons always on. Settings are saved on
// every change under their own localStorage key and are read once, when a game starts.

import { G } from './state.js';
import { setReservedRight } from './scale.js';
import { padGuide } from './gamepad.js';
import { SetSirenVolume } from './sound.js';
import {
  addOnChoices, defaultCustomization, isCustomized, parseVehicleID, parseLives, parseWeapons,
  loadCustomization, saveCustomization, kMaxLives, kMaxWeapons,
} from './customization.js';

const kCollapsedKey = 'rd-customize-collapsed';
// Below this window width the panel starts collapsed, unless the player opened it before.
const kNarrowWidth = 800;

function loadCollapsed() {
  try {
    const v = localStorage.getItem(kCollapsedKey);
    if (v !== null) return v === '1';
  } catch {
    // storage unavailable
  }
  return window.innerWidth < kNarrowWidth;
}

function saveCollapsed(collapsed) {
  try {
    localStorage.setItem(kCollapsedKey, collapsed ? '1' : '0');
  } catch {
    // storage unavailable
  }
}

// Builds the panel. Its fields stay disabled until enableCustomizePanel() runs, once the game data
// (levels and vehicle types) is loaded.
export function initCustomizePanel() {
  const panel = document.createElement('aside');
  panel.id = 'rd-customize';
  panel.setAttribute('aria-label', 'Customize');
  const addOns = addOnChoices
    .map((a) => `<label><input type="checkbox" name="addon" value="${a.bit}" disabled> ${a.name}</label>`)
    .join('');
  panel.innerHTML = `
    <button type="button" class="rd-tab" aria-controls="rd-customize-body" title="Customize"><span>Customize</span></button>
    <div class="rd-panel-body" id="rd-customize-body">
      <p class="rd-title">Customize</p>
      <label class="rd-field">Starting Level:
        <select name="level" disabled><option>1</option></select></label>
      <label class="rd-field">Vehicle#:
        <input name="car" type="text" size="6" inputmode="numeric" autocomplete="off" spellcheck="false" disabled></label>
      <p class="rd-error" data-role="carError" role="alert"></p>
      <label class="rd-field">Lives:
        <input name="lives" type="text" size="3" maxlength="3" inputmode="numeric" autocomplete="off" disabled></label>
      <p class="rd-error" data-role="livesError" role="alert"></p>
      <label class="rd-field">Mines:
        <input name="mines" type="text" size="3" maxlength="3" inputmode="numeric" autocomplete="off" disabled></label>
      <p class="rd-error" data-role="minesError" role="alert"></p>
      <label class="rd-field">Missiles:
        <input name="missiles" type="text" size="3" maxlength="3" inputmode="numeric" autocomplete="off" disabled></label>
      <p class="rd-error" data-role="missilesError" role="alert"></p>
      <fieldset><legend>Add-ons always on</legend>${addOns}</fieldset>
      <p class="rd-status" data-role="status" aria-live="polite"></p>
      <p class="rd-small">These apply at the next game start.</p>
      <fieldset><legend>Graphics</legend>
        <label><input type="checkbox" name="hiRes" disabled> High resolution</label>
        <p class="rd-small">Applies right away; High Scores stay enabled.</p></fieldset>
      <fieldset><legend>Sound</legend>
        <label>Police siren volume
          <span class="rd-range"><input name="sirenVolume" type="range" min="0" max="100" step="1" value="100" disabled>
            <span data-role="sirenPercent" aria-hidden="true">100%</span></span></label>
        <p class="rd-small">Applies right away; High Scores stay enabled.</p></fieldset>
      <fieldset><legend>Gamepad controls</legend>
        <dl class="rd-guide" data-role="padGuide"></dl>
        <p class="rd-small">To change them, open Preferences in the game's menu, then Configure Controls.</p></fieldset>
      <p class="rd-small">Esc returns the keyboard to the game.</p>
      <button type="button" name="reset" disabled>Reset to defaults</button>
    </div>`;
  document.body.appendChild(panel);

  const q = (sel) => panel.querySelector(sel);
  const tab = q('.rd-tab');
  const level = q('[name=level]');
  const car = q('[name=car]');
  const lives = q('[name=lives]');
  const mines = q('[name=mines]');
  const missiles = q('[name=missiles]');
  const sirenVolume = q('[name=sirenVolume]');
  const hiRes = q('[name=hiRes]');
  const boxes = [...panel.querySelectorAll('[name=addon]')];
  let ready = false;

  const setCollapsed = (collapsed) => {
    panel.classList.toggle('rd-collapsed', collapsed);
    tab.setAttribute('aria-expanded', String(!collapsed));
    tab.title = collapsed ? 'Show the customization panel' : 'Hide the customization panel';
  };
  setCollapsed(loadCollapsed());
  tab.addEventListener('click', () => {
    const collapsed = !panel.classList.contains('rd-collapsed');
    setCollapsed(collapsed);
    saveCollapsed(collapsed);
  });

  // Keep the scaled game clear of the panel.
  const reserve = () => {
    if (getComputedStyle(panel).position === 'fixed') setReservedRight(panel.getBoundingClientRect().width);
  };
  new ResizeObserver(reserve).observe(panel);
  reserve();

  // Shows the buttons as assigned in the game's Configure Controls dialog.
  const showPadGuide = () => {
    q('[data-role=padGuide]').innerHTML = padGuide(G.prefs.padButtons).map(([action, buttons]) => `<dt>${action}</dt><dd>${buttons}</dd>`).join('');
  };
  window.addEventListener('rd-prefs', showPadGuide);

  const hasObjectType = (id) => !!G.data?.packs?.get(128)?.entries.has(id);
  const show = (c) => {
    level.value = String(c.level);
    car.value = String(c.car);
    lives.value = String(c.lives);
    mines.value = String(c.mines);
    missiles.value = String(c.missiles);
    sirenVolume.value = String(c.sirenVolume);
    hiRes.checked = c.hiRes;
    for (const b of boxes) b.checked = !!(c.addOns & Number(b.value));
  };
  // Marks a text field valid or not.
  const flag = (input, errorRole, message) => {
    q(`[data-role=${errorRole}]`).textContent = message;
    input.classList.toggle('rd-invalid', !!message);
    input.setAttribute('aria-invalid', String(!!message));
  };
  // Saves what the panel shows. An invalid text field is flagged and not saved; the game keeps
  // using the last saved value for it.
  const update = () => {
    if (!ready) return;
    const saved = loadCustomization(localStorage);
    const id = parseVehicleID(car.value, hasObjectType);
    flag(car, 'carError', id === null ? `No such vehicle! Not saved; the game will use #${saved.car}.` : '');
    const n = parseLives(lives.value);
    flag(lives, 'livesError', n === null ? `Enter 1 to ${kMaxLives}. Not saved; the game will use ${saved.lives}.` : '');
    const weapons = {};
    for (const [field, name] of [[mines, 'mines'], [missiles, 'missiles']]) {
      weapons[name] = parseWeapons(field.value);
      flag(field, `${name}Error`, weapons[name] === null ? `Enter 0 to ${kMaxWeapons}. Not saved; the game will use ${saved[name]}.` : '');
    }
    const c = {
      level: Number(level.value),
      car: id ?? saved.car,
      addOns: boxes.reduce((m, b) => (b.checked ? m | Number(b.value) : m), 0),
      lives: n ?? saved.lives,
      mines: weapons.mines ?? saved.mines,
      missiles: weapons.missiles ?? saved.missiles,
      sirenVolume: Number(sirenVolume.value),
      hiRes: hiRes.checked,
    };
    saveCustomization(localStorage, c);
    SetSirenVolume(c.sirenVolume / 100);
    q('[data-role=sirenPercent]').textContent = `${c.sirenVolume}%`;
    sirenVolume.setAttribute('aria-valuetext', `${c.sirenVolume}%`);
    G.hiRes = c.hiRes;
    const on = isCustomized(c);
    const status = q('[data-role=status]');
    status.textContent = on ? 'Changed from the defaults: High Scores are disabled!' : 'Defaults: High Scores are enabled.';
    status.classList.toggle('rd-warning', on);
    panel.classList.toggle('rd-active', on);
  };
  panel.addEventListener('input', update);
  panel.addEventListener('change', update);

  q('[name=reset]').addEventListener('click', () => {
    show(defaultCustomization());
    update(); // saveCustomization clears the key for the defaults
  });

  // After a mouse or touch drag the slider gives up the focus, so the arrow keys go on driving the
  // car. Adjusting it with the keyboard keeps the focus. The release can be outside the slider, and
  // a tap focuses it only after pointerup, just before the click.
  const blurSlider = () => setTimeout(() => sirenVolume.blur());
  sirenVolume.addEventListener('pointerdown', () => {
    const released = new AbortController();
    for (const type of ['pointerup', 'pointercancel']) {
      window.addEventListener(type, () => {
        released.abort();
        blurSlider();
      }, { capture: true, signal: released.signal });
    }
  });
  sirenVolume.addEventListener('click', blurSlider);

  // Keys typed into the panel stay in the panel; the game's key handler on window never sees them.
  // Esc hands the keyboard back to the game.
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      document.activeElement?.blur();
    }
    e.stopPropagation();
  });

  return {
    enable(numLevels) {
      level.innerHTML = Array.from({ length: numLevels }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('');
      for (const el of panel.querySelectorAll('[disabled]')) el.disabled = false;
      ready = true;
      show(loadCustomization(localStorage));
      showPadGuide();
      update();
    },
  };
}
