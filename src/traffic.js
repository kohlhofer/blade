import { MODELS, bodyGeometry } from './bodies.js';
import { noise1, clamp, damp, smooth } from './util.js';
import { OVER } from './pilot.js';

// Who drives where. Every car looks a few seconds ahead along the road, works out who it will be level with and when,
// and settles early on a line that is clear by then. With no line free it eases off and follows until one opens.
// Everything is relative to the hero: off is metres ahead of it, v metres a second faster than it, lat metres right of the middle.

// half width and half length of each body, from the body itself
export const SIZES = MODELS.map((_, i) => { const g = bodyGeometry(i); g.computeBoundingBox(); const b = g.boundingBox; return { w: Math.max(-b.min.x, b.max.x), l: Math.max(-b.min.z, b.max.z) }; });
export const EDGE = 7.5;      // furthest a car's middle goes from the middle of the road
const LOOK = 5;               // seconds ahead
const SIDE = 0.9, NOSE = 3;   // room left beside a car, and before and behind it
const DRIFT = 3.6;            // m/s, about what a lane change manages
const STEP = 0.5;
const HULL = 0.76;            // a car as drawn against its measured size: what counts as a hit when a person is flying

const room = (a, b) => a.size.w + b.size.w + SIDE;
const reach = (a, b) => a.size.l + b.size.l + NOSE;

export class Traffic {
  // cars: [{ off, lat, base, amp, w, ph, lane }], hero: { lat, latV }; both are driven in place
  constructor(rnd, hero, cars, { mode = null } = {}) {
    this.rnd = rnd; this.cars = cars; this.force = mode;
    this.hero = hero;
    this.me = { hero: true, off: 0, v: 0, size: SIZES[0], get lat() { return hero.lat; }, set lat(x) { hero.lat = x; }, get lv() { return hero.latV; }, set lv(x) { hero.latV = x; } };
    this.all = [this.me, ...cars];
    for (const c of cars) { c.v ??= 0; c.lv ??= 0; c.size ??= SIZES[0]; }
    for (const c of this.all) { c.plan = c.tl = c.lat; }
    this.mode = 'free'; this.t = 0; this.dur = mode ? 1 : 10 + rnd() * 10; this.side = 1;
    this.stats = { overlap: 0, tight: 9 };
    // with somebody at the wheel of the hero: its speed last frame, whether it is above the others, and what it just hit
    this.flown = false; this.was = 0; this.high = false; this.crash = null;
  }

  // Where each would go with the road to itself. heroLine: the hero's wish; curv(off): bend of the road there.
  wishes(dt, time, heroLine, curv) {
    const { cars, me, rnd } = this;
    this.t += dt;
    if (this.t > this.dur) {
      this.t = 0; const r = rnd();
      this.mode = this.force || (this.mode !== 'free' ? 'free' : r < 0.36 ? 'duel' : r < 0.7 ? 'convoy' : 'train');
      this.dur = this.mode === 'free' ? 14 + rnd() * 20 : this.mode === 'train' ? 15 : 18 + rnd() * 12;
      this.side = rnd() < 0.5 ? -1 : 1;
    }
    const cyc = this.t / 8, lead = Math.floor(cyc) % 2, ph = cyc - Math.floor(cyc);
    me.want = heroLine;
    cars.forEach((r, i) => {
      const line = clamp(curv(r.off) * 400, -3, 3);
      let off = r.base + r.amp * Math.sin(time * r.w + r.ph) + 40 * Math.sin(time * r.w * 2.7 + r.ph * 3);
      r.want = r.lane + 2.6 * noise1(time * 0.11 + i * 9, 21) + line; r.slip = 0; r.tow = null;
      if (this.mode === 'convoy') { off = 26 + i * 16 + 4 * Math.sin(time * 0.31); r.want = line + 1.6 * noise1(time * 0.13, 33); r.tow = cars[i - 1]; }
      else if (this.mode === 'train') { off = -150 + this.t * 30 - i * 17; r.want = me.lat + this.side * 6.5; r.tow = cars[i - 1]; }
      else if (this.mode === 'duel' && i < 2) {
        // one sits in the other's tow, then pulls out and goes by; the planner finds it the side
        const L = cars[lead];
        if (i === lead) { off = 34 + 6 * Math.sin(time * 0.2); r.want = line * 0.5 + this.side * 2.6; }
        else if (ph < 0.45) { off = L.off - 14; r.want = L.lat; r.slip = 1; r.tow = L; }
        else { off = L.off + 24; r.want = L.lat + (r.lat >= L.lat ? 1 : -1) * 5.8; r.slip = 0.6; }
      }
      let v = clamp((off - r.off) * 0.7, -30, 36);
      if (r.off > -26 && r.off < -4 && Math.abs(v) < 16) v = v < -1 ? -16 : 16;   // do not loiter where the chase camera sits
      r.vWant = v;
      r.want = clamp(r.want, -EDGE, EDGE);
    });
    me.want = clamp(me.want, -EDGE, EDGE);
  }

  // With a person at the wheel the others stop arranging themselves round the hero: each holds its own speed, and
  // whoever has dropped out of sight comes round again from the other end.
  cruise(speed) {
    const { cars, rnd } = this;
    if (!this.flown) { this.flown = true; this.was = speed; this.mode = 'free'; this.t = 0; for (const r of cars) r.pace = 92 + rnd() * 26; }
    const dv = speed - this.was;
    this.was = speed;
    for (const r of cars) {
      r.v -= dv;
      r.vWant = r.pace - speed;
      if (r.off > -26 && r.off < -4 && Math.abs(r.vWant) < 12) r.vWant = -12;
      const gone = r.off < -200 && r.vWant < 0 ? 1 : r.off > 620 && r.vWant > 0 ? -1 : 0;
      if (!gone) continue;
      r.pace = 92 + rnd() * 26;
      r.off = gone > 0 ? 420 + rnd() * 160 : -185;
      while (cars.some((o) => o !== r && Math.abs(o.off - r.off) < 45)) r.off += gone * 45;
      r.lat = r.tl = r.plan = (rnd() - 0.5) * 2 * EDGE;
      r.lv = 0; r.v = r.pace - speed;
    }
  }
  // the hero is up over somebody's roof and cannot come down yet
  over() {
    const { me } = this;
    return this.high && this.cars.some((r) => Math.abs(r.off) < (r.size.l + me.size.l) * HULL && Math.abs(r.lat - me.lat) < (r.size.w + me.size.w) * HULL);
  }

  // What it costs car a to make for x: how far that is from its wish, and whom it would meet there.
  cost(a, x) {
    let c = 0.1 * (x - a.want) ** 2 + 0.3 * Math.abs(x - a.plan) + 0.03 * Math.abs(x - a.lat);
    for (const b of this.all) {
      if (b === a || (b.hero && this.high)) continue;
      const d = b.off - a.off, L = reach(a, b), W = room(a, b);
      // closing speed: what a would do left alone counts too, or it would never pull out from behind anyone
      const w = (a.hero ? 0 : d > 0 ? Math.max(a.v, Math.min(a.vWant, a.v + 14)) : a.v) - b.v;
      let t0 = 0;
      if (a.tow === b && d > a.size.l + b.size.l + 1) continue;   // sitting behind this one is the idea
      if (Math.abs(d) >= L) { if (d * w <= 0 || Math.abs(w) < 2) continue; t0 = (Math.abs(d) - L) / Math.abs(w); if (t0 > LOOK) continue; }
      const soon = 1 - t0 / LOOK, from = a.lat - b.lat;
      if (this.flown && b.hero && d < 0 && Math.abs(from) < W && t0 > 0) continue;   // getting past is the pilot's business
      // the one behind does most of the giving way, and everybody gives way to the hero
      // but nobody may lean on a car that is all but alongside
      const duty = t0 < 1.2 ? 1 : a.hero ? 0.35 : b.hero || d > 0 ? 1 : 0.45;
      const short = Math.max(0, W - Math.max(Math.min(b.lat, b.plan) - x, x - Math.max(b.lat, b.plan), 0));   // of all it may sweep through
      c += duty * (short * short * 2.2 + short * 3) * (0.15 + soon * soon);
      // no cutting across somebody it is beside, or will be before it is over
      if ((x - b.lat) * from < 0 && t0 < Math.abs(x - a.lat) / DRIFT + 0.4) c += 400;
    }
    return c;
  }

  // speed: the hero's, when a person is flying it; its place on the road is then theirs too
  step(dt, time, heroLine, curv = () => 0, speed = null) {
    const { cars, me, all } = this, flown = speed !== null;
    if (flown) this.t = 0;   // no duels or convoys meanwhile
    else if (this.flown) { this.flown = false; this.dur = 6; }
    this.wishes(dt, time, heroLine, curv);
    this.high = flown && this.hero.h > OVER;
    this.crash = null;
    if (flown) { this.cruise(speed); me.plan = me.tl = clamp(me.lat + me.lv * 0.4, -EDGE, EDGE); }
    // lines: those in front choose first, those behind work round them
    for (const a of [...all].sort((p, q) => q.off - p.off)) {
      if (flown && a.hero) continue;
      // changing its mind has to be worth it, the more so when it has only just made it up
      a.set = Math.max(0, (a.set || 0) - dt);
      const was = a.plan;
      let best = a.plan, bc = this.cost(a, a.plan) - (a.set > 0 ? 9 : a.hero ? 2.5 : 1.5);
      for (let x = -EDGE; x <= EDGE + 0.01; x += STEP) { const c = this.cost(a, x); if (c < bc) { bc = c; best = x; } }
      if (!a.hero || Math.abs(a.want - best) > STEP) a.plan = best; else a.plan = a.want;
      if (Math.abs(a.plan - was) > 1.5) a.set = 2.2;
    }
    // pace: never faster than lets it settle in behind whoever is in the way
    const blocks = (a, b) => { if (this.high && (a.hero || b.hero)) return false; const W = room(a, b) - 0.35, near = Math.abs(a.lat - b.lat), then = Math.abs(a.plan - b.plan); return then < W || (near < W && !(near > W - 0.45 && Math.abs(a.plan - b.lat) > W)); };
    const order = [...all].sort((p, q) => p.off - q.off);
    for (const r of cars) { r.goal = r.vWant; r.floor = -Infinity; r.held = false; }
    me.floor = flown ? -Infinity : 0;
    // the hero brakes for nobody, so nobody drops back on to it: not the car before it, nor the one before that
    for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) {
      const a = order[i], b = order[j];
      // nor on to each other: it holds off until the lane behind it is clear
      if (!b.hero && !(flown && a.hero) && blocks(a, b)) b.floor = Math.max(b.floor, Math.max(a.floor, a.hero ? 0 : Math.min(a.v, 0) - 2) - (b.off - a.off - reach(a, b)) * 0.8);
    }
    for (let i = order.length - 1; i >= 0; i--) for (let j = i + 1; j < order.length; j++) {
      const a = order[i], b = order[j];
      if (a.hero || !blocks(a, b)) continue;
      const most = b.v + (b.off - a.off - reach(a, b)) * 0.8;
      if (a.goal > most) { a.goal = most; a.held = true; }
    }
    for (const r of cars) {
      const push = r.goal < r.floor;
      r.v = damp(r.v, clamp(Math.max(r.goal, r.floor), flown ? -160 : -34, flown ? 80 : 40), r.held || push ? 5 : 1.5, dt);
      r.off += r.v * dt;
    }
    // steering: a line that moves smoothly, and a damped spring towards it
    for (const a of all) {
      if (flown && a.hero) continue;
      a.tl = damp(a.tl, a.plan, a.hero ? 2.6 : 2.2, dt);
      let acc = a.hero ? (a.tl - a.lat) * 5.5 - a.lv * 4.2 : (a.tl - a.lat) * 5 - a.lv * 4.2;
      // side by side, a cushion of air between hulls
      for (const b of all) if (b !== a && !(b.hero && this.high) && Math.abs(b.off - a.off) < a.size.l + b.size.l + 2.5) {
        const g = a.lat - b.lat, short = room(a, b) - 0.3 - Math.abs(g);
        if (short > 0) acc += (g >= 0 ? 1 : -1) * short * (a.hero ? 3 : 14);
      }
      a.lv = clamp(a.lv + clamp(acc, -11, 11) * dt, -6, 6);
      a.lat = clamp(a.lat + a.lv * dt, -EDGE - 0.1, EDGE + 0.1);
    }
    this.part();
  }

  // Last resort: whatever happens, two hulls never share a space. It should have nothing to do.
  part() {
    const { all, stats } = this;
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j], ds = b.off - a.off, dl = b.lat - a.lat, mine = this.flown && a.hero;
      if (mine && this.high) continue;
      const fit = mine ? HULL : 1;
      const ps = (a.size.l + b.size.l) * fit - Math.abs(ds), pl = (a.size.w + b.size.w) * fit - Math.abs(dl);
      if (ps <= 0) continue;
      if (mine) { if (pl > 0) this.collide(a, b, ds, dl, ps, pl); continue; }
      stats.tight = Math.min(stats.tight, -pl);
      if (pl <= 0) continue;
      stats.overlap++;
      if (pl < ps) { const s = dl >= 0 ? 1 : -1, k = a.hero ? 0.2 : 0.5; a.lat -= s * pl * k; b.lat += s * pl * (1 - k); }
      else { const s = ds >= 0 ? 1 : -1; if (a.hero) b.off += s * ps; else { a.off -= s * ps / 2; b.off += s * ps / 2; } }
    }
  }

  // The pilot has hit somebody. nose: the closing speed of a shunt from behind; side: which side a swipe was on.
  collide(a, b, ds, dl, ps, pl) {
    const front = ds >= 0 ? 1 : -1, side = dl >= 0 ? 1 : -1, closing = -front * b.v;
    if (pl < ps) {
      a.lat -= side * pl * 0.4; b.lat += side * pl * 0.6;
      const k = Math.max(0, (a.lv - b.lv) * side);
      a.lv -= side * (k * 0.8 + 1); b.lv = clamp(b.lv + side * (k * 0.6 + 1), -6, 6);
      this.crash = { nose: 0, side, k };
    } else {
      b.off += front * ps;
      if (front > 0) this.crash = { nose: Math.max(0, closing), side, k: Math.max(0, closing) / 6 };   // the pilot loses the speed; seen from there b then pulls away
      else { b.v = Math.min(b.v, -4); this.crash = { nose: 0, side, k: Math.max(0, closing) / 8 }; }
    }
  }
}
