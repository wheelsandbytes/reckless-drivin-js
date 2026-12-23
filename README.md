# Reckless Drivin’ — JavaScript port

A browser port of Jonas Echterhoff’s classic Mac OS game *Reckless Drivin’* (2000), ported from the
[original C source](https://github.com/jechter/RecklessDrivin) with help from the
[Zig port](https://github.com/natecraddock/open-reckless-drivin)’s data-format work.

The goal is to match the original exactly first: the same 640×480 view, fixed 60 Hz simulation,
physics, AI, rendering and sound. The game renders in software into a 16-bit RGB555 framebuffer,
exactly like the original’s “thousands of colors” mode, and copies it to a `<canvas>` each frame.

## Running

The game loads `data/resources.dat` with `fetch`, so it must be served over HTTP:

```sh
npm run serve        # python3 -m http.server 8080
# open http://localhost:8080
```

To self-host, copy `index.html`, `style.css`, `src/` and `data/` to any static web server; there is
no build step. All paths are relative, so the game also works under a subpath such as
`https://example.com/reckless-drivin/`. Serve it with a trailing slash (redirect
`/reckless-drivin` to `/reckless-drivin/`), otherwise the browser resolves the relative paths
against the site root.

All ten levels are unlocked using the free registration Jonas published
(Name `Free`, Code `B3FB09B1EB`).

## Controls

| Action | Original key | Also |
|---|---|---|
| Accelerate / brake & reverse | Numpad 8 / Numpad 5 | ↑ / ↓ |
| Steer left / right | Numpad 4 / Numpad 6 | ← / → |
| Kickdown (boost) | Shift | |
| Handbrake | Space | |
| Drop mine | Command | Z |
| Fire missile | Option | X |
| Pause (click to resume) | P | |
| Abort game | Esc | |

Gamepads use the standard mapping (Xbox names first, PlayStation in parentheses):

| Action | Gamepad | Also |
|---|---|---|
| Accelerate / brake & reverse | RT (R2) / LT (L2) | D-pad up / down |
| Steer left / right | Left stick | D-pad left / right |
| Kickdown (boost) | A (Cross) | |
| Handbrake | B (Circle) | |
| Drop mine | X (Square) | |
| Fire missile | Y (Triangle) | |
| Pause | Start (Options) | A or Start resumes |
| Abort game | Back (Share) | |

On the menu, A or Start starts a game; in dialogs A or Start presses the default button and B
cancels. Safari and Chrome only report a pad after one of its buttons is pressed on the page.

Keys and pad buttons can be remapped from **Prefs → Configure Controls…**. The arrow keys and Z/X keep working as
alternates. Option-clicking **Start** (or Option+S) opens the original level-select testing dialog;
high scores are disabled when you use it.

Menu shortcuts are the same as the original: S/N/Space/Return start, P prefs, C/O scores, H/? help,
R register, Q/Esc quit.

## Layout

| Path | Contents |
|---|---|
| `data/resources.dat` | Game resources (packs, pictures, defaults), taken from the Zig port |
| `src/resources.js`, `lzrw.js`, `packs.js` | Resource container, LZRW3-A decompression, level decryption |
| `src/data.js`, `quickdraw.js` | Object types, roads, levels, sprites, textures; PICT decoding |
| `src/objects*.js` | Object list, physics, AI and collisions (`objects.c`, `objectPhysics.c`, …) |
| `src/roaddraw.js`, `sprites.js`, `rle.js`, `textfx.js`, `particlefx.js`, `renderframe.js` | Software renderer |
| `src/gameframe.js`, `gameinitexit.js` | Game loop, level loading, game over |
| `src/interface.js`, `preferences.js`, `input.js`, `sound.js`, `screen.js` | Menus and dialogs, prefs, input, Web Audio, display |

Most modules mirror the original C file of the same name, so you can read them side by side.

## Tests

```sh
npm test                 # data layer: decompression/decryption checksums, registration check
node test/smoke.mjs      # browser: menu, start, drive (screenshots in test/out/)
node test/levels.mjs     # browser: load and drive every level
node test/flow.mjs       # browser: pause, finish a level, game over, high score entry
node test/credits.mjs    # browser: finish level 10, end credits, weapons
node test/customize.mjs  # browser: customization panel, layout, applied settings, high scores off, reset
node test/hires.mjs      # browser: high-resolution graphics, identical gameplay with them on and off
node test/gamepad.mjs    # browser: a fake gamepad in menus, driving, pause and Configure Controls
node test/gamepad-edge.mjs  # browser: pads coming and going, two pads, non-standard pads, held buttons
```

The browser tests use Playwright with the locally installed Google Chrome (`channel: 'chrome'`).

## To do

Nothing right now.

## Additions

Everything this port adds or changes beyond the original game is listed here. The
[`original`](https://github.com/wheelsandbytes/reckless-drivin-js/tree/original) branch keeps the
port as close to the original as possible and never gets these additions; `main` is the extended
version.

<!-- One bullet per addition, newest last: what it does, and how to turn it off if it can be. -->

- **Scaling.** The 640×480 screen is scaled to fit the window, letterboxed to keep 4:3, with
  nearest-neighbor (pixelated) scaling. The dialogs scale with it, and mouse clicks map back to game
  pixels. It follows window resizes and devicePixelRatio changes. Add `?scale=integer` to use whole multiples
  of 640×480 in device pixels only, or `?scale=off` for the original fixed 640×480 view.
- **Customization panel.** A side panel to the right of the game (the scaled game fits into the
  space left of it; its Customize tab collapses and reopens it, and narrow windows start collapsed)
  sets the **starting level** (1–10; finishing it continues to the next level as usual), a
  **vehicle** by object type ID (checked against pack 128 like the testing dialog; unknown IDs are
  flagged and not saved), the **lives** to start with (1–99; the original gives 3), starting
  **mines** and **missiles** (0–99 each; the original starts with none, and they carry over between
  levels and are lost on death as usual), and **add-ons always on** (Turbo Engine, Spikes, Police
  Jammer, Add-ons Lock), which stay on for every level and come back after losing a life. These
  apply at the next game start. **Police siren volume** (0–100%; 100% is the original's
  volume) applies right away and only affects the siren. Settings are saved in localStorage under
  `rd-customize`, apart from the game's preferences and high scores. While the level, vehicle,
  lives, mines, missiles or add-ons differ from the defaults, high scores and best lap times are
  disabled (the siren volume doesn't count). To turn it off, press **Reset to defaults** in the
  panel.
- **High-resolution graphics.** During play, the road, cars and effects are drawn at 1280×960 from
  the original artwork, which has more detail than 640×480 shows when the camera zooms out. The
  dashboard, text and menus are 640×480 graphics and are only enlarged. Gameplay is identical and
  high scores stay on. It needs a view larger than 640×480 device pixels. To turn it off, uncheck
  **High resolution** in the customization panel; the game then draws the original 640×480 frames.
- **Smoother frame pacing** (`src/pacing.js`). On 60 Hz displays (and 120, 180 and 240 Hz) the
  game's clock is nudged, by at most 0.5%, to stay in step with the display. Without this the two
  drift, and for stretches some frames show twice while others are skipped. Always on.
- **Gamepad support** (`src/gamepad.js`). Any pad with the standard Gamepad API mapping works
  alongside the keyboard, read once per simulation tick. The left stick steers and the triggers
  set the throttle and brake in proportion, using the keyboard’s own steering and throttle ramps;
  turn **Analog steering and throttle** off in Configure Controls to make them digital. Pad buttons
  are assigned in Configure Controls, which also gets Pause and Abort rows for the pad;
  the customization panel lists the buttons currently assigned. On
  controllers without the standard mapping, such as some joysticks and wheels, only assigned buttons
  work. The game pauses if the pad in use disconnects. Without a pad connected nothing changes.
  Tested with a SteelSeries Nimbus+ over Bluetooth, in Chrome and Safari on macOS.

## Differences from the original

- **No Police Jammer from crates.** Add-on crates never roll the Police Jammer; the roll is redrawn
  among the other outcomes. The jammer itself still works, so it can be re-enabled by setting
  `kCrateGivesPoliceJammer` in `src/objectCollision.js`.
- **No Finder to quit to.** Quit shows a “thanks for playing” screen; click to return to the menu.
- **Dialogs** (preferences, controls, high-score name, level select) are HTML recreations of the Mac
  dialogs.
- **Always 16-bit color.** The 8-bit mode and line skipping are omitted, as on Mac OS X.
- **Sound.** Engine and skid loops use looping Web Audio sources rather than queued Sound Manager
  buffers. The original’s bug that sent effect pitch changes to the engine channel isn’t reproduced.
- **Timing guard.** If the tab is hidden, the simulation resynchronizes instead of fast-forwarding.
- **Game over trail.** The original redrew the spinning “Game Over” sprite as fast as the CPU allowed;
  this port draws 8 steps per display frame to get a similar trail.
- **Bounds checks.** Out-of-bounds reads in the original (past the road or track arrays) are
  clamped instead of reading neighboring memory.
