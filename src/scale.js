// Presentation only: scales the 640x480 canvas (and the HTML dialogs on top of it) to fit the
// window. The game still renders into the same 640x480 framebuffer; only the CSS size changes.
//
// Modes, chosen with the `scale` query parameter:
//   fit      (default) largest size that fits the window, any factor, letterboxed
//   integer  largest whole multiple of 640x480 in device pixels that fits (falls back to fit if
//            the window is smaller than 640x480 device pixels)
//   off      the original fixed 640x480 CSS pixel view

import { kXSize, kYSize } from './state.js';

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

export function setReservedRight(px) {
  reservedRight = px;
  applyLayout();
}

export function initScale(game) {
  const mode = scaleMode();
  document.documentElement.dataset.scale = mode;
  if (mode === 'off') return;
  const apply = () => {
    const winW = Math.max(window.innerWidth - reservedRight, 1);
    const l = computeLayout(mode, winW, window.innerHeight, window.devicePixelRatio || 1);
    Object.assign(game.style, {
      width: `${l.width}px`,
      height: `${l.height}px`,
      left: `${l.left}px`,
      top: `${l.top}px`,
    });
    game.style.setProperty('--rd-scale', l.scale);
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
