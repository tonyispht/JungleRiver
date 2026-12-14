import * as THREE from 'three';
import { Builder, tube } from './plants.js';
import { rng } from './textures.js';

/* Old wooden canoe. Local -z is the bow. Only the front half is ever in view. */
export function makeCanoe(T) {
  const group = new THREE.Group();
  const BOW = -2.75, STERN = 1.6;
  const halfW = (z) => { const t = THREE.MathUtils.clamp((z - BOW) / 2.6, 0, 1); return 0.008 + 0.55 * Math.pow(Math.sin(t * Math.PI / 2), 0.85); };
  const rim = (z) => { const t = THREE.MathUtils.clamp(1 - (z - BOW) / 1.5, 0, 1); return 0.35 + 0.27 * t * t; };
  const floor = (z) => { const t = THREE.MathUtils.clamp(1 - (z - BOW) / 1.0, 0, 1); return 0.055 + 0.33 * t * t * t; };

  const wood = (color, rough, ru = 1, rv = 1) => {
    const map = T.wood.map.clone(), nm = T.wood.normal.clone();
    map.repeat.set(ru, rv); nm.repeat.set(ru, rv);
    map.needsUpdate = nm.needsUpdate = true;
    return new THREE.MeshPhysicalMaterial({ map, normalMap: nm, normalScale: new THREE.Vector2(1.6, 1.6), color, roughness: rough + 0.12, side: THREE.DoubleSide, envMapIntensity: 0.9, clearcoat: 0.45, clearcoatRoughness: 0.18 });
  };
  const inner = wood(0xffeed6, 0.55);
  const outer = wood(0xa8917a, 0.4);
  const trim = wood(0xf0d6b8, 0.42, 2, 0.4);

  // hull shell, u along the length so grain follows the boat
  const shell = (inset, lift, mat, deep) => {
    const b = new Builder(), NZ = 60, NA = 24;
    for (let j = 0; j <= NZ; j++) {
      const z = BOW + (STERN - BOW) * j / NZ;
      const w = Math.max(0.002, halfW(z) - inset), top = rim(z), bot = floor(z) - lift;
      for (let i = 0; i <= NA; i++) {
        const a = -1 + 2 * i / NA;
        const x = w * Math.sign(a) * Math.pow(Math.abs(a), 0.85);
        let y = bot + (top - bot) * Math.pow(Math.abs(a), deep);
        const lap = Math.abs(a) > 0.2 ? ((Math.abs(a) * 4) % 1) * 0.008 : 0; // overlapping planks
        b.vert(new THREE.Vector3(x, y + lap, z), new THREE.Vector3(0, 1, 0), (z - BOW) * 0.42, i / NA * 1.6, 1);
      }
    }
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NA; i++) {
      const k = j * (NA + 1) + i;
      b.i.push(k, k + NA + 1, k + NA + 2, k, k + NA + 2, k + 1);
    }
    const g = b.geo(); g.deleteAttribute('color'); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = m.castShadow = true; group.add(m);
  };
  shell(0.045, 0, inner, 2.6);
  shell(0, 0.14, outer, 2.4);

  const add = (geo, mat) => {
    geo.deleteAttribute('color');
    // grain along the tube
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i) * 0.3);
    const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; group.add(m); return m;
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  for (const side of [-1, 1]) {
    const rail = [], inwale = [];
    for (let z = BOW; z <= STERN; z += 0.25) {
      rail.push(V(side * (halfW(z) - 0.012), rim(z) + 0.012, z));
      inwale.push(V(side * Math.max(0.002, halfW(z) - 0.075), rim(z) - 0.065, z));
    }
    add(tube(rail, 0.036, 0.036, 9, 60), trim);
    add(tube(inwale, 0.015, 0.015, 6, 50), trim);
    for (let z = BOW + 0.35; z < STERN; z += 0.55) { // brass-headed pegs
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 6), new THREE.MeshStandardMaterial({ color: 0x8a6a35, metalness: 0.85, roughness: 0.38 }));
      p.position.set(side * (halfW(z) - 0.012), rim(z) + 0.047, z); group.add(p);
    }
  }
  // ribs
  for (let z = -1.85; z < 1.4; z += 0.46) {
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const a = -1 + i / 6, w = halfW(z) - 0.065;
      const bot = floor(z) + 0.014, top = rim(z) - 0.02;
      pts.push(V(w * Math.sign(a) * Math.pow(Math.abs(a), 0.85), bot + (top - bot) * Math.pow(Math.abs(a), 2.6), z));
    }
    add(tube(pts, 0.019, 0.019, 6, 26), trim);
  }
  // stem post
  add(tube([V(0, -0.12, BOW + 0.34), V(0, 0.28, BOW + 0.05), V(0, 0.62, BOW), V(0, 0.74, BOW - 0.03)], 0.042, 0.028, 9, 18), trim);

  // rope lashings at the stem and along the rails
  {
    const twine = new THREE.MeshStandardMaterial({ color: 0x7d6a43, roughness: 0.92, normalMap: T.bark.normal, normalScale: new THREE.Vector2(2, 2) });
    const wrap = (c, axis, rad, turns, len) => {
      const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), axis.clone().normalize()), pts = [];
      for (let i = 0; i <= turns * 14; i++) {
        const a = i / 14 * Math.PI * 2;
        pts.push(V(Math.cos(a) * rad, (i / (turns * 14) - 0.5) * len, Math.sin(a) * rad).applyQuaternion(q).add(c));
      }
      group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), turns * 40, 0.0075, 6), twine));
    };
    wrap(V(0, 0.565, BOW + 0.012), V(0, 1, 0), 0.042, 6, 0.09);
    for (const side of [-1, 1]) for (const z of [-1.82, -0.75]) {
      wrap(V(side * (halfW(z) - 0.012), rim(z) + 0.012, z), V(side * (halfW(z + 0.1) - halfW(z - 0.1)), rim(z + 0.1) - rim(z - 0.1), 0.2), 0.042, 7, 0.11);
    }
  }

  // little triangular deck at the bow
  {
    const z0 = BOW + 0.04, z1 = BOW + 0.55;
    const s = new THREE.Shape();
    s.moveTo(0, -z0);
    s.lineTo(halfW(z1) - 0.03, -z1);
    s.quadraticCurveTo(0, -z1 + 0.1, -halfW(z1) + 0.03, -z1);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.025, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 });
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + rim(p.getZ(i)) - 0.045);
    g.computeVertexNormals();
    group.add(new THREE.Mesh(g, trim));
  }
  // thwart
  {
    const z = -1.25;
    const m = new THREE.Mesh(new THREE.BoxGeometry(halfW(z) * 2 - 0.06, 0.032, 0.11), trim);
    m.position.set(0, rim(z) - 0.055, z); group.add(m);
  }
  // coil of old rope
  {
    const rope = new THREE.MeshStandardMaterial({ color: 0x9c8559, roughness: 0.95, normalMap: T.bark.normal, normalScale: new THREE.Vector2(2, 2) });
    const pts = [];
    for (let i = 0; i <= 150; i++) {
      const a = i / 150 * Math.PI * 2 * 4.3, rad = 0.135 - i * 0.00028 + Math.sin(i * 0.7) * 0.006;
      pts.push(V(Math.cos(a) * rad + 0.06, floor(-1.7) + 0.02 + i * 0.00033, Math.sin(a) * rad - 1.72));
    }
    pts.push(V(-0.12, 0.2, -1.95), V(-0.05, 0.4, -2.15), V(0, rim(-2.3) - 0.01, -2.3));
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 260, 0.015, 7), rope));
  }
  // leaves that have fallen aboard, and a skin of rainwater
  {
    const r = rng(31);
    const g = new THREE.PlaneGeometry(0.08, 0.16); g.rotateX(-Math.PI / 2);
    for (let i = 0; i < 9; i++) {
      const col = r() < 0.5 ? new THREE.Color(1.5, 0.65, 0.15) : new THREE.Color(0.75, 0.55, 0.2);
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: T.broad.map, alphaTest: 0.4, color: col, roughness: 0.3, side: THREE.DoubleSide }));
      const z = -0.6 - r() * 1.4;
      m.position.set((r() - 0.5) * halfW(z) * 1.1, floor(z) + 0.022, z); m.rotation.y = r() * 7;
      group.add(m);
    }
    const pud = new THREE.Mesh(new THREE.CircleGeometry(0.22, 30), new THREE.MeshStandardMaterial({ color: 0x1a1710, roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.7 }));
    pud.rotation.x = -Math.PI / 2; pud.scale.set(0.8, 2.2, 1); pud.position.set(-0.04, 0.068, -0.95);
    group.add(pud);
  }
  return { group };
}
