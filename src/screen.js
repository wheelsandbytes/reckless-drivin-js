// Screen handling (screen.c / screenfx.c): a 640x480 RGB555 back buffer the game renders into,
// a front buffer representing what is on the display, and presentation to an HTML canvas.

import { G, kXSize, kYSize } from './state.js';

export const screen = {
  back: new Uint16Array(kXSize * kYSize),
  front: new Uint16Array(kXSize * kYSize),
  base: null, // current draw target (gBaseAddr)
  width: kXSize, // size of the draw target; larger than 640x480 only for high-resolution frames
  height: kYSize,
  canvas: null,
  ctx: null,
  image: null,
  pixels: null,
  overlay: null, // optional callback(ctx) drawn on top after each present
  brightness: 1,
};
screen.base = screen.back;

// Points the world renderer (road, tracks, particles, sprites) at a buffer of k times 640x480.
export function setDrawTarget(buf, k = 1) {
  screen.base = buf;
  screen.width = kXSize * k;
  screen.height = kYSize * k;
}

// High-resolution graphics (an addition): during play the world is drawn at k times 640x480 into
// these buffers and shown on a second canvas on top of the original one. Everything else (menus,
// pictures) still goes through the 640x480 buffers and present(), which hides that canvas.
export const kMaxHiRes = 2;
// Marks untouched pixels in the 640x480 text and panel layer. Game colors never set the top bit.
export const kClearPixel = 0x8000;
export const hiRes = {
  k: 0, // size of the buffers below
  back: null,
  front: null,
  canvas: null,
  ctx: null,
  image: null,
  pixels: null,
  visible: false,
};

export function setHiResSize(k) {
  if (hiRes.k === k) return;
  hiRes.k = k;
  hiRes.back = new Uint16Array(kXSize * k * kYSize * k);
  hiRes.front = new Uint16Array(kXSize * k * kYSize * k);
  hiRes.canvas.width = kXSize * k;
  hiRes.canvas.height = kYSize * k;
  hiRes.image = hiRes.ctx.createImageData(kXSize * k, kYSize * k);
  hiRes.pixels = new Uint32Array(hiRes.image.data.buffer);
}

function showHiRes(visible) {
  if (hiRes.visible === visible) return;
  hiRes.visible = visible;
  hiRes.canvas.style.display = visible ? 'block' : 'none';
}

export function presentHiRes() {
  const src = hiRes.front;
  const dst = hiRes.pixels;
  for (let i = 0; i < src.length; i++) dst[i] = lut[src[i] & 0x7fff];
  hiRes.ctx.putImageData(hiRes.image, 0, 0);
  showHiRes(true);
}

// Lays the 640x480 text and panel layer (screen.back) over the high-resolution world.
export function overlayOnHiRes() {
  const { k, back } = hiRes;
  const src = screen.back;
  const w = kXSize * k;
  for (let y = 0, i = 0; y < kYSize; y++) {
    for (let x = 0; x < kXSize; x++, i++) {
      const c = src[i];
      if (c & kClearPixel) continue;
      let dst = (y * w + x) * k;
      for (let line = 0; line < k; line++) {
        for (let n = 0; n < k; n++) back[dst + n] = c;
        dst += w;
      }
    }
  }
}

// RGB555 -> canvas RGBA (as little-endian Uint32).
const lut = new Uint32Array(32768);
for (let c = 0; c < 32768; c++) {
  const r = (((c >> 10) & 31) * 255) / 31;
  const g = (((c >> 5) & 31) * 255) / 31;
  const b = ((c & 31) * 255) / 31;
  lut[c] = (0xff << 24) | (b << 16) | (g << 8) | r;
}

export function initScreen(canvas) {
  screen.canvas = canvas;
  screen.ctx = canvas.getContext('2d');
  screen.image = screen.ctx.createImageData(kXSize, kYSize);
  screen.pixels = new Uint32Array(screen.image.data.buffer);
  hiRes.canvas = document.createElement('canvas');
  hiRes.canvas.id = 'screen-hires';
  hiRes.ctx = hiRes.canvas.getContext('2d');
  canvas.after(hiRes.canvas);
}

export const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Microsecond clock (input.c GetMSTime).
export const GetMSTime = () => performance.now() * 1000;

export function present() {
  const src = screen.front;
  const dst = screen.pixels;
  for (let i = 0; i < src.length; i++) dst[i] = lut[src[i] & 0x7fff];
  screen.ctx.putImageData(screen.image, 0, 0);
  if (screen.overlay) screen.overlay(screen.ctx);
  showHiRes(false);
}

export function BlendRGB16(a, b) {
  return ((a & 0x001e) >> 1) + ((b & 0x001e) >> 1) + ((a & 0x03c0) >> 1) + ((b & 0x03c0) >> 1) + ((a & 0x7800) >> 1) + ((b & 0x7800) >> 1);
}

export const kLightValues = 16;
export function ShadeRGB16(shade, a) {
  return (
    (((a & 0x001e) * shade) / kLightValues | 0) +
    ((((a & 0x03c0) * shade) / kLightValues) & 0x03c0) +
    ((((a & 0x7800) * shade) / kLightValues) & 0x7800)
  );
}

function setBrightness(b) {
  screen.brightness = b;
  screen.canvas.style.filter = b >= 1 ? '' : `brightness(${Math.max(0, b)})`;
  hiRes.canvas.style.filter = screen.canvas.style.filter;
}

const kFadeTime = 400; // ms; DrawSprocket gamma fades

async function fadeTo(target) {
  const start = screen.brightness;
  const t0 = performance.now();
  for (;;) {
    const t = Math.min(1, (performance.now() - t0) / kFadeTime);
    setBrightness(start + (target - start) * t);
    if (t >= 1) break;
    await nextFrame();
  }
}

// screen.c FadeScreen: 1 = fade out, 0 = fade in, >=256 = set gamma (256..512 -> 0..100%).
export async function FadeScreen(out) {
  if (out === 1) await fadeTo(0);
  else if (out === 0) await fadeTo(1);
  if (out >= 256) setBrightness(out > 512 ? 0 : (out - 256) / 256);
}

export function ScreenClear() {
  screen.front.fill(0);
  hiRes.front?.fill(0);
  present();
}

// Copies a decoded RGBA picture into the front buffer as RGB555.
export function drawPictureToFront(pict, dx = 0, dy = 0, clipRect = null) {
  const { width, height, rgba } = pict;
  for (let y = 0; y < height; y++) {
    const sy = y + dy;
    if (sy < 0 || sy >= kYSize) continue;
    for (let x = 0; x < width; x++) {
      const sx = x + dx;
      if (sx < 0 || sx >= kXSize) continue;
      if (clipRect && (sx < clipRect.left || sx >= clipRect.right || sy < clipRect.top || sy >= clipRect.bottom)) continue;
      const o = (y * width + x) * 4;
      screen.front[sy * kXSize + sx] = ((rgba[o] >> 3) << 10) | ((rgba[o + 1] >> 3) << 5) | (rgba[o + 2] >> 3);
    }
  }
}

// screenfx.c ShiftInPictureFrame16: even rows slide in from the left, odd rows from the right.
// k > 1 shifts high-resolution buffers in bands k rows high, so it looks the same.
function shiftInPictureFrame(per, front, back, k) {
  const w = kXSize * k;
  for (let y = 0; y < kYSize; y += 2) {
    const relY = y / kYSize;
    let x = ((4 / (relY * relY + 2 * relY + 1) - 4 / (relY + 1) - 1) * (1 - per) * kXSize) | 0;
    if (x > 0) x = 0;
    x *= k;
    const count = x + w;
    for (let row = y * k * w, end = row + k * w; row < end; row += w) {
      for (let i = 0; i < count; i++) front[row + i] = back[row + i - x];
    }
  }
  for (let y = 1; y < kYSize; y += 2) {
    const relY = 1 - y / kYSize;
    let x = ((-4 / (relY * relY + 2 * relY + 1) + 4 / (relY + 1) + 1) * (1 - per) * kXSize) | 0;
    if (x < 0) x = 0;
    x *= k;
    const count = w - x;
    for (let row = y * k * w, end = row + k * w; row < end; row += w) {
      for (let i = 0; i < count; i++) front[row + x + i] = back[row + i];
    }
  }
}

const kShiftInDuration = 0.8;

export async function ShiftInPicture(pauseFrameCount, resumeFrameCount, hi = false) {
  pauseFrameCount();
  const animStart = GetMSTime();
  let t;
  do {
    t = (GetMSTime() - animStart) / 1000000.0;
    const per = Math.min(t / kShiftInDuration, 1);
    if (hi) {
      shiftInPictureFrame(per, hiRes.front, hiRes.back, hiRes.k);
      presentHiRes();
    } else {
      shiftInPictureFrame(per, screen.front, screen.back, 1);
      present();
    }
    await nextFrame();
  } while (t < kShiftInDuration);
  resumeFrameCount();
}

export async function Blit2Screen(pauseFrameCount, resumeFrameCount, hi = false) {
  if (G.screenBlitSpecial) {
    G.screenBlitSpecial = false;
    await ShiftInPicture(pauseFrameCount, resumeFrameCount, hi);
  } else if (hi) {
    // The world covers the whole buffer every frame, so the old front can be reused as the back.
    [hiRes.front, hiRes.back] = [hiRes.back, hiRes.front];
    presentHiRes();
  } else {
    screen.front.set(screen.back);
    present();
  }
}
