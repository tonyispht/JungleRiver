import * as THREE from 'three';
import { rng } from './textures.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

class Builder {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  vert(p, n, u, v, c) {
    this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.u.push(u, v); this.c.push(c, c, c);
    return this.p.length / 3 - 1;
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    return g;
  }
}

// Curved leaf strip that arcs out from base and droops; V-folded along the midrib
function strip(b, base, yaw, pitch, len, wid, droop, segs, fold, shade = 1) {
  const dir = V(Math.cos(yaw), 0, Math.sin(yaw));
  const side = V(-dir.z, 0, dir.x);
  const pos = base.clone();
  const rows = [];
  for (let k = 0; k <= segs; k++) {
    const t = k / segs;
    const a = pitch - droop * t * t;
    const fwd = dir.clone().multiplyScalar(Math.cos(a)).add(V(0, Math.sin(a), 0));
    const up = dir.clone().multiplyScalar(-Math.sin(a)).add(V(0, Math.cos(a), 0));
    const sh = shade * (0.55 + 0.45 * Math.min(1, t * 1.8));
    const row = [];
    for (let s = -1; s <= 1; s++) {
      const p = pos.clone().addScaledVector(side, s * wid * 0.5).addScaledVector(up, Math.abs(s) * fold * wid);
      const n = up.clone().addScaledVector(side, -s * fold).normalize();
      row.push(b.vert(p, n, 0.5 + s * 0.5, t, sh));
    }
    rows.push(row);
    pos.addScaledVector(fwd, len / segs);
  }
  for (let k = 0; k < segs; k++) for (let s = 0; s < 2; s++) {
    const a = rows[k][s], c = rows[k][s + 1], d = rows[k + 1][s + 1], e = rows[k + 1][s];
    b.i.push(a, c, d, a, d, e);
  }
}

// Flat leaf-cluster card with a soft normal pointing away from the clump centre
function card(b, centre, origin, size, r, shade) {
  const out = centre.clone().sub(origin);
  if (out.lengthSq() < 1e-4) out.set(0, 1, 0);
  out.normalize();
  const nrm = out.clone().add(V(0, 0.9, 0)).normalize();
  const face = out.clone().add(V(r() - 0.5, r() * 0.9, r() - 0.5)).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), face);
  q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), r() * Math.PI * 2));
  const ids = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
    const p = V(x * size / 2, y * size / 2, 0).applyQuaternion(q).add(centre);
    return b.vert(p, nrm, (x + 1) / 2, (y + 1) / 2, shade);
  });
  b.i.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
}

function clump(b, origin, rx, ry, rz, count, size, r, shade = 1) {
  for (let i = 0; i < count; i++) {
    const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    const d = 0.45 + 0.55 * Math.sqrt(r());
    const p = V(origin.x + Math.cos(a) * s * rx * d, origin.y + u * ry * d, origin.z + Math.sin(a) * s * rz * d);
    const h = (p.y - (origin.y - ry)) / (2 * ry);
    card(b, p, origin, size * (0.75 + r() * 0.5), r, shade * (0.3 + 0.75 * h + r() * 0.15));
  }
}

function tube(points, r0, r1, radial, segs, vScale = 0.5) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(segs, false);
  const b = new Builder();
  const len = curve.getLength();
  for (let k = 0; k <= segs; k++) {
    const t = k / segs, c = curve.getPointAt(t);
    const rad = THREE.MathUtils.lerp(r0, r1, t) * (1 + Math.max(0, 0.1 - t) * 6);
    for (let j = 0; j <= radial; j++) {
      const a = j / radial * Math.PI * 2;
      const n = frames.normals[k].clone().multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[k], Math.sin(a));
      b.vert(c.clone().addScaledVector(n, rad), n, j / radial * Math.max(1, Math.round(r0 * 6)), t * len * vScale, 0.6 + 0.4 * Math.min(1, t * 2.5));
    }
  }
  const w = radial + 1;
  for (let k = 0; k < segs; k++) for (let j = 0; j < radial; j++) {
    const a = k * w + j;
    b.i.push(a, a + 1, a + w + 1, a, a + w + 1, a + w);
  }
  return b.geo();
}

function merge(list) {
  const b = new Builder();
  let off = 0;
  for (const g of list) {
    const P = g.attributes.position.array, N = g.attributes.normal.array, U = g.attributes.uv.array, C = g.attributes.color.array;
    for (const x of P) b.p.push(x);
    for (const x of N) b.n.push(x);
    for (const x of U) b.u.push(x);
    for (const x of C) b.c.push(x);
    for (const x of g.index.array) b.i.push(x + off);
    off += P.length / 3;
  }
  return b.geo();
}

/* Each species is a list of parts {geo, mat}; all parts share instance transforms */
export function makeSpecies() {
  const r = rng(1234);
  const S = {};

  // Palm crowns (two variants) with trunks
  const palm = (name, height, lean, fronds, flen) => {
    const b = new Builder();
    const top = V(lean, height, 0);
    for (let i = 0; i < fronds; i++) {
      const up = i / fronds;
      strip(b, top, i * 2.399 + r() * 0.3, 1.25 - up * 1.3 + (r() - 0.5) * 0.25, flen * (0.8 + r() * 0.35), flen * 0.36, 1.5 + r() * 0.7, 9, 0.16, 0.8 + 0.3 * (1 - up));
    }
    const trunk = tube([V(0, -0.5, 0), V(lean * 0.2, height * 0.45, 0), V(lean, height, 0)], height * 0.028 + 0.05, height * 0.018 + 0.04, 7, 8, 0.8);
    S[name] = [{ geo: b.geo(), mat: 'frond' }, { geo: trunk, mat: 'bark' }];
  };
  palm('palmTall', 7.5, 1.1, 13, 3.8);
  palm('palmMid', 3.6, 0.6, 12, 3.2);
  palm('palmLow', 0.9, 0.15, 10, 2.4);

  // Leafy shrubs
  for (const [name, n, rx, ry, size, mat] of [['bushA', 56, 1.25, 0.85, 0.7, 'cluster'], ['bushB', 30, 0.85, 0.7, 0.6, 'cluster2']]) {
    const b = new Builder();
    clump(b, V(0, ry * 0.75, 0), rx, ry, rx, n, size, r);
    S[name] = [{ geo: b.geo(), mat }];
  }

  // Fern rosette
  {
    const b = new Builder();
    for (let i = 0; i < 13; i++) strip(b, V(0, 0.12, 0), i * 2.399, 0.55 + r() * 0.75, 0.9 + r() * 0.6, 0.42, 1.5 + r() * 0.6, 7, 0.1, 0.8 + r() * 0.35);
    S.fern = [{ geo: b.geo(), mat: 'fern' }];
  }
  // Broad-leaf plant
  {
    const b = new Builder();
    const stems = [];
    for (let i = 0; i < 9; i++) {
      const yaw = i * 2.399, h = 0.35 + r() * 1.1;
      const base = V(Math.cos(yaw) * 0.3, h, Math.sin(yaw) * 0.3);
      strip(b, base, yaw, 0.35 + r() * 0.8, 0.9 + r() * 0.6, 0.5 + r() * 0.25, 1.1 + r() * 0.8, 7, 0.14, 0.8 + r() * 0.35);
      stems.push(tube([V(0, -0.1, 0), V(base.x * 0.4, h * 0.7, base.z * 0.4), base], 0.03, 0.018, 4, 4));
    }
    S.broad = [{ geo: b.geo(), mat: 'broad' }, { geo: merge(stems), mat: 'bark' }];
  }
  // Reeds / grass tuft at the waterline
  {
    const b = new Builder();
    for (let i = 0; i < 26; i++) strip(b, V((r() - 0.5) * 0.5, -0.05, (r() - 0.5) * 0.5), r() * 7, 0.8 + r() * 0.7, 0.5 + r() * 0.8, 0.09, 1.2 + r() * 1.3, 6, 0.2, 0.8 + r() * 0.4);
    S.grass = [{ geo: b.geo(), mat: 'blade' }];
  }
  // Bromeliad rosette that hugs trunks
  {
    const b = new Builder();
    for (let i = 0; i < 40; i++) strip(b, V(0, 0, 0), i * 2.399, -0.2 + r() * 1.5, 0.6 + r() * 0.6, 0.11, 1.2 + r(), 6, 0.25, 0.75 + r() * 0.45);
    S.brom = [{ geo: b.geo(), mat: 'blade' }];
  }
  // Jungle trees with buttressed trunks and layered canopy
  for (const [name, H, lean] of [['treeA', 17, 1.5], ['treeB', 13, -1.0]]) {
    const b = new Builder(), wood = [];
    wood.push(tube([V(0, -0.6, 0), V(lean * 0.15, H * 0.3, 0.2), V(lean * 0.6, H * 0.65, -0.15), V(lean, H, 0)], 0.3, 0.13, 9, 14));
    for (let i = 0; i < 5; i++) {
      const y = H * (0.52 + i * 0.1), a = i * 2.399, L = 2.2 + r() * 2.2;
      const s = V(lean * (y / H) * 0.85, y, 0);
      const e = V(s.x + Math.cos(a) * L, y + 1 + r(), Math.sin(a) * L);
      wood.push(tube([s, s.clone().lerp(e, 0.5).add(V(0, -0.2, 0)), e], 0.11, 0.035, 5, 6));
      clump(b, e, 1.9, 1.0, 1.9, 38, 1.1, r);
    }
    clump(b, V(lean, H + 0.5, 0), 3, 1.8, 3, 70, 1.3, r);
    for (let i = 0; i < 4; i++) { // buttress roots
      const a = i * 1.7 + r();
      wood.push(tube([V(0, 1.3, 0), V(Math.cos(a) * 0.45, 0.35, Math.sin(a) * 0.45), V(Math.cos(a) * 1.3, -0.25, Math.sin(a) * 1.3)], 0.13, 0.04, 5, 6));
    }
    S[name] = [{ geo: merge(wood), mat: 'bark' }, { geo: b.geo(), mat: 'cluster' }];
  }
  // Thin understory trunk with hanging creepers
  {
    const w = tube([V(0, -0.5, 0), V(0.35, 3.5, 0.1), V(-0.1, 7.5, -0.2), V(0.4, 11, 0)], 0.11, 0.06, 6, 12);
    const b = new Builder();
    clump(b, V(0.4, 10.5, 0), 1.7, 1.3, 1.7, 36, 1.0, r);
    for (let i = 0; i < 9; i++) card(b, V(r() * 0.5 - 0.1, 1 + i * 0.9, r() * 0.3 - 0.15), V(0.2, i, 0), 0.65, r, 0.55 + r() * 0.4);
    S.pole = [{ geo: w, mat: 'bark' }, { geo: b.geo(), mat: 'cluster' }];
  }
  // Big wall of foliage for depth
  {
    const b = new Builder();
    clump(b, V(0, 3.2, 0), 3.4, 3.4, 3.4, 120, 1.9, r);
    S.mass = [{ geo: b.geo(), mat: 'cluster' }];
  }
  // Hanging vine curtain (origin at top)
  {
    const b = new Builder();
    for (let i = 0; i < 7; i++) {
      const x = (r() - 0.5) * 2.2, z = (r() - 0.5) * 0.9, L = 1.2 + r() * 3.2, a = r() * 3.14;
      const dx = Math.cos(a) * 0.19, dz = Math.sin(a) * 0.19, n = V(-Math.sin(a), 0.5, Math.cos(a)).normalize();
      const v = (px, py, pz, u, vv) => b.vert(V(px, py, pz), n, u, vv, 0.85);
      const q = [v(x - dx, 0, z - dz, 0, 0), v(x + dx, 0, z + dz, 1, 0), v(x + dx, -L, z + dz, 1, 1), v(x - dx, -L, z - dz, 0, 1)];
      b.i.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
    S.vines = [{ geo: b.geo(), mat: 'vine' }];
  }
  // Fallen log and roots reaching into the water (lies along +x, toward the river)
  {
    const g = [tube([V(-2.5, 0.8, 0), V(-0.5, 0.3, 0.2), V(1.2, 0.06, 0.1), V(2.4, -0.25, -0.1)], 0.19, 0.07, 7, 12)];
    for (let i = 0; i < 9; i++) {
      const z = (r() - 0.5) * 2.4, L = 0.6 + r() * 1.0;
      g.push(tube([V(-0.8, 0.5 + r() * 0.4, z * 0.6), V(0, 0.3 + r() * 0.2, z), V(L, -0.2, z + (r() - 0.5))], 0.035, 0.012, 4, 7));
    }
    S.roots = [{ geo: merge(g), mat: 'bark' }];
  }
  // Great arching limb over the river, with leaves, epiphytes and vines
  {
    const pts = [V(-10, 6.0, 0), V(-6, 9.6, 0.4), V(-1, 10.3, -0.3), V(4, 9.4, 0.5), V(10, 10.5, 0)];
    const wood = [tube(pts, 0.24, 0.08, 7, 26)];
    const curve = new THREE.CatmullRomCurve3(pts);
    const leaves = new Builder(), hang = new Builder(), ep = new Builder();
    for (let i = 1; i < 10; i++) {
      const p = curve.getPointAt(i / 10);
      if (i % 2) clump(leaves, p.clone().add(V(0, 0.7, (r() - 0.5) * 1.5)), 1.3, 0.7, 1.1, 22, 0.8, r);
      if (i % 3 === 0) for (let k = 0; k < 22; k++) strip(ep, p.clone(), k * 2.399, -0.3 + r() * 1.5, 0.5 + r() * 0.5, 0.11, 1.3 + r(), 5, 0.25, 0.8 + r() * 0.4);
      for (let k = 0; k < 2; k++) {
        const x = p.x + r() - 0.5, L = 0.8 + r() * 2.8, n = V(0, 0.4, 1).normalize();
        const v = (px, py, u, vv) => hang.vert(V(px, py, p.z), n, u, vv, 0.8);
        const q = [v(x - 0.18, p.y, 0, 0), v(x + 0.18, p.y, 1, 0), v(x + 0.18, p.y - L, 1, 1), v(x - 0.18, p.y - L, 0, 1)];
        hang.i.push(q[0], q[1], q[2], q[0], q[2], q[3]);
      }
    }
    S.arch = [{ geo: merge(wood), mat: 'bark' }, { geo: leaves.geo(), mat: 'cluster' }, { geo: hang.geo(), mat: 'vine' }, { geo: ep.geo(), mat: 'blade' }];
  }
  // Mossy boulders
  {
    const g = new THREE.IcosahedronGeometry(1, 12);
    const p = g.attributes.position, n = p.count;
    const bump = (x, y, z) => Math.sin(x * 2.3 + y * 1.7) * Math.sin(z * 2.9 + x) * 0.2 + Math.sin(x * 6.1 + z * 4.3) * Math.sin(y * 5.7) * 0.07 + Math.sin(y * 13 + x * 11) * Math.sin(z * 12) * 0.02;
    const col = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + bump(x, y, z);
      p.setXYZ(i, x * k, y * k * 0.62, z * k * 0.9);
      const moss = THREE.MathUtils.smoothstep(y + bump(z, x, y), 0.15, 0.75), wet = y < 0.0 ? 0.45 : 1;
      col.set([(1 - moss * 0.55) * wet, (1 + moss * 0.25) * wet, (1 - moss * 0.75) * wet], i * 3);
      uv.set([(x + z * 0.6) * 0.7, (y + z * 0.4) * 0.7], i * 2);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.computeVertexNormals();
    S.rock = [{ geo: g, mat: 'rock' }];
  }
  // Twisting lianas dropping from the canopy (origin at top)
  {
    const g = [];
    for (let i = 0; i < 4; i++) {
      const x = (r() - 0.5) * 1.6, z = (r() - 0.5), L = 5 + r() * 5, a = r() * 7;
      const pts = [];
      for (let k = 0; k <= 8; k++) pts.push(V(x + Math.sin(a + k * 1.3) * 0.18, -L * k / 8, z + Math.cos(a + k * 1.1) * 0.18));
      g.push(tube(pts, 0.035, 0.014, 5, 30));
    }
    S.lianas = [{ geo: merge(g), mat: 'bark' }];
  }
  // Heliconia: red and gold hanging bracts among broad leaves
  {
    const petals = new Builder(), leaves = new Builder(), stems = [];
    for (let i = 0; i < 3; i++) {
      const x = (r() - 0.5) * 0.7, z = (r() - 0.5) * 0.7, H = 1.0 + r() * 0.7;
      stems.push(tube([V(0, -0.1, 0), V(x * 0.6, H * 0.6, z * 0.6), V(x, H, z)], 0.025, 0.012, 5, 6));
      for (let k = 0; k < 7; k++) {
        const s = k % 2 ? 1 : -1;
        strip(petals, V(x, H - k * 0.085, z), (s > 0 ? 0 : Math.PI) + (r() - 0.5) * 0.3, 0.35, 0.27 - k * 0.012, 0.09, -0.9, 5, 0.4, 1.1);
      }
    }
    for (let i = 0; i < 6; i++) strip(leaves, V(0, 0.15, 0), i * 2.399, 0.9 + r() * 0.5, 1.1 + r() * 0.5, 0.36, 1.0 + r(), 8, 0.14, 0.9);
    S.helic = [{ geo: petals.geo(), mat: 'bloom' }, { geo: leaves.geo(), mat: 'broad' }, { geo: merge(stems), mat: 'bark' }];
  }
  // Lily pads with the odd white flower
  {
    const pads = new Builder(), flower = new Builder();
    const up = V(0, 1, 0);
    for (let i = 0; i < 11; i++) {
      const cx = (r() - 0.5) * 1.5, cz = (r() - 0.5) * 2.6, R = 0.09 + r() * 0.13, a0 = r() * 7, sh = 0.8 + r() * 0.4;
      const c = pads.vert(V(cx, 0.012, cz), up, 0.5, 0.45, sh);
      let prev = null;
      for (let k = 0; k <= 16; k++) {
        const a = a0 + k / 16 * 5.8;
        const v = pads.vert(V(cx + Math.cos(a) * R, 0.012 + r() * 0.006, cz + Math.sin(a) * R), up, 0.5 + Math.cos(a) * 0.28, 0.45 + Math.sin(a) * 0.28, sh);
        if (prev !== null) pads.i.push(c, v, prev);
        prev = v;
      }
    }
    for (let i = 0; i < 2; i++) {
      const c = V((r() - 0.5) * 1.2, 0.04, (r() - 0.5) * 2);
      for (let k = 0; k < 14; k++) strip(flower, c, k * 2.399, 0.3 + k / 14 * 0.9, 0.12 - k * 0.003, 0.045, -0.3, 4, 0.25, 1.4);
    }
    S.lily = [{ geo: pads.geo(), mat: 'pad' }, { geo: flower.geo(), mat: 'white' }];
  }
  return S;
}

export { tube, Builder };
