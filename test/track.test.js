import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Track, newFrame, DS, CHUNK, buildTrackChunk } from '../src/track.js';

test('centreline always advances toward -Z and stays finite', () => {
  for (const seed of [1, 7, 4242, 99999]) {
    const t = new Track(seed);
    let prev = t.get(0);
    for (let i = 1; i < 20000; i++) {
      const s = t.get(i);
      assert.ok(s.z < prev.z, `z must decrease (seed ${seed}, i ${i})`);
      assert.ok(Number.isFinite(s.x + s.y + s.z + s.yaw + s.pitch + s.roll));
      assert.ok(s.y > 20 && s.y < 260 + 800 * t.climbAt(i * DS), `altitude in range, got ${s.y}`);
      assert.ok(Math.abs(s.pitch) < 0.55, `no slope steeper than the car can fly, got ${s.pitch}`);
      assert.ok(Math.abs(s.roll) <= 0.62 + 1e-9);
      prev = s;
    }
  }
});

test('frame is orthonormal and survives trimming', () => {
  const t = new Track(3);
  const F = newFrame();
  for (let s = 0; s < 30000; s += 137.5) {
    t.frame(s, F);
    assert.ok(Math.abs(F.fwd.length() - 1) < 1e-6);
    assert.ok(Math.abs(F.fwd.dot(F.up)) < 1e-6);
    assert.ok(Math.abs(F.right.dot(F.up)) < 1e-6);
    t.trim(s);
    const i = t.indexAtZ(F.pos.z);
    assert.ok(Math.abs(i * DS - s) <= DS * 2, 'indexAtZ inverts the path');
  }
  assert.ok(t.S.length < 5000, 'old samples are released');
});

test('the road climbs above the cloud deck now and then, and comes back', () => {
  const t = new Track(11);
  let top = 0, after = 1e9, peak = -1;
  for (let i = 0; i < 25000; i++) { const y = t.get(i).y; if (y > top) { top = y; peak = i; } }
  for (let i = peak; i < 25000; i++) after = Math.min(after, t.get(i).y);
  assert.ok(top > 800, `peaks above the deck, got ${top}`);
  assert.ok(after < 260, `returns to the city, got ${after}`);
});

test('open deck, structures and pads keep clear of tunnels and of each other', () => {
  for (const seed of [2, 31, 777]) {
    const t = new Track(seed);
    t.get(40000);
    assert.ok(t.opens.length > 3 && t.structs.length > 10, 'the route has open stretches and structures');
    const inTun = (a, b) => t.tunnels.some((u) => u.a < b && u.b > a);
    const inOpen = (a, b) => t.opens.some((o) => o.a < b && o.b > a);
    for (const o of t.opens) assert.ok(!inTun(o.a, o.b), 'no open deck inside a tunnel');
    for (const st of t.structs) {
      assert.ok(!inTun(st.s, st.s + st.len), 'no structure inside a tunnel');
      assert.ok(!inOpen(st.s, st.s + st.len), 'no structure on an open deck');
    }
    for (const p of t.pads) assert.ok(!inOpen(p.s, p.s + p.len), 'no boost pad over the gap');
    for (let i = 0; i < 40000; i += 7) { const s = t.get(i); assert.ok(s.slot >= 0 && s.slot <= 3.6 + 1e-9 && !(s.slot > 0 && s.tun)); }
  }
});

test('nothing under the road comes up through it, however far it leans', () => {
  const white = new THREE.Color(1, 1, 1), pal = new Proxy({ neon: [white, white, white, white] }, { get: (o, k) => o[k] ?? white });
  const mats = new Proxy({}, { get: () => new THREE.MeshBasicMaterial() }), F = newFrame(), m = new THREE.Matrix4(), v = new THREE.Vector3(), d = new THREE.Vector3();
  let steep = 0;
  for (const seed of [9, 21, 77]) {
    const t = new Track(seed);
    for (let c = 0; c < 160; c++) {
      t.frame(c * CHUNK + 6, F);   // where the pier or the lifter stands
      if (Math.abs(F.roll) < 0.3) continue;
      steep++;
      const g = buildTrackChunk(t, c, mats, () => pal, () => {}), E = newFrame();
      g.traverse((o) => {
        if (!o.isInstancedMesh || o.geometry.type !== 'BoxGeometry') return;
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, m);
          for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) for (const k of [-0.5, 0, 0.5]) {
            d.copy(v.set(a / 8, b / 8, k).applyMatrix4(m).add(g.position)).sub(F.pos);
            const z = d.dot(F.fwd);
            if (Math.abs(z) > 5) continue;
            t.frame(c * CHUNK + 6 + z, E);
            d.copy(v).sub(E.pos);
            const x = d.dot(E.right), y = d.dot(E.up);
            assert.ok(!(Math.abs(x) < 9.9 && y > 0.02 && y < 4), `seed ${seed}, chunk ${c}: a part stands ${y.toFixed(2)} m out of the road at x ${x.toFixed(1)}, lean ${F.roll.toFixed(2)}`);
          }
        }
      });
    }
  }
  assert.ok(steep > 10, `enough steep bends looked at, got ${steep}`);
});

test('the road knows how far it is to the mouths of a tunnel, for what it mirrors', () => {
  const t = new Track(21, { tunnel: true }), F = newFrame();
  t.get(3000);
  const { a, b } = t.tunnels[0];
  assert.deepEqual(t.tube(a + 10), { a: -10, b: b - a - 10 });
  assert.equal(t.tube(a - 300).a, 300, 'it is seen coming');
  assert.equal(t.tube(a - 900).a, 1e6, 'far from any tunnel there is none');
  assert.equal(new Track(21, { tunnel: true }).tube(a - 300).a, 300, 'even where the road ahead is not laid yet');
  const pal = { edge: new THREE.Color(1, 0, 1), neon: [0, 1, 2, 3].map(() => new THREE.Color()) }, m = new THREE.MeshBasicMaterial();
  const mats = { track: m, box: m, steam: m, glass: m, jet: m };
  const c = Math.floor((a + 20) / CHUNK), g = buildTrackChunk(t, c, mats, () => pal, () => {}).children[0].geometry;
  const tube = g.attributes.aTube, fwd = g.attributes.aFwd, per = tube.count / (CHUNK / DS + 1);
  for (let r = 0; r <= CHUNK / DS; r += 16) {
    const s = c * CHUNK + r * DS, i = r * per;
    assert.ok(Math.abs(tube.getZ(i) - (a - s)) < 1e-2 && Math.abs(tube.getW(i) - (b - s)) < 1e-2, `ring at ${s}`);
    t.frame(s, F);
    assert.ok(Math.abs(fwd.getZ(i) - F.fwd.z) < 1e-5);
  }
});
