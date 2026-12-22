// Presentation only: scales the 640x480 canvas (and the HTML dialogs on top of it) to fit the
// window. Only the CSS size changes; the resolution the world is drawn at follows it when
// high-resolution graphics are on (hiResFactor).
//
// Modes, chosen with the `scale` query parameter:
//   fit      (default) largest size that fits the window, any factor, letterboxed
//   integer  largest whole multiple of 640x480 in device pixels that fits (falls back to fit if
//            the window is smaller than 640x480 device pixels)
//   off      the original fixed 640x480 CSS pixel view

import { G, kXSize, kYSize } from './state.js';
import { kMaxHiRes } from './screen.js';

export function scaleMode() {
  const m = new URLSearchParams(location.search).get('scale');
  return m === 'integer' || m === 'off' ? m : 'fit';
}

// Returns the game's size and position in CSS pixels, snapped to whole device pixels so the
// canvas edges are sharp and every row/column of the scaled image starts on a device pixel.
export function computeLayout(mode, winW, winH, dpr) {
  if (mode === 'off') return null;
  const devW = winW * dpr;
  const devH = winH * dpr;
  let w; // width in device pixels
  const k = Math.floor(Math.min(devW / kXSize, devH / kYSize));
  if (mode === 'integer' && k >= 1) w = k * kXSize;
  else w = Math.floor(Math.min(devW, (devH * kXSize) / kYSize) / 4) * 4; // keep 4:3 exact
  w = Math.max(w, 4);
  const h = (w * kYSize) / kXSize;
  return {
    width: w / dpr,
    height: h / dpr,
    left: Math.floor((devW - w) / 2) / dpr,
    top: Math.floor((devH - h) / 2) / dpr,
    scale: w / dpr / kXSize, // CSS pixels per game pixel
  };
}

// CSS pixels at the right edge of the window kept free for the customization panel (an addition).
let reservedRight = 0;
let applyLayout = () => {};

// Device pixels per 640x480 game pixel, as last laid out.
let deviceScale = 1;

function setDeviceScale(s) {
  deviceScale = s;
  document.documentElement.style.setProperty('--rd-hires-rendering', hiResFor(s) >= s ? 'auto' : 'pixelated');
}

// How many times 640x480 to draw the world at: 2 on any screen or window with more device pixels
// than game pixels, otherwise 1.
export const hiResFor = (scale) => Math.min(Math.max(Math.ceil(scale - 0.001), 1), kMaxHiRes);
export const hiResFactor = () => (G.hiRes ? hiResFor(deviceScale) : 1);

export function setReservedRight(px) {
  reservedRight = px;
  applyLayout();
}

export function initScale(game) {
  const mode = scaleMode();
  document.documentElement.dataset.scale = mode;
  const apply = () => {
    if (mode === 'off') {
      setDeviceScale(window.devicePixelRatio || 1);
      return;
    }
    const winW = Math.max(window.innerWidth - reservedRight, 1);
    const l = computeLayout(mode, winW, window.innerHeight, window.devicePixelRatio || 1);
    Object.assign(game.style, {
      width: `${l.width}px`,
      height: `${l.height}px`,
      left: `${l.left}px`,
      top: `${l.top}px`,
    });
    game.style.setProperty('--rd-scale', l.scale);
    setDeviceScale(l.scale * (window.devicePixelRatio || 1));
  };
  applyLayout = apply;
  apply();
  window.addEventListener('resize', apply);
  // devicePixelRatio changes (browser zoom, moving to another display) don't always fire resize.
  const watchDpr = () => {
    const mq = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    mq.addEventListener('change', () => {
      apply();
      watchDpr();
    }, { once: true });
  };
  watchDpr();
}
