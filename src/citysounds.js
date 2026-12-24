// The sounds of the city, each worked out once as a short loop that joins up with itself. Plain arithmetic, no
// audio context: it runs in a worker (soundworker.js), and in the tests.
import { mulberry } from './util.js';

export const RATE = 24000;
const TAU = Math.PI * 2;

// a loop being made: everything written past its end comes round to the beginning
function tape(seconds, seed) {
  const n = Math.round(seconds * RATE), rnd = mulberry(seed);
  const T = {
    n, rnd, buf: new Float32Array(n),
    between: (a, b) => a + rnd() * (b - a),
    // f(t, u) for t seconds into an event at `at`, lasting `len`; u runs 0..1
    add(at, len, f, to = T.buf) {
      const i0 = Math.round(at * RATE), m = Math.round(len * RATE);
      for (let i = 0; i < m; i++) to[(((i0 + i) % n) + n) % n] += f(i / RATE, i / m);
    },
    noise() { const b = new Float32Array(n); for (let i = 0; i < n; i++) b[i] = rnd() * 2 - 1; return b; },
    blank: () => new Float32Array(n),
    mix(b, k = 1) { for (let i = 0; i < n; i++) T.buf[i] += b[i] * k; },
    // copies thrown back by the buildings: for the minaret alone, on anything short it only sounds like an echo
    echo(list) { const dry = T.buf.slice(); for (const [d, k] of list) { const o = Math.round(d * RATE); for (let i = 0; i < n; i++) T.buf[(i + o) % n] += dry[i] * k; } },
  };
  return T;
}
// second-order filter, run twice round the loop so that the join is as settled as the rest
function filt(b, type, f, q = 0.7) {
  const w = TAU * Math.min(f, RATE * 0.45) / RATE, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al, a1 = -2 * c / a0, a2 = (1 - al) / a0;
  const [b0, b1, b2] = type === 'lp' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : type === 'hp' ? [(1 + c) / 2, -1 - c, (1 + c) / 2] : [al, 0, -al];
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const out = new Float32Array(b.length);
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < b.length; i++) {
    const x = b[i], y = (b0 * x + b1 * x1 + b2 * x2) / a0 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y; out[i] = y;
  }
  return out;
}
const sum = (...bs) => bs[0].map((_, i) => bs.reduce((s, b) => s + b[i], 0));
// soft-cornered sawtooth, p in cycles
const saw = (p, dp) => { p -= Math.floor(p); let y = 2 * p - 1; if (p < dp) { const t = p / dp; y -= t + t - t * t - 1; } else if (p > 1 - dp) { const t = (p - 1) / dp; y -= t * t + t + t + 1; } return y; };
const env = (t, len, a, r) => Math.min(1, t / a, Math.max(0, len - t) / r);
// a tone whose pitch follows f(t) round the whole loop, tuned by a hair to close on itself
function drone(T, f, wave = saw) {
  let total = 0;
  for (let i = 0; i < T.n; i++) total += f(i / RATE) / RATE;
  const k = Math.max(1, Math.round(total)) / total, out = T.blank();
  for (let i = 0, p = 0; i < T.n; i++) { const dp = f(i / RATE) * k / RATE; out[i] = wave(p, dp); p += dp; }
  return out;
}
const sine = (p) => Math.sin(TAU * p);

function horn(T, at, len, f, k, to) {
  T.add(at, len, (t) => (saw(t * f, f / RATE) + saw(t * f * 1.26, f * 1.26 / RATE)) * env(t, len, 0.02, 0.06) * k, to);
}
function strike(T, at, f, k, len = 7) {
  for (const [r, a, d] of [[0.5, 0.5, 1], [1, 0.7, 0.75], [1.19, 0.6, 0.55], [1.5, 0.35, 0.4], [2, 0.5, 0.35], [2.52, 0.25, 0.2], [3.01, 0.18, 0.14], [4.1, 0.12, 0.08]])
    T.add(at, len, (t, u) => Math.sin(TAU * f * r * t) * a * k * Math.exp(-t / (d * len * 0.4)) * Math.min(1, t / 0.003) * (1 - u));
}

const MAKE = {
  // a voice from a minaret, through a horn loudspeaker, coming back off the walls: long notes in Hijaz, no words
  call() {
    const T = tape(15, 11), src = T.blank(), root = 185;
    const line = (at, notes) => {
      const len = notes.reduce((s, n) => s + n[1], 0);
      let p = 0, cur = notes[0][0];
      T.add(at, len, (t) => {
        let s = 0, i = 0;
        while (i < notes.length - 1 && t > s + notes[i][1]) s += notes[i++][1];
        cur += (notes[i][0] - cur) * (1 - Math.exp(-1 / RATE / 0.045));
        const held = Math.min(1, Math.max(0, t - s - 0.35) / 0.8);
        const f = root * 2 ** ((cur + 0.32 * held * Math.sin(TAU * 5.4 * t)) / 12);
        p += f / RATE;
        return (saw(p, f / RATE) + (T.rnd() - 0.5) * 0.12) * env(t, len, 0.09, 0.4);
      }, src);
    };
    line(0.2, [[0, 0.45], [5, 0.25], [7, 2.7], [8, 0.2], [7, 0.4], [5, 0.25], [4, 1.2]]);
    line(6.7, [[7, 0.4], [10, 0.35], [8, 0.3], [7, 2.1], [8, 0.16], [7, 0.16], [5, 0.35], [4, 0.5], [5, 0.18], [4, 0.35], [1, 0.55], [0, 1.7]]);
    const v = sum(filt(src, 'bp', 680, 5), filt(src, 'bp', 1130, 6).map((x) => x * 0.8), filt(src, 'bp', 2650, 7).map((x) => x * 0.45));
    T.mix(filt(filt(v, 'hp', 380), 'lp', 3600).map((x) => Math.tanh(x * 3)));
    T.echo([[0.27, 0.34], [0.46, 0.22], [0.83, 0.12]]);
    return T.buf;
  },
  // the long American wail, breaking into a yelp
  siren() {
    const T = tape(10, 12), up = (t) => t < 7 ? 0.5 - 0.5 * Math.cos(TAU * t / 3.5) : 0.5 - 0.5 * Math.cos(TAU * (t - 7) / 0.375);
    T.mix(filt(filt(drone(T, (t) => 560 * 2.35 ** up(t)), 'lp', 2600), 'hp', 450));
    return T.buf;
  },
  // two tones, as in Paris or Tokyo
  hilo() {
    const T = tape(4, 13);
    T.mix(filt(drone(T, (t) => (t % 1 < 0.5 ? 435 : 580)), 'lp', 1900));
    return T.buf;
  },
  // a jam: nobody moves, everybody leans on it
  horns() {
    const T = tape(9, 14), src = T.blank();
    for (const at of [0.2, 0.55, 1.7, 2.9, 3.1, 4.6, 5.9, 6.1, 6.35, 7.7]) horn(T, at, T.rnd() < 0.3 ? T.between(0.7, 1.3) : T.between(0.12, 0.35), T.between(310, 470), T.between(0.4, 1), src);
    T.mix(filt(filt(src, 'lp', 2400), 'hp', 300));
    T.mix(filt(T.noise(), 'bp', 140, 0.8), 0.5);
    return T.buf;
  },
  // the souk: the crowd, a goblet drum somewhere in it, and a man who has the best price
  souk() {
    const T = tape(8.16, 31), v = T.blank();
    T.mix(MAKE.crowd(), 0.55); T.mix(MAKE.darbuka(), 0.3);
    for (const [at, f0, notes] of [[0.3, 220, [0, 4, 5, 4, 1, 0]], [2.5, 247, [5, 5, 4, 1]], [4.6, 208, [0, 4, 5, 7, 5, 4]], [6.6, 233, [7, 5, 4, 0]]]) {
      let p = 0;
      T.add(at, notes.length * 0.2, (t, u) => { const i = Math.min(notes.length - 1, Math.floor(t / 0.2)), f = f0 * 2 ** (notes[i] / 12); p += f / RATE; return saw(p, f / RATE) * (0.45 + 0.55 * Math.sin(Math.PI * ((t / 0.2) % 1))) * env(t, notes.length * 0.2, 0.03, 0.1) * (1 - 0.3 * u); }, v);
    }
    T.mix(filt(v, 'bp', 760, 4), 1.5); T.mix(filt(v, 'bp', 1250, 5), 1.2); T.mix(filt(v, 'bp', 2700, 6), 0.6);
    return T.buf;
  },
  // a goblet drum, maqsum: dum tek, tek dum, tek
  darbuka() {
    const q = 0.17, T = tape(q * 48, 32), n = filt(T.noise(), 'bp', 2600, 1.1);
    const dum = (at, k) => T.add(at, 0.3, (t) => Math.sin(TAU * (82 * t + 1.6 * (1 - Math.exp(-t / 0.02)))) * Math.exp(-t / 0.085) * 1.5 * k);
    const tek = (at, k) => T.add(at, 0.12, (t) => (n[Math.floor((t + at) * RATE) % T.n] * 3 * Math.exp(-t / 0.013) + Math.sin(TAU * 760 * t) * 0.5 * Math.exp(-t / 0.03)) * k);
    for (let bar = 0; bar < 6; bar++) {
      const o = bar * 8 * q;
      dum(o, 1); tek(o + q, 0.8); tek(o + 3 * q, 0.9); dum(o + 4 * q, 0.95); tek(o + 6 * q, 0.9);
      for (const k of [2, 5, 7]) if (T.rnd() < 0.75) { tek(o + k * q, 0.3); tek(o + (k + 0.5) * q, 0.35); }
    }
    return T.buf;
  },
  // an oud in a doorway
  oud() {
    const q = 0.17, T = tape(q * 48, 33), sc = [0, 1, 4, 5, 7, 8, 10, 12];
    const pluck = (at, semi, k) => {
      const f = 146.8 * 2 ** (semi / 12), m = RATE / f, n = Math.floor(m), line = Float32Array.from({ length: n + 1 }, () => T.rnd() * 2 - 1);
      let i = 0, y = 0;
      T.add(at, 1.1, (t, u) => { const a = line[i], b = line[(i + 1) % n]; y = (a + b) * 0.4965; line[i] = y; i = (i + 1) % n; return y * k * (1 - u); });
    };
    let deg = 4;
    for (let i = 0; i < 48; i++) {
      if (i % 16 === 0) { deg = 4; pluck(i * q, -12, 0.9); }
      if (T.rnd() < 0.8) { pluck(i * q, sc[deg], i % 4 ? 0.75 : 1); if (T.rnd() < 0.2) pluck((i + 0.5) * q, sc[deg], 0.55); }
      deg = Math.max(0, Math.min(7, deg + (i % 16 > 10 ? -1 : [-1, -1, 1, 1, 2][Math.floor(T.rnd() * 5)])));
    }
    return filt(filt(T.buf, 'lp', 3200), 'hp', 110);
  },
  // the street of the coppersmiths
  smith() {
    const T = tape(4, 34);
    for (const [f, step, off, k] of [[1240, 0.25, 0, 1], [1690, 0.3333, 0.11, 0.6]]) for (let a = off, i = 0; a < 3.95; a += step, i++) if (i % 8 !== 7) for (const [m, g, d] of [[1, 1, 0.07], [1.83, 0.6, 0.04], [2.71, 0.4, 0.025]])
      T.add(a, 0.3, (t) => Math.sin(TAU * f * m * t) * g * k * Math.exp(-t / d) * (i % 4 ? 0.7 : 1));
    return T.buf;
  },
  // a tug, twice, to say it is there
  tug() {
    const T = tape(3.4, 35), src = T.blank();
    for (const [a, len] of [[0.1, 0.32], [0.6, 0.75]]) for (const f of [196, 247]) T.add(a, len, (t) => saw(t * f, f / RATE) * env(t, len, 0.03, 0.09), src);
    T.mix(filt(src, 'lp', 1300)); T.mix(filt(T.noise(), 'lp', 200), 0.5);
    return T.buf;
  },
  // a bell buoy, slopping about
  buoy() {
    const T = tape(6, 36), w = filt(T.noise(), 'bp', 420, 0.7);
    for (const a of [0.1, 0.75, 1.9, 2.4, 3.5, 4.1, 5.2]) strike(T, a, 415, T.between(0.5, 1), 1.8);
    T.add(0, 6, (t) => w[Math.floor(t * RATE) % T.n] * 1.2 * (0.5 + 0.5 * Math.sin(TAU * t / 2)));
    return T.buf;
  },
  // chain running out over a winch
  winch() {
    const T = tape(3, 37), n = filt(T.noise(), 'bp', 2300, 2);
    for (let k = 0; k < 42; k++) T.add(k / 14 + T.rnd() * 0.02, 0.06, (t) => (n[Math.floor((t + k * 0.07) * RATE) % T.n] * 2.5 + Math.sin(TAU * (1500 + (k % 3) * 340) * t) * 0.5) * Math.exp(-t / 0.014));
    T.mix(filt(drone(T, () => 72), 'lp', 500), 0.35);
    return T.buf;
  },
  // the elevated line: joints under the wheels, steel on steel
  train() {
    const T = tape(4.8, 15), n = filt(T.noise(), 'bp', 900, 0.8);
    for (let k = 0; k < 8; k++) for (const o of [0, 0.11, 0.27, 0.38]) T.add(k * 0.6 + o, 0.1, (t) => (Math.sin(TAU * 88 * t) * 1.3 + n[Math.floor(t * RATE + k * 900)] * 3) * Math.exp(-t / 0.022));
    T.mix(filt(T.noise(), 'lp', 170), 2.2);
    const sq = filt(T.noise(), 'bp', 2700, 30);
    T.add(0, 4.8, (t) => sq[Math.floor(t * RATE) % T.n] * 1.6 * Math.max(0, Math.sin(TAU * t / 4.8)) ** 3);
    return T.buf;
  },
  // a market: a great many people, none of them to be made out
  crowd() {
    const T = tape(8.16, 16), F = [[480, 1500], [620, 1150], [720, 1750], [340, 2050]], B = F.map(() => T.blank());
    for (let v = 0; v < 16; v++) {
      const base = T.between(95, 240), k = T.between(0.3, 1);
      for (let at = T.rnd(); at < 8.16;) {
        const len = T.between(0.09, 0.26), f = base * T.between(0.85, 1.3), g = T.between(0.8, 1.1);
        T.add(at, len, (t, u) => saw(t * f * (1 + (g - 1) * u), f / RATE) * Math.sin(Math.PI * u) * k, B[Math.floor(T.rnd() * 4)]);
        at += len + (T.rnd() < 0.14 ? T.between(0.4, 1.3) : 0.02);
      }
    }
    F.forEach(([a, b], i) => { T.mix(filt(B[i], 'bp', a, 4)); T.mix(filt(B[i], 'bp', b, 6), 0.5); });
    return T.buf;
  },
  // breaking up the street
  drill() {
    const T = tape(4.4, 18), n = filt(T.noise(), 'bp', 1900, 1.2);
    for (const [a, len] of [[0, 1.5], [2, 0.6], [2.9, 1.2]]) for (let t0 = a; t0 < a + len; t0 += 1 / 23) T.add(t0, 0.04, (t) => (n[Math.floor((t + t0) * RATE) % T.n] * 2.4 + Math.sin(TAU * 105 * t) + Math.sin(TAU * 1310 * t) * 0.3) * Math.exp(-t / 0.011));
    return T.buf;
  },
  // a valve letting go
  vent() {
    const T = tape(3.6, 19), n = filt(filt(T.noise(), 'hp', 2200), 'lp', 8000);
    for (const [a, len, k] of [[0, 1.5, 1], [1.9, 0.35, 0.7], [2.4, 0.9, 0.9]]) T.add(a, len, (t, u) => n[Math.floor((t + a) * RATE) % T.n] * k * env(t, len, 0.02, len * 0.7) * (1 + 0.3 * Math.sin(TAU * 31 * t)));
    return T.buf;
  },
  // a transformer, or a sign about to fail
  buzz() {
    const T = tape(3, 20), b = drone(T, () => 100), w = filt(sum(filt(b, 'bp', 400, 1.5), filt(b, 'bp', 1900, 3)), 'hp', 90);
    T.add(0, 3, (t) => w[Math.floor(t * RATE) % T.n] * (0.75 + 0.25 * Math.sin(TAU * t * 2 / 3)) * (Math.sin(TAU * 9 * t) * Math.sin(TAU * t / 3 * 7) > 0.72 ? 0.25 : 1));
    return T.buf;
  },
  dog() {
    const T = tape(5, 22), src = T.blank();
    for (const at of [0.1, 0.42, 1.5, 1.8, 2.1, 3.7]) { const k = T.between(0.7, 1), f0 = T.between(430, 520); T.add(at, 0.17, (t, u) => (saw(f0 * t * (1.15 - 0.45 * u), f0 / RATE) + (T.rnd() - 0.5) * 1.4) * Math.sin(Math.PI * u ** 0.6) * k, src); }
    T.mix(filt(src, 'bp', 780, 1.6)); T.mix(filt(src, 'bp', 1700, 3), 0.5);
    return T.buf;
  },
  // a helicopter standing over something
  rotor() {
    const T = tape(2, 23), n = filt(T.noise(), 'lp', 700);
    for (let k = 0; k < 22; k++) T.add(k / 11, 0.085, (t, u) => (n[Math.floor((t + k * 0.09) * RATE) % T.n] * 2.2 + Math.sin(TAU * 72 * t)) * Math.sin(Math.PI * u) ** 2);
    T.mix(filt(drone(T, () => 415), 'bp', 830, 4), 0.12);
    return T.buf;
  },
  bell() { const T = tape(9, 24); for (const a of [0, 3, 6]) strike(T, a, 196, a ? 0.85 : 1); return T.buf; },
  // something very large, leaving
  liner() {
    const T = tape(9, 38), src = T.blank();
    for (const [a, len] of [[0.2, 3.6], [4.9, 2]]) for (const [f, k] of [[55, 1], [69.3, 0.9], [82.4, 0.8], [110, 0.5]]) T.add(a, len, (t) => saw(t * f, f / RATE) * k * env(t, len, 0.22, 0.6) * (1 + 0.06 * Math.sin(TAU * 17 * t)), src);
    T.mix(filt(src, 'lp', 640, 0.9));
    return T.buf;
  },
  // a ship asking for the canal
  foghorn() {
    const T = tape(11, 25), src = T.blank();
    for (const [a, len] of [[0.2, 3.2], [4.6, 1.1]]) for (const f of [82, 110, 123.5]) T.add(a, len, (t) => saw(t * f, f / RATE) * env(t, len, 0.18, 0.5), src);
    T.mix(filt(src, 'lp', 520, 1));
    return T.buf;
  },
  // all the rest of it, miles of it, under everything: tyres, plant, and now and then a horn too far off to place
  bed() {
    const T = tape(17, 30), far = T.blank();
    T.mix(filt(filt(T.noise(), 'lp', 130), 'lp', 260), 5); T.mix(filt(T.noise(), 'bp', 420, 0.7), 0.5);
    for (let i = 0; i < 9; i++) horn(T, T.rnd() * 17, T.between(0.3, 1.2), T.between(290, 460), T.between(0.1, 0.3), far);
    const w = drone(T, (t) => 600 * 2 ** (0.5 - 0.5 * Math.cos(TAU * t * 4 / 17)), sine);
    T.add(3, 9, (t, u) => w[Math.floor((t + 3) * RATE) % T.n] * 0.12 * Math.sin(Math.PI * u), far);
    const soft = filt(far, 'lp', 900);
    for (const d of [0, 0.13, 0.31, 0.52, 0.8]) for (let i = 0, o = Math.round(d * RATE); i < T.n; i++) T.buf[(i + o) % T.n] += soft[i] * 0.4;
    return T.buf;
  },
};
export const SOUNDS = Object.keys(MAKE);

// Made equally loud where it sounds at all, whatever silence it has in it; how loud it should be is for places.js to say.
export function makeSound(kind) {
  const b = MAKE[kind](), w = Math.round(RATE * 0.05), rms = [];
  let mean = 0;
  for (const x of b) mean += x / b.length;
  for (let i = 0; i + w <= b.length; i += w) { let e = 0; for (let j = i; j < i + w; j++) e += (b[j] - mean) ** 2; rms.push(Math.sqrt(e / w)); }
  rms.sort((x, y) => y - x);
  const k = 0.16 / Math.max(1e-6, rms[Math.floor(rms.length * 0.15)]);
  return b.map((x) => { const y = (x - mean) * k; return Math.abs(y) < 0.6 ? y : Math.sign(y) * (0.6 + 0.35 * Math.tanh((Math.abs(y) - 0.6) / 0.35)); });
}
