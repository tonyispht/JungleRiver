import * as THREE from 'three';

// Seeded random so every visit grows a consistent jungle
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

// Sobel normal map from a height canvas
function normalFrom(c, strength, repeat) {
  const w = c.width, h = c.height;
  const src = c.getContext('2d').getImageData(0, 0, w, h).data;
  const ht = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) ht[i] = (src[i * 4] * 0.3 + src[i * 4 + 1] * 0.6 + src[i * 4 + 2] * 0.1) / 255;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const ym = ((y - 1 + h) % h) * w, yp = ((y + 1) % h) * w, y0 = y * w;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w, xp = (x + 1) % w;
      const nx = -(ht[y0 + xp] - ht[y0 + xm]) * strength;
      const ny = -(ht[yp + x] - ht[ym + x]) * strength;
      const l = Math.hypot(nx, ny, 1);
      const o = (y0 + x) * 4;
      out[o] = (nx / l * 0.5 + 0.5) * 255;
      out[o + 1] = (ny / l * 0.5 + 0.5) * 255;
      out[o + 2] = (1 / l * 0.5 + 0.5) * 255;
      out[o + 3] = 255;
    }
  }
  return dataTex(out, w, h, false, repeat);
}

function dataTex(data, w, h, srgb, repeat) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// Cutout texture: bleed leaf color into transparent pixels so mips don't get dark halos
function cutout(c, bleed) {
  const w = c.width, h = c.height;
  const d = c.getContext('2d').getImageData(0, 0, w, h).data;
  const out = new Uint8Array(d.length);
  out.set(d);
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 40) { out[i] = bleed[0]; out[i + 1] = bleed[1]; out[i + 2] = bleed[2]; }
  }
  return dataTex(out, w, h, true, false);
}

// One pointed leaf with midrib and side veins, drawn from base (0,0) along +y
function leafShape(g, len, wid, hue, sat, lit, r, hc) {
  const path = (ctx) => {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(wid * 0.75, len * 0.18, wid * 0.6, len * 0.7, 0, len);
    ctx.bezierCurveTo(-wid * 0.6, len * 0.7, -wid * 0.75, len * 0.18, 0, 0);
    ctx.closePath();
  };
  const grd = g.createLinearGradient(-wid / 2, 0, wid / 2, len);
  grd.addColorStop(0, `hsl(${hue},${sat}%,${lit * 0.7}%)`);
  grd.addColorStop(0.55, `hsl(${hue - 6},${sat}%,${lit}%)`);
  grd.addColorStop(1, `hsl(${hue - 16},${sat}%,${lit * 1.18}%)`);
  g.fillStyle = grd; path(g); g.fill();
  g.strokeStyle = `hsla(${hue - 22},${sat}%,${lit * 1.7}%,.75)`;
  g.lineWidth = Math.max(1, wid * 0.035);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(0, len * 0.94); g.stroke();
  g.lineWidth = Math.max(0.6, wid * 0.012);
  g.strokeStyle = `hsla(${hue - 18},${sat}%,${lit * 1.45}%,.45)`;
  for (let k = 0.1; k < 0.82; k += 0.09) {
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(0, len * k);
      g.quadraticCurveTo(s * wid * 0.22, len * (k + 0.07), s * wid * 0.38, len * (k + 0.15));
      g.stroke();
    }
  }
  if (hc) { // height for bump
    hc.fillStyle = '#777'; path(hc); hc.fill();
    hc.strokeStyle = '#eee'; hc.lineWidth = Math.max(2, wid * 0.06);
    hc.beginPath(); hc.moveTo(0, 0); hc.lineTo(0, len * 0.94); hc.stroke();
    hc.strokeStyle = '#333'; hc.lineWidth = Math.max(1, wid * 0.025);
    for (let k = 0.1; k < 0.82; k += 0.09) for (const s of [-1, 1]) {
      hc.beginPath(); hc.moveTo(0, len * k);
      hc.quadraticCurveTo(s * wid * 0.22, len * (k + 0.07), s * wid * 0.38, len * (k + 0.15));
      hc.stroke();
    }
  }
}

const DETAIL = matchMedia('(pointer: coarse)').matches ? 1.4 : 2;
function leafSet(w, h, strength, bleed, draw) {
  const [c, g] = canvas(w * DETAIL, h * DETAIL);
  const [hc, hg] = canvas(w * DETAIL, h * DETAIL);
  g.scale(DETAIL, DETAIL); hg.scale(DETAIL, DETAIL);
  hg.fillStyle = '#666'; hg.fillRect(0, 0, w, h);
  draw(g, hg);
  g.setTransform(DETAIL, 0, 0, DETAIL, 0, 0); hg.setTransform(DETAIL, 0, 0, DETAIL, 0, 0);
  const r = rng(w * 31 + h);
  g.globalCompositeOperation = 'source-atop'; // blemishes only on the leaves
  for (let i = 0; i < w * h / 700; i++) {
    const x = r() * w, y = r() * h, k = r();
    g.fillStyle = k < 0.5 ? `rgba(8,30,4,${0.1 + r() * 0.25})` : k < 0.93 ? `rgba(170,200,70,${0.06 + r() * 0.16})` : `rgba(110,70,20,${0.3 + r() * 0.45})`;
    g.beginPath(); g.arc(x, y, 0.5 + r() * r() * (k > 0.93 ? 3.5 : 7), 0, 7); g.fill();
  }
  for (let i = 0; i < w * h / 2600; i++) { // beads of rain
    const x = r() * w, y = r() * h, s = 0.8 + r() * r() * 3;
    g.fillStyle = 'rgba(5,20,5,.3)'; g.beginPath(); g.arc(x + s * 0.3, y + s * 0.4, s, 0, 7); g.fill();
    g.fillStyle = 'rgba(225,245,220,.6)'; g.beginPath(); g.arc(x - s * 0.3, y - s * 0.3, s * 0.35, 0, 7); g.fill();
    hg.fillStyle = 'rgba(255,255,255,.8)'; hg.beginPath(); hg.arc(x, y, s, 0, 7); hg.fill();
  }
  return { map: cutout(c, bleed), normal: normalFrom(hc, strength, false) };
}

function place(g, hg, x, y, a, fn) {
  for (const ctx of [g, hg]) { ctx.save(); ctx.translate(x, y); ctx.rotate(a); }
  fn();
  g.restore(); hg.restore();
}

export function makeTextures() {
  const r = rng(77);
  const T = {};

  // Palm frond: stem along +y with many narrow leaflets
  T.frond = leafSet(384, 1024, 2.5, [52, 92, 30], (g, hg) => {
    for (let i = 0; i < 46; i++) {
      const t = i / 46;
      const y = 30 + t * 930;
      const len = 215 * Math.sin(Math.PI * (0.12 + t * 0.82)) * (0.9 + r() * 0.2);
      for (const s of [-1, 1]) {
        const a = -s * (1.12 - t * 0.55 + (r() - 0.5) * 0.12);
        place(g, hg, 192, y + (s > 0 ? 8 : 0), a, () =>
          leafShape(g, len, 25 + r() * 7, 94 + r() * 14, 52, 25 + r() * 9, r, hg));
      }
    }
    g.strokeStyle = '#6f7d2c'; g.lineWidth = 9; g.lineCap = 'round';
    g.beginPath(); g.moveTo(192, 0); g.lineTo(192, 985); g.stroke();
  });

  // Cluster of small leaves (bushes and canopy)
  T.cluster = leafSet(512, 512, 2, [40, 78, 26], (g, hg) => {
    for (let i = 0; i < 150; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 180;
      const depth = i / 150;
      place(g, hg, 256 + Math.cos(a) * d, 256 + Math.sin(a) * d, a - Math.PI / 2 + (r() - 0.5) * 1.4, () =>
        leafShape(g, 52 + r() * 30, 28 + r() * 14, 92 + r() * 28, 48 + r() * 14, 13 + depth * 20 + r() * 8, r, hg));
    }
  });

  // Second canopy type: long drooping olive leaves
  T.cluster2 = leafSet(512, 512, 2.4, [60, 90, 26], (g, hg) => {
    for (let i = 0; i < 95; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 165;
      place(g, hg, 256 + Math.cos(a) * d, 256 + Math.sin(a) * d, a - Math.PI / 2 + (r() - 0.5) * 0.9, () =>
        leafShape(g, 75 + r() * 45, 20 + r() * 12, 78 + r() * 34, 52 + r() * 14, 13 + i / 95 * 20 + r() * 8, r, hg));
    }
  });

  // Riverbed pebbles seen through the shallows
  {
    const [c, g] = canvas(512, 512);
    g.fillStyle = '#4a3b1e'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 700; i++) {
      const x = r() * 512, y = r() * 512, s = 4 + r() * r() * 30, a = r() * 7;
      const hue = 25 + r() * 45, lit = 18 + r() * 36;
      for (const dx of [-512, 0, 512]) for (const dy of [-512, 0, 512]) {
        g.fillStyle = 'rgba(0,0,0,.45)'; g.beginPath(); g.ellipse(x + dx + 3, y + dy + 4, s, s * 0.7, a, 0, 7); g.fill();
        g.fillStyle = `hsl(${hue},${20 + (i % 5) * 7}%,${lit}%)`; g.beginPath(); g.ellipse(x + dx, y + dy, s, s * 0.7, a, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,240,200,.14)'; g.beginPath(); g.ellipse(x + dx - s * 0.25, y + dy - s * 0.25, s * 0.5, s * 0.3, a, 0, 7); g.fill();
      }
    }
    const map = new THREE.CanvasTexture(c);
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    T.pebbles = map;
  }

  // Mossy stone
  {
    const [c, g] = canvas(512, 512);
    g.fillStyle = '#56544a'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 3500; i++) {
      const v = r();
      g.fillStyle = v < 0.45 ? `rgba(20,20,16,${r() * 0.4})` : v < 0.7 ? `rgba(170,168,150,${r() * 0.3})` : `hsla(${70 + r() * 40},55%,${14 + r() * 22}%,${r() * 0.55})`;
      g.beginPath(); g.arc(r() * 512, r() * 512, 1 + r() * r() * 16, 0, 7); g.fill();
    }
    const map = new THREE.CanvasTexture(c);
    map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace;
    T.rock = { map, normal: normalFrom(c, 6, true) };
  }

  // Single broad leaf (banana / philodendron)
  T.broad = leafSet(384, 768, 3, [46, 96, 34], (g, hg) => {
    place(g, hg, 192, 16, 0, () => leafShape(g, 735, 400, 108, 55, 27, r, hg));
    g.globalCompositeOperation = 'destination-out'; // torn edges
    for (let i = 0; i < 7; i++) {
      const y = 160 + r() * 450, s = r() < 0.5 ? -1 : 1;
      g.beginPath(); g.moveTo(192 + s * 210, y); g.lineTo(192 + s * (60 + r() * 60), y + 40 + r() * 20);
      g.lineTo(192 + s * 210, y + 18); g.fill();
    }
  });

  // Grass / strap leaves (bromeliads, reeds)
  T.blade = leafSet(128, 512, 2, [66, 108, 34], (g, hg) => {
    place(g, hg, 64, 4, 0, () => {
      for (const ctx of [g]) {
        const grd = ctx.createLinearGradient(0, 0, 0, 500);
        grd.addColorStop(0, '#24420f'); grd.addColorStop(0.6, '#4c7a1e'); grd.addColorStop(1, '#93a436');
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.moveTo(-34, 0); ctx.quadraticCurveTo(-46, 250, 0, 500);
        ctx.quadraticCurveTo(46, 250, 34, 0); ctx.fill();
        ctx.strokeStyle = 'rgba(190,210,110,.35)'; ctx.lineWidth = 2;
        for (let x = -24; x <= 24; x += 8) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.quadraticCurveTo(x * 1.3, 250, 0, 490); ctx.stroke(); }
      }
      hg.strokeStyle = '#ddd'; hg.lineWidth = 4;
      for (let x = -24; x <= 24; x += 12) { hg.beginPath(); hg.moveTo(x, 0); hg.quadraticCurveTo(x * 1.3, 250, 0, 490); hg.stroke(); }
    });
  });

  // Fern frond
  T.fern = leafSet(256, 768, 2, [58, 108, 32], (g, hg) => {
    for (let i = 0; i < 26; i++) {
      const t = i / 26, y = 40 + t * 690, len = 118 * (1 - t * 0.82);
      for (const s of [-1, 1]) place(g, hg, 128, y, -s * (1.35 - t * 0.4), () =>
        leafShape(g, len, len * 0.3, 90 + r() * 12, 58, 27 + r() * 9, r, hg));
    }
    g.strokeStyle = '#55701f'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 750); g.stroke();
  });

  // Hanging vine
  T.vine = leafSet(128, 1024, 2, [44, 76, 28], (g, hg) => {
    g.strokeStyle = '#3d3a1e'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(64, 0);
    for (let y = 0; y <= 1010; y += 30) g.lineTo(64 + Math.sin(y * 0.018) * 14, y);
    g.stroke();
    for (let y = 20; y < 1000; y += 17) {
      const s = r() < 0.5 ? -1 : 1;
      place(g, hg, 64 + Math.sin(y * 0.018) * 14, y, -s * (0.5 + r() * 0.8), () =>
        leafShape(g, 28 + r() * 30, 18 + r() * 14, 88 + r() * 25, 45, 20 + r() * 14, r, hg));
    }
  });

  // Bark
  {
    const [c, g] = canvas(256, 512);
    g.fillStyle = '#4a3b2c'; g.fillRect(0, 0, 256, 512);
    for (let i = 0; i < 1400; i++) {
      const x = r() * 256, y = r() * 512, l = 10 + r() * 70, v = r();
      g.strokeStyle = v < 0.5 ? `rgba(18,12,8,${0.3 + r() * 0.5})` : `rgba(150,128,100,${0.15 + r() * 0.3})`;
      g.lineWidth = 1 + r() * 4;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (r() - 0.5) * 12, y + l / 2, x + (r() - 0.5) * 6, y + l); g.stroke();
    }
    for (let i = 0; i < 800; i++) {
      g.fillStyle = `hsla(${75 + r() * 45},${40 + r() * 20}%,${16 + r() * 22}%,${r() * 0.6})`;
      g.beginPath(); g.arc(r() * 256, r() * 512, 1 + r() * r() * 13, 0, 7); g.fill();
    }
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping;
    T.bark = { map, normal: normalFrom(c, 5, true) };
  }

  // Forest floor: wet mud, leaf litter, moss
  {
    const [c, g] = canvas(512, 512);
    g.fillStyle = '#231a10'; g.fillRect(0, 0, 512, 512);
    const wrap = (x, y, fn) => { for (const dx of [-512, 0, 512]) for (const dy of [-512, 0, 512]) { g.save(); g.translate(x + dx, y + dy); fn(); g.restore(); } };
    for (let i = 0; i < 520; i++) {
      const x = r() * 512, y = r() * 512, a = r() * 7, moss = r() < 0.55;
      const col = moss ? `hsl(${75 + r() * 40},${45}%,${9 + r() * 15}%)` : `hsl(${20 + r() * 25},${35 + r() * 25}%,${11 + r() * 16}%)`;
      const len = 14 + r() * 30;
      wrap(x, y, () => { g.rotate(a); g.fillStyle = col; g.beginPath(); g.ellipse(0, 0, len / 2, len / 4.5, 0, 0, 7); g.fill();
        g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-len / 2, 0); g.lineTo(len / 2, 0); g.stroke(); });
    }
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8;
    T.ground = { map, normal: normalFrom(c, 6, true) };
  }

  // Weathered canoe wood, grain runs along u
  {
    const [c, g] = canvas(2048, 1024);
    g.scale(2, 2);
    g.fillStyle = '#6e5238'; g.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 2600; i++) {
      const y = r() * 512, x = r() * 1024, l = 40 + r() * 300, v = r();
      g.strokeStyle = v < 0.55 ? `rgba(34,20,10,${0.1 + r() * 0.4})` : v < 0.85 ? `rgba(168,132,94,${0.1 + r() * 0.3})` : `rgba(140,136,122,${r() * 0.35})`;
      g.lineWidth = 0.6 + r() * 3;
      g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + l * 0.3, y + (r() - 0.5) * 7, x + l * 0.6, y + (r() - 0.5) * 7, x + l, y + (r() - 0.5) * 4); g.stroke();
    }
    for (let i = 0; i < 9; i++) { // knots
      const x = r() * 1024, y = r() * 512;
      for (let k = 7; k > 0; k--) { g.strokeStyle = `rgba(30,16,8,${0.55 - k * 0.05})`; g.lineWidth = 1.5; g.beginPath(); g.ellipse(x, y, k * 4, k * 1.6, 0, 0, 7); g.stroke(); }
    }
    for (let y = 0; y < 512; y += 85) { // plank seams and nails
      g.fillStyle = 'rgba(12,7,3,.85)'; g.fillRect(0, y, 1024, 4);
      g.fillStyle = 'rgba(190,160,120,.3)'; g.fillRect(0, y + 4, 1024, 2);
      for (let x = 60 + r() * 60; x < 1024; x += 190) { g.fillStyle = '#241c18'; g.beginPath(); g.arc(x, y + 17, 4.5, 0, 7); g.fill(); g.fillStyle = 'rgba(150,70,25,.35)'; g.beginPath(); g.ellipse(x + 8, y + 19, 14, 4, 0, 0, 7); g.fill(); }
    }
    for (let i = 0; i < 70; i++) { // cracks
      let x = r() * 1024, y = r() * 512; g.strokeStyle = 'rgba(15,8,4,.7)'; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += 8 + r() * 14; y += (r() - 0.5) * 4; g.lineTo(x, y); } g.stroke();
    }
    for (let i = 0; i < 260; i++) { // moss and damp stains
      const x = r() * 1024, y = r() * 512, dark = r() < 0.55;
      g.fillStyle = dark ? `rgba(20,14,8,${r() * 0.16})` : `hsla(${72 + r() * 30},55%,${18 + r() * 18}%,${r() * 0.3})`;
      g.beginPath(); g.ellipse(x, y, 4 + r() * r() * 46, 2 + r() * 9, 0, 0, 7); g.fill();
    }
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 16;
    T.wood = { map, normal: normalFrom(c, 4, true) };
  }

  // Tileable water ripple normals from periodic waves
  {
    const N = 256, ht = new Float32Array(N * N);
    const waves = [];
    for (let i = 0; i < 46; i++) {
      let kx = Math.round((r() - 0.5) * 22), ky = Math.round((r() - 0.5) * 22);
      if (!kx && !ky) kx = 3;
      waves.push([kx, ky, r() * 7, 1 / Math.pow(Math.hypot(kx, ky), 1.5)]);
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let v = 0;
      for (const [kx, ky, p, a] of waves) v += a * Math.sin(2 * Math.PI * (kx * x + ky * y) / N + p);
      ht[y * N + x] = v;
    }
    const out = new Uint8Array(N * N * 4);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = (ht[y * N + (x + 1) % N] - ht[y * N + (x + N - 1) % N]) * 5;
      const dy = (ht[((y + 1) % N) * N + x] - ht[((y + N - 1) % N) * N + x]) * 5;
      const o = (y * N + x) * 4;
      out[o] = Math.max(0, Math.min(255, 128 - dx * 127));
      out[o + 1] = Math.max(0, Math.min(255, 128 - dy * 127));
      out[o + 2] = 255; out[o + 3] = 255;
    }
    T.water = dataTex(out, N, N, false, true);
  }

  // Soft dot and soft shaft
  {
    const [c, g] = canvas(64, 64);
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    T.dot = new THREE.CanvasTexture(c);
    const [s, sg] = canvas(128, 256);
    const id = sg.createImageData(128, 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 128; x++) {
      const u = (x - 64) / 64, v = y / 255;
      const a = Math.exp(-u * u * 6) * Math.sin(Math.PI * v) * (0.75 + 0.25 * Math.sin(x * 0.23) * Math.sin(x * 0.11 + 1));
      const o = (y * 128 + x) * 4;
      id.data[o] = id.data[o + 1] = id.data[o + 2] = 255; id.data[o + 3] = a * 255;
    }
    sg.putImageData(id, 0, 0);
    T.shaft = new THREE.CanvasTexture(s);
  }
  return T;
}
