import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clockNudge, RefreshMeter } from '../src/pacing.js';

// Plays the game loop's timing against a display: returns how many ticks each refresh advanced,
// after a settling time, and the total number of ticks run.
function simulate({ hz, startPhase, jitter = 0.05, nudge = clockNudge, seconds = 60 }) {
  const refresh = 60 / hz;
  let offset = startPhase; // clock minus display, in ticks
  let frame = 1;
  const steps = [];
  let r = 1;
  const rand = () => (r = (r * 16807) % 2147483647) / 2147483647 - 0.5;
  const total = seconds * hz;
  for (let i = 0; i < total; i++) {
    const t = i * refresh + offset + rand() * 2 * jitter;
    const due = Math.floor(t);
    let n = 0;
    while (frame <= due) {
      frame++;
      n++;
    }
    if (n) offset += nudge(t - Math.floor(t), refresh);
    if (i > hz * 5) steps.push(n);
  }
  return { steps, ticks: frame };
}

test('60 Hz display: one tick per refresh from any starting phase, even right on a tick', () => {
  for (const startPhase of [0, 0.01, 0.25, 0.5, 0.75, 0.99]) {
    for (const hz of [59.94, 60, 60.05]) {
      const { steps } = simulate({ hz, startPhase });
      assert.ok(steps.every((n) => n === 1), `${hz} Hz from phase ${startPhase}`);
    }
  }
  const { steps } = simulate({ hz: 60, startPhase: 0, nudge: () => 0 });
  assert.ok(steps.some((n) => n !== 1), 'without the nudge it stutters');
});

test('120 Hz display: exactly every second refresh', () => {
  for (const startPhase of [0, 0.2, 0.5, 0.9]) {
    const { steps } = simulate({ hz: 120, startPhase });
    for (let i = 1; i < steps.length; i++) assert.equal(steps[i] + steps[i - 1], 1, `phase ${startPhase}`);
  }
});

test('other refresh rates are left alone, and the speed never changes by more than 0.5%', () => {
  for (const hz of [50, 75, 90, 144, 165]) assert.equal(clockNudge(0.9, 60 / hz), 0, `${hz} Hz`);
  for (let p = 0; p < 1; p += 0.01) assert.ok(Math.abs(clockNudge(p, 1)) <= 0.005);
});

test('refresh meter: median of recent gaps, ignoring hiccups', () => {
  const m = new RefreshMeter();
  let t = 1;
  let v = 0;
  for (let i = 0; i < 40; i++) v = m.add((t += i % 10 ? 16.7 : 100));
  assert.ok(Math.abs(v - 16.7) < 0.01);
});
