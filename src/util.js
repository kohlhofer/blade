// Small maths kit: deterministic hashes, smooth noise, easing.
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// integer hash -> [0,1)
export function hashI(x, y = 0, z = 0) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const q = (t) => t * t * t * (t * (t * 6 - 15) + 10);

// 1D value noise, -1..1
export function noise1(x, seed = 0) {
  const i = Math.floor(x);
  const f = x - i;
  const a = hashI(i, seed) * 2 - 1;
  const b = hashI(i + 1, seed) * 2 - 1;
  return a + (b - a) * q(f);
}

// 2D value noise, -1..1
export function noise2(x, y, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = q(x - ix), fy = q(y - iy);
  const a = hashI(ix, iy, seed), b = hashI(ix + 1, iy, seed);
  const c = hashI(ix, iy + 1, seed), d = hashI(ix + 1, iy + 1, seed);
  return (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy) * 2 - 1;
}

export const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length) % arr.length];
