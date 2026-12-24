import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Track } from '../src/track.js';
import { Megas } from '../src/far.js';

// how near the road comes to any part of the great structures, over a long flight
function nearest(seed) {
  const track = new Track(seed), megas = new Megas({ add() {}, remove() {} }, track, seed, { value: 800 }), m = new THREE.Matrix4();
  let best = 1e9, n = 0;
  for (let S = 0; S < 24000; S += 1150) {
    megas.update(S);
    for (const g of megas.live.values()) if (g && !g.seen) {
      g.seen = true; n++;
      const im = g.children.find((o) => o.isInstancedMesh), parts = [];
      for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); const e = m.elements; parts.push([g.position.x + e[12], g.position.z + e[14], e[0] / 2, e[10] / 2]); }
      const z = parts.flatMap((p) => [p[1] - p[3], p[1] + p[3]]), hi = Math.max(...z) + 300, lo = Math.min(...z) - 300;
      for (let i = track.indexAtZ(Math.min(hi, 0)), s = track.get(i); s.z > lo; s = track.get(i += 8)) for (const [x, pz, w, d] of parts) best = Math.min(best, Math.hypot(Math.max(Math.abs(s.x - x) - w, 0), Math.max(Math.abs(s.z - pz) - d, 0)));
    }
  }
  return { best, n };
}
// the last four are routes that used to go straight through one
test('the road never runs into one of the great structures', () => {
  for (const seed of [1, 42, 4242, 194804, 788642, 1156256, 1423326]) {
    const { best, n } = nearest(seed);
    assert.ok(n > 10 && best > 300, `seed ${seed}: ${n} built, the nearest ${best.toFixed(0)} m from the road`);
  }
});
