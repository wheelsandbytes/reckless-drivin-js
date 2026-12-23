// Frame pacing (an addition): keeps the game's 60 Hz clock in step with the display. Both run at
// about 60 Hz but drift against each other; when a refresh lands right on a clock tick, some
// refreshes show no new frame and the next one skips a frame, which looks like stutter. On displays
// that refresh at a multiple of 60 Hz, this nudges the clock so refreshes stay clear of the ticks.

const kTarget = 0.25; // where refreshes should land after a tick, as a part of the refresh interval
const kGain = 0.05; // part of the error corrected per frame
const kMaxNudge = 0.005; // of a tick: the game's speed never changes by more than 0.5%
const kMaxMultiple = 4;

// phase: time since the last clock tick when the refresh came, 0..1 ticks.
// refresh: refresh interval in ticks (1 at 60 Hz, 0.5 at 120 Hz).
// Returns how far to move the clock on, in ticks.
export function clockNudge(phase, refresh) {
  const n = Math.round(1 / refresh);
  if (n < 1 || n > kMaxMultiple || Math.abs(refresh * n - 1) > 0.02) return 0; // not a multiple of 60 Hz
  let error = kTarget * refresh - phase;
  if (error < -0.5) error += 1; // just before the next tick: the short way is forwards
  return Math.min(Math.max(error * kGain, -kMaxNudge), kMaxNudge);
}

// Median of the recent times between refreshes, so hiccups don't count.
export class RefreshMeter {
  constructor() {
    this.last = 0;
    this.gaps = [];
  }

  // now: any clock. Returns the refresh interval, or 0 while there are too few samples.
  add(now) {
    if (this.last) {
      this.gaps.push(now - this.last);
      if (this.gaps.length > 31) this.gaps.shift();
    }
    this.last = now;
    if (this.gaps.length < 31) return 0;
    return [...this.gaps].sort((a, b) => a - b)[15];
  }
}
