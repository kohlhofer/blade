import { clamp, smooth, hashI } from './util.js';

// Where along the road something can be heard. Every sound stands at a fixed point in the city: it comes up ahead,
// goes by on its own side and falls away behind.
//   lat, h  how far from the road, and above it        near  the distance at which it has lost half its level
//   range   where it is first heard                    level against the others
// The road runs high over the city, so all of the city's own sounds come up from below.
// Most of them are gone almost as soon as they are there. Only the call to prayer carries across the whole district.
//   steep   how suddenly it comes and goes                cue  the moment in its loop, in seconds, to go by on
const small = { near: 72, range: 175, steep: 3.2 }, big = { near: 125, range: 360, steep: 2.6 };
export const KINDS = {
  horns: { ...small, cue: 0.55, lat: [22, 60], h: [-95, -55], level: 0.8 },
  crowd: { ...small, lat: [20, 40], h: [-85, -45], level: 0.95 },
  drill: { ...small, cue: 0.5, lat: [24, 60], h: [-95, -55], level: 0.6 },
  train: { ...small, lat: [22, 45], h: [-75, -40], level: 1 },
  vent: { ...small, cue: 0.35, lat: [17, 30], h: [-60, -25], level: 0.6 },
  buzz: { ...small, lat: [16, 24], h: [-50, -22], level: 0.6 },
  souk: { ...small, range: 210, cue: 0.8, lat: [20, 40], h: [-75, -40], level: 1.1 },
  darbuka: { ...small, lat: [20, 40], h: [-75, -40], level: 0.95 },
  oud: { ...small, lat: [18, 34], h: [-70, -35], level: 1 },
  smith: { ...small, lat: [20, 40], h: [-75, -40], level: 0.5 },
  tug: { ...small, range: 220, cue: 0.8, lat: [30, 70], h: [-95, -60], level: 1 },
  buoy: { ...small, cue: 0.3, lat: [25, 60], h: [-95, -60], level: 0.7 },
  winch: { ...small, lat: [25, 50], h: [-90, -55], level: 0.6 },
  dog: { ...small, cue: 0.45, lat: [18, 40], h: [-90, -50], level: 0.6 },
  call: { near: 150, range: 850, steep: 1.5, lat: [45, 90], h: [-70, -35], level: 0.85 },
  siren: { ...big, lat: [30, 90], h: [-110, -60], level: 0.6 },
  liner: { ...big, range: 480, cue: 1.6, lat: [60, 140], h: [-120, -70], level: 1.1 },
  bell: { ...big, cue: 0.2, lat: [40, 90], h: [-75, -35], level: 0.75 },
  rotor: { ...big, lat: [35, 80], h: [-60, -20], level: 0.8 },
  foghorn: { ...big, range: 480, cue: 1.1, lat: [60, 140], h: [-120, -70], level: 0.95 },
};
// streams of them: one every `step` metres at most, each kind in its turn, shuffled
export const STREAMS = [
  { step: 750, kinds: ['souk', 'tug', 'darbuka', 'horns', 'oud', 'buoy', 'crowd', 'train', 'smith', 'winch', 'drill', 'vent', 'buzz', 'dog'] },
  { step: 900, kinds: ['call', 'siren', 'bell', 'rotor', 'liner', 'foghorn'] },
];
const VOICES = 9, SOUND = 343;
const BEND = 0.15; // how much of the true drop in pitch is kept: from inside the car the whole of it sounds wrong

const order = (n, block, seed) => {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(hashI(block, i, seed) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
function kindAt(st, i, seed) {
  const n = st.kinds.length, block = Math.floor(i / n), o = order(n, block, seed);
  if (n > 1 && o[0] === order(n, block - 1, seed)[n - 1]) [o[0], o[1]] = [o[1], o[0]];   // never the same twice running
  return st.kinds[o[i - block * n]];
}

export class Places {
  constructor(track, seed) { this.track = track; this.seed = seed; this.live = new Map(); }

  place(k, i) {
    const { track } = this, st = STREAMS[k], seed = this.seed + 700 + k * 17, h = (c) => hashI(i, c, seed);
    const s = (i + 0.15 + 0.7 * h(1)) * st.step;
    if (s < 120) return null;
    if (track.climbAt(s) > 0.12) return null;   // above the cloud there is the music, and quiet
    if (h(2) > (st.step > 500 ? 0.9 : 0.4 + 0.5 * track.densityAt(s))) return null;
    const p = { ...track.at(s) };
    if (track.inTunnel(s - 60, s + 60)) return null;
    const kind = kindAt(st, i, seed);
    if (st.step > 500 && kind !== 'call' && h(8) > 0.4) return null;
    // one thing at a time: the small ones make way for the big, and everything for the minaret
    if (kind !== 'call') for (let j = Math.floor(s / STREAMS[1].step) - 2, q; j <= s / STREAMS[1].step + 2; j++) {
      if ((k === 0 || kindAt(STREAMS[1], j, this.seed + 717) === 'call') && (q = this.place(1, j)) && Math.abs(q.s - s) < KINDS[q.kind].range + KINDS[kind].range) return null;
    }
    const K = KINDS[kind], side = h(3) < 0.5 ? -1 : 1;
    const lat = side * (K.lat[0] + (K.lat[1] - K.lat[0]) * h(4));
    return { id: `${k}:${i}`, kind, s, side, x: p.x + Math.cos(p.yaw) * lat, y: Math.max(2, p.y + K.h[0] + (K.h[1] - K.h[0]) * h(5)), z: p.z + Math.sin(p.yaw) * lat, start: h(6), tune: 0.96 + 0.08 * h(7) };
  }

  // What is heard at S by a listener at pos facing fwd and doing v metres a second: level, stereo place, pitch, dullness.
  hear(S, pos, fwd, v, tunnel = 0) {
    const { live } = this, out = [], city = 1 - smooth(0.1, 0.4, this.track.climbAt(S));
    if (city <= 0) return out;
    STREAMS.forEach((st, k) => {
      const a = Math.floor((S - 900) / st.step), b = Math.ceil((S + 900) / st.step);
      for (let i = Math.max(a, 0); i <= b; i++) if (!live.has(`${k}:${i}`)) live.set(`${k}:${i}`, this.place(k, i) ?? { s: (i + 0.5) * st.step });
    });
    const flat = Math.hypot(fwd.x, fwd.z) || 1, fx = fwd.x / flat, fz = fwd.z / flat;
    for (const [id, p] of live) {
      if (p.s < S - 2700) { live.delete(id); continue; }
      if (!p.kind) continue;
      const K = KINDS[p.kind], dx = p.x - pos.x, dy = p.y - pos.y, dz = p.z - pos.z, d = Math.hypot(dx, dy, dz);
      if (d > K.range) continue;
      const ahead = dx * fx + dz * fz, right = -dx * fz + dz * fx, back = ahead < 0 ? clamp(-ahead / 60, 0, 1) : 0, below = smooth(0, 60, -dy);
      out.push({
        id, kind: p.kind, start: p.start, cue: K.cue, eta: ahead / Math.max(v, 20), d,
        gain: city * K.level * smooth(K.range, K.range * 0.6, d) / (1 + (d / K.near) ** K.steep) * (1 - 0.93 * tunnel),
        pan: clamp(right / Math.hypot(d, 10), -1, 1) * 0.9,
        rate: p.tune * (1 + BEND * v * (ahead / Math.max(d, 1)) / SOUND),
        // the edge of the road and the depth of air under it take the top off
        cut: (700 + 10000 * Math.exp(-d / 170)) * (1 - 0.68 * below) * (1 - 0.45 * back) * (1 - 0.8 * tunnel),
        far: Math.max(smooth(20, 260, d), 0.55 * below) * (p.kind === 'call' ? 1 : 0.3),
      });
    }
    return out.sort((a, b) => b.gain - a.gain).slice(0, VOICES);
  }
}
