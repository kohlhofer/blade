// Keeps the flight fluid on whatever it runs on. A governor watches the time between frames and picks a level;
// main.js turns the level into pixels, samples and distances. Things nobody misses at speed go first.

// scale: of the screen's own pixels. msaa: samples. taps: of the speed blur. env: frames between updates of a
// reflection face. rain: share of the drops. ahead: how far the city is built, metres.
export const LEVELS = [
  { scale: 1.0, msaa: 4, taps: 12, env: 1, rain: 1.0, ahead: 1750 },
  { scale: 0.9, msaa: 4, taps: 12, env: 2, rain: 1.0, ahead: 1750 },
  { scale: 0.78, msaa: 4, taps: 10, env: 2, rain: 0.85, ahead: 1750 },
  { scale: 0.67, msaa: 2, taps: 8, env: 3, rain: 0.7, ahead: 1650 },
  { scale: 0.56, msaa: 2, taps: 7, env: 4, rain: 0.55, ahead: 1500 },
  { scale: 0.46, msaa: 2, taps: 6, env: 6, rain: 0.45, ahead: 1400 },
  { scale: 0.38, msaa: 0, taps: 5, env: 10, rain: 0.35, ahead: 1300 },
];
const MIN_PIXELS = 480000; // never coarser than about 920 x 520, however low the level

// device pixels per CSS pixel for a window of w x h
export function pixelRatio(level, w, h, dpr) {
  const full = Math.min(dpr || 1, 2);
  return Math.min(full, Math.max(full * LEVELS[level].scale, Math.sqrt(MIN_PIXELS / Math.max(w * h, 1))));
}

const SLOW = 20.8;   // ms a frame, on average, that is too slow: under 48 a second
const GOOD = 20.3;   // and fast enough to consider asking for more
const LAST = LEVELS.length - 1;

export class Governor {
  constructor(level = 0) {
    this.level = Math.min(Math.max(level | 0, 0), LAST);
    this.age = 0; this.calm = 0; this.hold = 8000; this.bad = 0;
    this.from = null;    // where the present descent began, and how slow it was there
    this.cap = 0;        // the pace the display itself keeps, when that is what holds us back
    this.probe = 0;      // windows left in which a slowdown is blamed on the last step up
    this.reset(20);
  }
  // forget the current window, and let `skip` frames pass unmeasured
  reset(skip = 6) { this.t = 0; this.n = 0; this.late = 0; this.skip = skip; }
  set(level) { this.level = Math.min(Math.max(level, 0), LAST); this.calm = 0; this.bad = 0; this.reset(); return true; }

  // feed it every frame's real duration; true when the level has changed
  tick(ms) {
    if (this.skip > 0) { this.skip--; return false; }
    ms = Math.min(ms, 400);
    this.t += ms; this.n++; this.age += ms;
    if (ms > 25) this.late++;
    const young = this.age < 6000;    // settle quickly behind the start screen, then take care
    if (this.t < (young ? 600 : 1400) || this.n < 4) return false;
    const mean = this.t / this.n, late = this.late / this.n, span = this.t;
    this.reset(0);
    if (mean > SLOW) return this.slow(mean, young);
    this.bad = 0; this.cap = 0; this.from = null;
    if (this.probe > 0) this.probe--;
    this.calm = mean < GOOD && late < 0.06 ? this.calm + span : 0;
    if (this.calm > this.hold && this.level > 0) { this.probe = 4; return this.set(this.level - 1); }
    return false;
  }
  slow(mean, young) {
    this.calm = 0;
    if (this.cap && mean < this.cap * 1.12) return false;
    this.cap = 0;
    // one rough moment is not a slow machine
    if (++this.bad < 2 && mean < 30 && !young && !this.probe) return false;
    // the last step up was too much: go back, and wait longer before trying again
    if (this.probe) { this.probe = 0; this.hold = Math.min(this.hold * 2.5, 300000); return this.set(this.level + 1); }
    this.from ??= { level: this.level, mean };
    if (this.level < LAST) return this.set(this.level + (mean > 45 ? 3 : mean > 28 ? 2 : 1));
    // At the bottom, and no faster than at the top: the display or the browser is setting the pace
    // (battery savers hold pages to 30). Nothing is gained by looking worse.
    if (this.from.level < LAST && mean > this.from.mean * 0.93) { this.cap = mean; const { level } = this.from; this.from = null; return this.set(level); }
    return false;
  }
}
