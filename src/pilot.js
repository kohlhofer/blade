import { clamp, damp } from './util.js';

// The secret: type the word and the car is yours. Keys in, a speed and a place on the road out.
export const WORD = 'pilot';
export const WALL = 7.8;      // where the flank meets the barrier
export const OVER = 4.4;      // hover height at which one car clears another
export const CEILING = 6.4;   // room left under gantries and tunnel roofs
const LIFT = 4.3;             // how much higher than the usual hover the lift key holds it
const KEYS = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  Space: 'lift', ShiftLeft: 'boost', ShiftRight: 'boost',
};

// true on the keystroke that completes the word
export function secret(word = WORD) {
  let typed = '';
  return (key) => {
    if (key.length !== 1) return false;
    typed = (typed + key.toLowerCase()).slice(-word.length);
    return typed === word;
  };
}

export class Pilot {
  constructor() { this.active = false; this.codes = new Set(); this.charge = 1; this.lift = 0; this.jolt = 0; }

  // a key went down or up; true if it was one of ours
  key(code, down) {
    if (!KEYS[code]) return false;
    if (down) this.codes.add(code); else this.codes.delete(code);
    return true;
  }
  release() { this.codes.clear(); }
  on(what) { for (const c of this.codes) if (KEYS[c] === what) return true; return false; }

  // burner: held, it drinks the charge; let go, the charge comes back slowly, or all at once off a pad
  burn(dt, boost) {
    if (this.on('boost') && this.charge > 0) { this.charge = Math.max(0, this.charge - dt / 3); return Math.min(1, boost + dt * 4); }
    if (!this.on('boost')) this.charge = Math.min(1, this.charge + dt / 14);
    return boost;
  }

  throttle(dt, speed, pitch, boost) {
    const brake = this.on('down'), base = brake ? 45 : this.on('up') ? 155 : 118;
    return damp(speed, base - 70 * Math.sin(pitch) + 58 * boost, brake ? 1.2 : 0.8, dt);
  }

  // Moves car.lat. A bend carries it outward and has to be held against. Returns how hard it met the barrier, m/s.
  steer(dt, car, speed, curv) {
    const want = (this.on('right') - this.on('left')) * (7 + 5 * clamp(speed / 150, 0, 1));
    car.latV = damp(car.latV, want, 4.5, dt) - curv * speed * speed * 0.05 * dt;
    car.lat += car.latV * dt;
    this.lift = damp(this.lift, this.on('lift') ? LIFT : 0, 5, dt);
    this.jolt = damp(this.jolt, 0, 5, dt);
    if (Math.abs(car.lat) <= WALL) return 0;
    const side = Math.sign(car.lat), hit = Math.max(0, car.latV * side);
    car.lat = side * WALL;
    if (hit > 0) car.latV *= -0.3;
    return hit;
  }
}
