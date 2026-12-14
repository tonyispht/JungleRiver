import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { makeTextures, rng } from './textures.js';
import { makeSpecies } from './plants.js';
import { makeCanoe } from './canoe.js';
import { makeAudio } from './audio.js';
import { JunglePass } from './post.js';

const TEST = !!window.__test;
const $ = (id) => document.getElementById(id);

/* ---------- river shape (shared by JS and water shader) ---------- */
const cx = (s) => 6.5 * Math.sin(s * 0.021) + 3.5 * Math.sin(s * 0.047 + 1.7) - 3.47;
const dcx = (s) => 6.5 * 0.021 * Math.cos(s * 0.021) + 3.5 * 0.047 * Math.cos(s * 0.047 + 1.7);
const hw = (s) => 5.6 + 1.0 * Math.sin(s * 0.031 + 0.5) + 0.5 * Math.sin(s * 0.083);
const RIVER_GLSL = `
float rcx(float s){ return 6.5*sin(s*0.021)+3.5*sin(s*0.047+1.7)-3.47; }
float rhw(float s){ return 5.6+1.0*sin(s*0.031+0.5)+0.5*sin(s*0.083); }`;

/* ---------- renderer ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: TEST });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.98;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;

const scene = new THREE.Scene();
const FOG = new THREE.Color(0x557563);
scene.fog = new THREE.FogExp2(FOG, 0.0125);
scene.background = FOG;

const camera = new THREE.PerspectiveCamera(60, 1, 0.08, 400);
const T = makeTextures();

/* ---------- sky dome and HDR environment light ---------- */
function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { fogC: { value: FOG } },
    vertexShader: `varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 fogC; varying vec3 d;
      float h(vec3 p){ return fract(sin(dot(p,vec3(12.9,78.2,37.7)))*43758.5); }
      float n(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
      void main(){ vec3 v=normalize(d);
        float up=clamp(v.y,0.,1.);
        vec3 sky=mix(vec3(.55,.78,.64), vec3(1.3,1.55,1.68), smoothstep(.1,.8,up));
        float leaf=n(v*14.)*.6+n(v*37.)*.4;
        float cover=smoothstep(.52,.6,leaf+abs(v.x)*.22-up*.12);
        vec3 c=mix(sky, vec3(.09,.17,.075)+leaf*.08, cover*.8*smoothstep(.04,.3,up));
        c=mix(fogC, c, smoothstep(0.0,.28,up));
        gl_FragColor=vec4(c,1.0); }`
  });
}
const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 20), skyMaterial());
scene.add(sky);
{
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `varying vec3 d; void main(){ vec3 v=normalize(d);
      vec3 c=mix(vec3(.035,.06,.03), vec3(.18,.32,.16), smoothstep(-.4,.25,v.y));
      c=mix(c, vec3(1.7,2.0,2.1), smoothstep(.3,.95,v.y));
      c+=vec3(.7,.85,.7)*pow(max(dot(v,normalize(vec3(0.,.12,-1.))),0.),12.);
      c+=vec3(14.,11.,7.)*pow(max(dot(v,normalize(vec3(-.3,.75,-.55))),0.),300.);
      gl_FragColor=vec4(c,1.); }`
  })));
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, 0.02).texture;
  scene.environmentIntensity = 0.62;
}

const hemi = new THREE.HemisphereLight(0xcfe6dd, 0x131c0c, 0.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffedc4, 4.0);
const SUNDIR = new THREE.Vector3(-0.42, 0.68, -0.6).normalize();
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 30, bottom: -30, near: 1, far: 90 });
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05;
scene.add(sun, sun.target);
const fill_ = new THREE.PointLight(0xffdcb0, 1.6, 4, 1.6);

/* ---------- materials ---------- */
const uni = { time: { value: 0 }, sunV: { value: new THREE.Vector3() } };
function leafMaterial(tex, { wind = 0.05, rough = 0.5, tint = 0xffffff, hang = false } = {}) {
  const m = new THREE.MeshStandardMaterial({
    map: tex.map, normalMap: tex.normal, normalScale: new THREE.Vector2(0.8, 0.8), vertexColors: true,
    side: THREE.DoubleSide, alphaTest: 0.42, roughness: rough, metalness: 0, color: tint, envMapIntensity: rough > 0.7 ? 0.45 : 0.8
  });
  m.alphaToCoverage = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uni.time;
    sh.uniforms.uSunV = uni.sunV;
    sh.fragmentShader = 'uniform vec3 uSunV;\n' + sh.fragmentShader;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 ip = vec3(0.0);
      #ifdef USE_INSTANCING
        ip = instanceMatrix[3].xyz;
      #endif
      float sway = ${hang ? 'uv.y' : 'clamp(length(position.xz)*0.35+position.y*0.04,0.0,1.4)'};
      float ph = uTime*1.3 + ip.x*0.7 + ip.z*0.45 + position.x*0.9 + position.z*0.8;
      transformed.x += sin(ph)*${wind.toFixed(3)}*sway;
      transformed.y += sin(ph*1.7)*${(wind * 0.5).toFixed(3)}*sway;
      transformed.z += cos(ph*0.8)*${(wind * 0.6).toFixed(3)}*sway;`);
    sh.fragmentShader = sh.fragmentShader
      // keep alpha coverage in distant mip levels
      .replace('#include <alphatest_fragment>', `
        { vec2 tc = vMapUv*vec2(textureSize(map,0)); vec2 dx=dFdx(tc), dy=dFdy(tc);
          float lvl = max(0.0, 0.5*log2(max(dot(dx,dx),dot(dy,dy)))); diffuseColor.a *= 1.0 + lvl*0.3; }
        #include <alphatest_fragment>`)
      // same soft normal on both faces
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        normal *= faceDirection;`)
      // light passing through leaves
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * vec3(0.06,0.09,0.025);
        float back = pow(max(dot(-normalize(vViewPosition), uSunV), 0.0), 3.0);
        totalEmissiveRadiance += diffuseColor.rgb * diffuseColor.g * vec3(1.9,2.4,0.5) * (0.12 + back*1.1);`);
  };
  m.customProgramCacheKey = () => 'leaf' + wind + hang;
  return m;
}
const mats = {
  frond: leafMaterial(T.frond, { wind: 0.09, rough: 0.38 }),
  cluster: leafMaterial(T.cluster, { wind: 0.045, rough: 0.78 }),
  broad: leafMaterial(T.broad, { wind: 0.05, rough: 0.3 }),
  blade: leafMaterial(T.blade, { wind: 0.03, rough: 0.4 }),
  fern: leafMaterial(T.fern, { wind: 0.05, rough: 0.5 }),
  vine: leafMaterial(T.vine, { wind: 0.14, rough: 0.85, hang: true }),
  cluster2: leafMaterial(T.cluster2, { wind: 0.05, rough: 0.7 }),
  bloom: new THREE.MeshStandardMaterial({ color: 0xd5280c, emissive: 0x3a0700, roughness: 0.3, side: THREE.DoubleSide }),
  white: new THREE.MeshStandardMaterial({ color: 0xf4eee2, emissive: 0x23211a, roughness: 0.45, side: THREE.DoubleSide }),
  pad: new THREE.MeshStandardMaterial({ map: T.broad.map, normalMap: T.broad.normal, color: 0x86a860, roughness: 0.22, vertexColors: true, side: THREE.DoubleSide }),
  rock: new THREE.MeshStandardMaterial({ map: T.rock.map, normalMap: T.rock.normal, normalScale: new THREE.Vector2(1.5, 1.5), roughness: 0.5, vertexColors: true }),
  bark: new THREE.MeshStandardMaterial({ map: T.bark.map, normalMap: T.bark.normal, normalScale: new THREE.Vector2(1.4, 1.4), roughness: 0.72, vertexColors: true })
};
const species = makeSpecies();

/* ---------- endless chunks ---------- */
const CH = 32, NCH = 8;
const groundMat = new THREE.MeshStandardMaterial({ map: T.ground.map, normalMap: T.ground.normal, normalScale: new THREE.Vector2(1.8, 1.8), roughness: 0.62, vertexColors: true });

// how many of each species one chunk can hold
const CAP = { palmTall: 8, palmMid: 14, palmLow: 22, bushA: 80, bushB: 80, fern: 56, broad: 30, grass: 80, brom: 12, treeA: 8, treeB: 9, pole: 16, mass: 68, vines: 20, roots: 4, arch: 1, rock: 26, lianas: 8, helic: 12, lily: 6 };

function makeChunk() {
  const group = new THREE.Group();
  const inst = {};
  for (const [name, parts] of Object.entries(species)) {
    inst[name] = parts.map((p) => {
      const m = new THREE.InstancedMesh(p.geo, mats[p.mat], CAP[name]);
      m.castShadow = name !== 'grass' && name !== 'lily';
      m.receiveShadow = true;
      m.setColorAt(0, new THREE.Color(1, 1, 1));
      group.add(m);
      return m;
    });
  }
  const COLS = 14, ROWS = 24;
  const banks = [-1, 1].map(() => {
    const g = new THREE.PlaneGeometry(1, 1, COLS, ROWS);
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array((COLS + 1) * (ROWS + 1) * 3), 3));
    const m = new THREE.Mesh(g, groundMat);
    m.receiveShadow = true;
    group.add(m);
    return m;
  });
  group.visible = false;
  scene.add(group);
  return { group, inst, banks, index: null };
}

const bankHeight = (d, s) => d < 0 ? d * 0.45 : Math.min(d * 0.42, 0.5) + Math.max(0, d - 1.2) * 0.11 + Math.sin(s * 0.55 + d * 1.3) * 0.12 * Math.min(1, d) + Math.sin(s * 0.19 - d * 0.6) * 0.22 * Math.min(1, d * 0.4);

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), SC = new THREE.Vector3(), COL = new THREE.Color();

function fill(chunk, index) {
  chunk.index = index;
  chunk.group.visible = true;
  const s0 = index * CH;
  const r = rng(9000 + index * 7919);
  const count = {};
  for (const k in CAP) count[k] = 0;
  const put = (name, s, x, y, yaw, scale, rx = 0, rz = 0, sy = scale) => {
    const i = count[name];
    if (i >= CAP[name]) return;
    count[name]++;
    M.compose(P.set(x, y, -s), Q.setFromEuler(E.set(rx, yaw, rz, 'YXZ')), SC.set(scale, sy, scale));
    const hue = r();
    COL.setRGB(0.78 + hue * 0.42, 0.82 + r() * 0.3, 0.75 + r() * 0.25);
    if (hue > 0.965 && name !== 'treeA') COL.setRGB(1.9, 1.25, 0.45); // an occasional yellowing leaf
    for (const mesh of chunk.inst[name]) {
      mesh.setMatrixAt(i, M);
      mesh.setColorAt(i, mesh.material === mats.bark ? mesh.userData.white || (mesh.userData.white = new THREE.Color(1, 1, 1)) : COL);
    }
  };
  // d = distance inland from the water's edge
  const at = (name, side, d, s, scale, opt = {}) => {
    const x = cx(s) + side * (hw(s) + d);
    const y = opt.y !== undefined ? opt.y : bankHeight(d, s) - 0.08;
    put(name, s, x, y, opt.yaw !== undefined ? opt.yaw : r() * 7, scale, opt.rx || 0, opt.rz || 0);
  };
  const scatter = (n, fn) => { for (let i = 0; i < n; i++) fn(s0 + (i + r()) * CH / n, i); };

  for (const side of [-1, 1]) {
    const toward = side < 0 ? 0 : Math.PI; // turns local +x toward the river
    // waterline
    scatter(36, (s) => at('grass', side, -0.1 + r() * 0.7, s, 0.7 + r() * 0.8));
    scatter(20, (s) => at('fern', side, 0.1 + r() * 1.6, s, 0.7 + r() * 0.7, { rz: side * 0.15 }));
    scatter(22, (s) => at('bushB', side, 0.15 + r() * 1.3, s, 0.6 + r() * 0.8));
    scatter(9, (s) => at('broad', side, 0.4 + r() * 2.5, s, 0.8 + r() * 0.8, { rz: side * 0.12 }));
    // understory
    scatter(26, (s) => at('bushA', side, 1.3 + r() * 3.5, s, 0.7 + r() * 0.9));
    scatter(8, (s) => at('bushA', side, 4 + r() * 6, s, 1.3 + r()));
    scatter(8, (s) => at('palmLow', side, 0.5 + r() * 3.5, s, 0.7 + r() * 0.7, { rz: side * (0.1 + r() * 0.25) }));
    scatter(5, (s) => at('palmMid', side, 1.0 + r() * 3.5, s, 0.75 + r() * 0.55, { yaw: toward + (r() - 0.5), rz: 0 }));
    scatter(2, (s) => at('palmTall', side, 2.0 + r() * 5, s, 0.8 + r() * 0.5, { yaw: toward + (r() - 0.5) }));
    scatter(6, (s) => at('pole', side, 0.8 + r() * 6, s, 0.7 + r() * 0.7, { rz: side * (r() * 0.16 - 0.03) }));
    // trees
    scatter(3, (s) => at('treeA', side, 3 + r() * 8, s, 0.8 + r() * 0.45, { yaw: toward + (r() - 0.5) * 1.4 }));
    scatter(3, (s) => {
      const d = 1.8 + r() * 6, sc = 0.75 + r() * 0.45, yaw = r() * 7;
      at('treeB', side, d, s, sc, { yaw });
      if (r() < 0.6) { const h = (2.5 + r() * 4) * sc; at('brom', side, d - 0.25, s, 0.8 + r() * 0.8, { y: bankHeight(d, s) + h }); }
    });
    // stones, flowers, lily pads and lianas
    scatter(9, (s) => { const big = r() < 0.2, d = -0.55 + r() * 1.1; at('rock', side, d, s, big ? 0.45 + r() * 0.5 : 0.12 + r() * 0.25, { y: bankHeight(d, s) + 0.02, rx: r() * 0.3, rz: r() * 0.3 }); });
    scatter(4, (s) => at('rock', side, 1 + r() * 3, s, 0.2 + r() * 0.45));
    scatter(4, (s) => { if (r() < 0.7) at('helic', side, 0.25 + r() * 1.3, s, 0.8 + r() * 0.6, { rz: side * 0.12 }); });
    scatter(2, (s) => { if (r() < 0.55) at('lily', side, -1.0 - r() * 0.3, s, 0.8 + r() * 0.5, { y: 0.004, yaw: (r() - 0.5) * 0.3 }); });
    scatter(3, (s) => at('lianas', side, -0.3 + r() * 2.5, s, 0.8 + r() * 0.5, { y: 9 + r() * 3 }));
    // overhanging foliage and curtains of vines
    scatter(5, (s) => at('mass', side, 1.5 + r() * 3, s, 0.55 + r() * 0.45, { y: 6 + r() * 5 }));
    scatter(5, (s) => at('vines', side, 0.6 + r() * 3, s, 0.7 + r() * 0.8, { y: 4.5 + r() * 4, yaw: r() - 0.5 }));
    scatter(5, (s) => at('mass', side, -0.3 + r() * 3, s, 0.8 + r() * 0.5, { y: 9.5 + r() * 4 }));
    scatter(2, (s) => at('vines', side, r() * 2, s, 0.8 + r() * 0.5, { y: 10 + r() * 2, yaw: r() - 0.5 }));
    // deep wall
    scatter(9, (s) => at('mass', side, 8 + r() * 5, s, 0.9 + r() * 0.6, { y: -0.6 }));
    scatter(6, (s) => at('mass', side, 12 + r() * 7, s, 1.3 + r() * 0.8, { y: 3 + r() * 4 }));
    scatter(2, (s) => { if (r() < 0.7) at('roots', side, -0.1, s, 0.7 + r() * 0.6, { y: 0.02, yaw: toward + (r() - 0.5) * 0.9 }); });
  }
  scatter(4, (s) => put('mass', s, cx(s) + (r() - 0.5) * hw(s) * 1.6, 12.5 + r() * 5, r() * 7, 0.75 + r() * 0.6));
  if (r() < 0.85) {
    const s = s0 + r() * CH;
    put('arch', s, cx(s), -0.3 + r() * 1.5, r() < 0.5 ? (r() - 0.5) * 0.5 : Math.PI + (r() - 0.5) * 0.5, 0.95 + r() * 0.2);
  }

  for (const name in species) for (const mesh of chunk.inst[name]) {
    mesh.count = count[name];
    mesh.visible = count[name] > 0;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    if (mesh.count) mesh.computeBoundingSphere();
  }

  chunk.banks.forEach((mesh, b) => {
    const side = b ? 1 : -1;
    const pos = mesh.geometry.attributes.position, uv = mesh.geometry.attributes.uv, col = mesh.geometry.attributes.color;
    const COLS = 14, ROWS = 24;
    for (let j = 0; j <= ROWS; j++) for (let i = 0; i <= COLS; i++) {
      const k = j * (COLS + 1) + i;
      const s = s0 + (j / ROWS) * CH;
      const u = side > 0 ? i / COLS : 1 - i / COLS; // keeps faces pointing up
      const d = -1.6 + u * u * 26;
      const y = bankHeight(d, s);
      pos.setXYZ(k, cx(s) + side * (hw(s) + d), y, -s);
      uv.setXY(k, d * 0.3, s * 0.3);
      const wet = THREE.MathUtils.clamp(0.35 + y * 1.6, 0.3, 1);
      col.setXYZ(k, wet, wet, wet * 0.95);
    }
    // PlaneGeometry winding assumes rows run toward -y; flip if needed
    pos.needsUpdate = uv.needsUpdate = col.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
    if (mesh.geometry.attributes.normal.getY(20) < 0) {
      const ix = mesh.geometry.index.array;
      for (let t = 0; t < ix.length; t += 3) { const tmp = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = tmp; }
      mesh.geometry.index.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
    }
    mesh.geometry.computeBoundingSphere();
  });
}

const chunks = Array.from({ length: NCH }, makeChunk);
function updateChunks(s, all = false) {
  const first = Math.floor(s / CH) - 1;
  const have = new Set(chunks.map((c) => c.index));
  let budget = 2;
  for (let i = first; i < first + NCH; i++) {
    if (have.has(i)) continue;
    const free = chunks.find((c) => c.index === null || c.index < first || c.index >= first + NCH);
    if (!free) break;
    fill(free, i);
    if (--budget <= 0 && !all) break;
  }
}

/* ---------- water with planar reflection ---------- */
const waterShader = {
  uniforms: {
    color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
    uTime: uni.time, tNormal: { value: null }, tBed: { value: null }, fogC: { value: FOG }, fogD: { value: 0.0125 },
    sunDir: { value: SUNDIR }, boat: { value: new THREE.Vector4() },
    rings: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -99, 0)) }
  },
  vertexShader: `
    uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 wp;
    void main(){ vec4 w=modelMatrix*vec4(position,1.0); wp=w.xyz; vUv=textureMatrix*vec4(position,1.0);
      gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `
    uniform sampler2D tDiffuse, tNormal, tBed; uniform float uTime, fogD; uniform vec3 fogC, sunDir; uniform vec4 boat; uniform vec4 rings[6];
    varying vec4 vUv; varying vec3 wp;
    ${RIVER_GLSL}
    void main(){
      vec2 p=wp.xz;
      vec3 V=cameraPosition-wp; float dist=length(V); V/=dist;
      // current runs toward -z
      vec2 n1=texture2D(tNormal, p*0.11+vec2(0.004,uTime*0.052)).xy*2.-1.;
      vec2 n2=texture2D(tNormal, p*0.29+vec2(-uTime*0.019,uTime*0.11)).xy*2.-1.;
      vec2 n3=texture2D(tNormal, p*0.83+vec2(uTime*0.05,uTime*0.21)).xy*2.-1.;
      float calm=0.55+0.45*sin(p.x*0.31+p.y*0.07+uTime*0.11);
      vec2 slope=n1*0.045+n2*0.034*calm+n3*0.014;
      // bow wave from the canoe
      vec2 rel=p-boat.xy; vec2 fwd=boat.zw; vec2 rt=vec2(-fwd.y,fwd.x);
      float ax=dot(rel,fwd), ay=dot(rel,rt);
      float back=2.75-ax;
      if(back>0.0 && back<9.0){
        float arm=abs(ay)-(0.08+back*0.34);
        float w=exp(-arm*arm*14.0)*exp(-back*0.28);
        slope+=rt*sign(ay)*sin(arm*16.0-uTime*3.0)*w*0.16;
      }
      for(int i=0;i<6;i++){
        float age=uTime-rings[i].z;
        if(age>0.0 && age<5.0){
          vec2 d=p-rings[i].xy; float l=length(d)+1e-4; float f=l-age*0.55;
          slope+=d/l*sin(f*24.0)*exp(-f*f*18.0)*exp(-age*0.8)*0.11*rings[i].w;
        }
      }
      vec3 N=normalize(vec3(-slope.x,1.0,-slope.y));
      vec4 uv=vUv;
      uv.xy+=vec2(slope.x*0.55, slope.y*1.15)*uv.w*clamp(3.5/(dist*0.25+1.0),0.25,1.0);
      vec3 refl=texture2DProj(tDiffuse,uv).rgb;
      float ndv=clamp(dot(N,V),0.0,1.0);
      float F=0.07+0.93*pow(1.0-ndv,3.2);
      // tea-dark depths, muddy shallows along the banks
      float s=-p.y;
      float edge=rhw(s)-abs(p.x-rcx(s));
      vec3 deep=vec3(0.006,0.022,0.015);
      vec3 shallow=vec3(0.075,0.062,0.022);
      float mot=texture2D(tNormal,p*0.33+n1*0.03).x;
      // look through the surface to the pebbled bed
      float h=clamp(edge*0.3,0.03,1.4);
      vec3 Tr=refract(-V,N,0.75);
      vec2 hit=p+Tr.xz/max(-Tr.y,0.25)*h;
      vec3 bed=texture2D(tBed,hit*0.42).rgb*(0.55+mot*0.9);
      vec2 c1=texture2D(tNormal,hit*0.37+vec2(uTime*0.031,uTime*0.047)).xy, c2=texture2D(tNormal,hit*0.51-vec2(uTime*0.043,-uTime*0.029)).xy;
      float caus=pow(max(0.0,1.0-length(c1-c2)*2.6),4.0);
      bed*=0.75+caus*2.2*smoothstep(1.0,0.1,h);
      vec3 absorb=exp(-h*vec3(2.9,1.7,2.4)/max(-Tr.y,0.35)*0.8);
      vec3 body=mix(deep, bed*vec3(0.75,0.8,0.5), absorb*smoothstep(-0.4,0.3,edge));
      vec3 col=mix(body, refl*vec3(0.86,0.97,0.9), clamp(F*1.15,0.0,1.0)*mix(0.45,1.0,smoothstep(0.0,1.8,edge)));
      // glints
      vec3 H=normalize(V+sunDir);
      col+=vec3(1.0,0.93,0.75)*pow(max(dot(N,H),0.0),420.0)*5.0;
      vec3 Rv=reflect(-V,N);
      col+=vec3(0.55,0.68,0.66)*smoothstep(0.975,1.0,dot(Rv,normalize(vec3(0.0,0.3,-1.0))))*0.18*calm;
      // thin foam and floating scum at the margins
      col+=vec3(0.09,0.1,0.07)*smoothstep(0.45,0.0,edge)*smoothstep(0.45,0.7,mot);
      float fog=1.0-exp(-fogD*fogD*dist*dist);
      gl_FragColor=vec4(mix(col,fogC,fog),1.0);
    }`
};
const water = new Reflector(new THREE.PlaneGeometry(90, 320), {
  textureWidth: 1024, textureHeight: 576, shader: waterShader, clipBias: 0.02, multisample: 0
});
water.material.uniforms.tNormal.value = T.water;
water.material.uniforms.tBed.value = T.pebbles;
water.rotation.x = -Math.PI / 2;
scene.add(water);
const wu = water.material.uniforms;

/* ---------- canoe ---------- */
const canoe = makeCanoe(T);
scene.add(canoe.group);
canoe.group.add(camera);
fill_.position.set(0.5, 1.5, -0.6); canoe.group.add(fill_);

/* ---------- light shafts, motes, falling and floating leaves, butterflies ---------- */
const fx = new THREE.Group(); scene.add(fx);
const shaftMat = new THREE.MeshBasicMaterial({ map: T.shaft, color: 0xd9f0c8, transparent: true, opacity: 0.075, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true });
const shafts = [];
{
  const r = rng(5);
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2 + r() * 2.8, 18), shaftMat.clone());
    m.userData = { off: i * 9 + r() * 6, x: (r() - 0.5) * 11, ph: r() * 9 };
    m.rotation.z = -0.38 + (r() - 0.5) * 0.12;
    shafts.push(m); fx.add(m);
  }
}
const MOTES = 420;
const moteGeo = new THREE.BufferGeometry();
const mote = new Float32Array(MOTES * 3);
{
  const r = rng(11);
  for (let i = 0; i < MOTES; i++) mote.set([(r() - 0.5) * 16, 0.15 + r() * r() * 6, r() * 40], i * 3);
}
moteGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOTES * 3), 3));
const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({ map: T.dot, size: 0.045, color: new THREE.Color(1.7, 1.9, 1.2), transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
motes.frustumCulled = false;
fx.add(motes);

const leafGeo = new THREE.PlaneGeometry(0.11, 0.22);
leafGeo.rotateX(-Math.PI / 2);
const floatMat = new THREE.MeshStandardMaterial({ map: T.broad.map, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.35 });
const floaters = new THREE.InstancedMesh(leafGeo, floatMat, 90);
floaters.frustumCulled = false;
const fl = [];
{
  const r = rng(21);
  for (let i = 0; i < 90; i++) {
    const falling = i < 14;
    fl.push({ s: r() * 70, lat: (r() - 0.5) * 2, yaw: r() * 7, spin: (r() - 0.5) * 0.25, y: falling ? r() * 7 : 0.008, falling, sc: 0.5 + r() * 0.9 });
    floaters.setColorAt(i, COL.setRGB(...(r() < 0.45 ? [2.6, 1.3, 0.3] : [1.1, 1.1, 0.7])));
  }
}
scene.add(floaters);

const flies = [];
{
  const wing = new THREE.Shape();
  wing.moveTo(0, 0); wing.bezierCurveTo(0.02, 0.09, 0.11, 0.1, 0.1, 0.03);
  wing.bezierCurveTo(0.09, -0.01, 0.07, -0.01, 0.075, -0.035); wing.bezierCurveTo(0.06, -0.075, 0.01, -0.05, 0, 0);
  const g = new THREE.ShapeGeometry(wing); g.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ color: 0x1596ff, emissive: 0x0a4a9a, emissiveIntensity: 0.9, roughness: 0.25, metalness: 0.4, side: THREE.DoubleSide });
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Group();
    const L = new THREE.Mesh(g, mat), R = new THREE.Mesh(g, mat); R.scale.x = -1;
    b.add(L, R); fx.add(b);
    flies.push({ b, L, R, off: 7 + i * 11, ph: i * 2.3 });
  }
}

/* ---------- post processing ---------- */
const target = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false });
const composer = new EffectComposer(renderer, target);
const jungle = new JunglePass(scene, camera, sun);
composer.addPass(jungle);
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.34, 0.65, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, t: { value: 0 }, px: { value: new THREE.Vector2() } },
  vertexShader: `varying vec2 u; void main(){u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float t; uniform vec2 px; varying vec2 u;
    void main(){ vec3 c=texture2D(tDiffuse,u).rgb;
      vec3 nb=(texture2D(tDiffuse,u+vec2(px.x,0.)).rgb+texture2D(tDiffuse,u-vec2(px.x,0.)).rgb+texture2D(tDiffuse,u+vec2(0.,px.y)).rgb+texture2D(tDiffuse,u-vec2(0.,px.y)).rgb)*.25;
      c=clamp(c+clamp(c-nb,-.08,.08)*.55,0.,1.);
      float l=dot(c,vec3(.299,.587,.114));
      c=mix(vec3(l),c,1.14);
      c=mix(c, c*c*(3.-2.*c), .38);
      c*=mix(vec3(.94,1.01,1.03), vec3(1.03,1.01,.95), smoothstep(.1,.8,l));
      vec2 d=u-.5; c*=1.-dot(d,d)*.62;
      c+=(fract(sin(dot(u*(t+1.),vec2(12.99,78.23)))*43758.5)-.5)*.014;
      gl_FragColor=vec4(c,1.); }`
});
composer.addPass(grade);

/* ---------- quality ---------- */
const LEVELS = [
  { name: 'Low', dpr: 0.75, refl: 0.4, shadow: 0, bloom: false, samples: 0, steps: 0, ao: 0 },
  { name: 'Medium', dpr: 1.0, refl: 0.55, shadow: 1024, bloom: true, samples: 2, steps: 16, ao: 6 },
  { name: 'High', dpr: 1.5, refl: 0.75, shadow: 2048, bloom: true, samples: 4, steps: 28, ao: 12 },
  { name: 'Ultra', dpr: 2, refl: 1, shadow: 4096, bloom: true, samples: 4, steps: 44, ao: 18 }
];
const touch = matchMedia('(pointer: coarse)').matches;
let level = touch ? 1 : 2, auto = true;
function resize() {
  const q = LEVELS[level];
  const w = innerWidth, h = innerHeight;
  // cap the pixel count so very large fullscreen displays stay playable
  const dpr = Math.min(devicePixelRatio || 1, q.dpr, Math.sqrt((level === 3 ? 8.3e6 : 3.7e6) / (w * h)));
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  jungle.samples = q.samples; jungle.steps = q.steps; jungle.aoSamples = q.ao;
  composer.setPixelRatio(dpr);
  composer.setSize(w, h);
  grade.uniforms.px.value.set(1 / (w * dpr), 1 / (h * dpr));
  bloom.enabled = q.bloom;
  bloom.strength = w < h ? 0.18 : 0.3;
  sun.castShadow = q.shadow > 0;
  if (q.shadow && sun.shadow.mapSize.x !== q.shadow) {
    sun.shadow.mapSize.set(q.shadow, q.shadow);
    if (sun.shadow.map) { sun.shadow.map.depthTexture.dispose(); sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  renderer.shadowMap.needsUpdate = true;
  for (const m of shafts) m.visible = q.steps === 0; // flat shafts stand in when tracing is off
  water.getRenderTarget().setSize(Math.round(w * dpr * q.refl), Math.round(h * dpr * q.refl));
  camera.aspect = w / h;
  // portrait screens get a taller view so the banks stay in frame
  camera.fov = w / h < 1 ? Math.min(70, 56 + (1 - w / h) * 24) : 54;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
$('quality').onclick = () => {
  if (auto) { auto = false; level = 3; }
  else if (level > 0) level--;
  else { auto = true; level = touch ? 1 : 2; }
  $('quality').textContent = auto ? 'Quality: auto' : 'Quality: ' + LEVELS[level].name.toLowerCase();
  resize();
};

/* ---------- fullscreen: entered on the first tap or key press, toggled by button or F ---------- */
const root = document.documentElement;
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
const fsRequest = root.requestFullscreen || root.webkitRequestFullscreen;
let fsAutoDone = false;
function fsFail() {
  const h = $('hint');
  h.textContent = 'This browser or preview does not allow fullscreen here.';
  h.classList.remove('gone');
  setTimeout(() => h.classList.add('gone'), 3500);
}
function setFullscreen(on, explicit) {
  fsAutoDone = true;
  const fail = () => { if (explicit) fsFail(); };
  try {
    const p = on ? fsRequest.call(root, { navigationUI: 'hide' }) : (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    if (p && p.catch) p.catch(fail);
  } catch (e) { fail(); }
}
$('full').onclick = () => setFullscreen(!fsElement(), true);
const autoFull = () => { if (!fsAutoDone && !fsElement()) setFullscreen(true, false); };
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(ev, () => {
  $('full').textContent = fsElement() ? 'Exit fullscreen' : 'Fullscreen';
  resize();
});
let idle;
const wake = () => { $('bar').classList.remove('gone'); clearTimeout(idle); idle = setTimeout(() => $('bar').classList.add('gone'), 4500); };
for (const ev of ['pointermove', 'pointerdown', 'keydown']) addEventListener(ev, wake);
wake();

// the reflection skips particles and loose leaves
const mirrorRender = water.onBeforeRender;
water.onBeforeRender = function (...a) {
  const vis = [fx.visible, floaters.visible];
  fx.visible = floaters.visible = false;
  mirrorRender.apply(this, a);
  [fx.visible, floaters.visible] = vis;
};

/* ---------- input ---------- */
const keys = {};
let pointerSteer = 0;
addEventListener('keydown', (e) => { keys[e.code] = true; });
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; pointerSteer = 0; });
const view = $('view');
const steerFrom = (e) => { pointerSteer = e.clientX < innerWidth / 2 ? -1 : 1; };
view.addEventListener('pointerdown', (e) => { view.setPointerCapture(e.pointerId); steerFrom(e); audio.start(); $('hint').classList.add('gone'); });
view.addEventListener('pointermove', (e) => { if (pointerSteer) steerFrom(e); });
for (const ev of ['pointerup', 'pointercancel']) view.addEventListener(ev, () => { pointerSteer = 0; });
view.addEventListener('pointerup', autoFull);
addEventListener('keydown', (e) => {
  if (e.code === 'KeyF' && !e.repeat) setFullscreen(!fsElement(), true);
  else if (e.code !== 'Escape' && e.code !== 'Tab' && e.target === document.body) autoFull();
});
view.addEventListener('contextmenu', (e) => e.preventDefault());

const audio = makeAudio();
$('sound').onclick = () => { $('sound').textContent = audio.toggle() ? 'Sound: on' : 'Sound: off'; };

/* ---------- simulation ---------- */
const state = { s: 2, lat: 0, yaw: 0, vyaw: 0, speed: 0.85 };
let time = 0, frame = 0, nextRing = 2, ringIx = 0;
const rr = rng(99);
const tmp = new THREE.Vector3();

function step(dt) {
  time += dt; uni.time.value = time;
  const steer = THREE.MathUtils.clamp(pointerSteer + (keys.ArrowRight || keys.KeyD ? 1 : 0) - (keys.ArrowLeft || keys.KeyA ? 1 : 0), -1, 1);
  // yaw is relative to the current and capped, so the canoe can never turn around
  const want = steer * 0.36;
  state.yaw += (want - state.yaw) * (1 - Math.exp(-dt * (steer ? 0.8 : 0.35)));
  state.s += state.speed * Math.cos(state.yaw) * dt;
  const room = Math.max(0.6, hw(state.s) - 2.7);
  state.lat += Math.sin(state.yaw) * state.speed * 1.5 * dt;
  state.lat -= state.lat * (steer ? 0 : 0.045) * dt; // the current nudges it back to the middle
  if (Math.abs(state.lat) > room) {
    state.lat += (Math.sign(state.lat) * room - state.lat) * (1 - Math.exp(-dt * 3));
    state.yaw *= Math.exp(-dt * 1.5);
  }

  const s = state.s;
  updateChunks(s);
  const x = cx(s) + state.lat;
  const look = Math.atan((cx(s + 9) - cx(s - 1)) / 10);
  const heading = look + state.yaw + Math.sin(time * 0.13) * 0.025;
  const g = canoe.group;
  g.position.set(x, Math.sin(time * 1.05) * 0.012 + Math.sin(time * 1.9 + 1) * 0.005, -s);
  g.rotation.set(Math.sin(time * 0.8) * 0.006, -heading, Math.sin(time * 0.62) * 0.011 - state.yaw * 0.025, 'YXZ');
  camera.position.set(0, 1.18, camera.aspect < 1 ? 0.1 : 0.35);
  camera.rotation.set((camera.aspect < 1 ? 0.025 : -0.075) - g.rotation.x * 0.6, Math.sin(time * 0.09) * 0.025, -g.rotation.z * 0.5, 'YXZ');

  water.position.set(x, 0, -s - 130);
  sky.position.set(x, 0, -s);
  const fx0 = Math.sin(heading), fz0 = -Math.cos(heading);
  wu.boat.value.set(x, -s, fx0, fz0);

  sun.target.position.set(cx(s + 18), 0, -s - 18);
  sun.position.copy(sun.target.position).addScaledVector(SUNDIR, 45);

  // fish and drips make rings
  if (time > nextRing) {
    const a = s + 3 + rr() * 14;
    wu.rings.value[ringIx].set(cx(a) + (rr() - 0.5) * hw(a) * 1.6, -a, time, 0.4 + rr() * 0.8);
    ringIx = (ringIx + 1) % 6;
    nextRing = time + 0.4 + rr() * 1.8;
  }

  for (const m of shafts) {
    const d = ((m.userData.off - s) % 126 + 126) % 126 + 6;
    m.position.set(cx(s + d) + m.userData.x, 7, -(s + d));
    m.material.opacity = (0.035 + 0.045 * (0.5 + 0.5 * Math.sin(time * 0.21 + m.userData.ph))) * THREE.MathUtils.smoothstep(d, 8, 22);
  }
  const mp = moteGeo.attributes.position.array;
  for (let i = 0; i < MOTES; i++) {
    const d = ((mote[i * 3 + 2] - s) % 40 + 40) % 40 + 0.5;
    mp[i * 3] = cx(s + d) + mote[i * 3] + Math.sin(time * 0.4 + i) * 0.25;
    mp[i * 3 + 1] = mote[i * 3 + 1] + Math.sin(time * 0.7 + i * 1.7) * 0.18;
    mp[i * 3 + 2] = -(s + d);
  }
  moteGeo.attributes.position.needsUpdate = true;

  fl.forEach((f, i) => {
    f.yaw += f.spin * dt;
    if (f.falling) {
      f.y -= dt * 0.32;
      if (f.y < 0.008) { f.y = 4 + rr() * 4; f.s = s + 4 + rr() * 22; f.lat = (rr() - 0.5) * 1.6; }
    } else f.s += 0.12 * dt * f.sc;
    if (f.s < s - 3) f.s += 55 + rr() * 15;
    const sway = f.falling ? Math.sin(time * 1.6 + i) * 0.35 : 0;
    M.compose(P.set(cx(f.s) + f.lat * (hw(f.s) - 0.4) + sway, f.y, -f.s),
      Q.setFromEuler(E.set(f.falling ? Math.sin(time * 2.3 + i) : 0, f.yaw, f.falling ? Math.cos(time * 1.9 + i) : 0)), SC.setScalar(f.sc));
    floaters.setMatrixAt(i, M);
  });
  floaters.instanceMatrix.needsUpdate = true;

  for (const f of flies) {
    const d = ((f.off - s * 0.6 + time * 0.2) % 30 + 30) % 30 + 3;
    f.b.position.set(cx(s + d) + Math.sin(time * 0.31 + f.ph) * 3.2 + Math.sin(time * 1.3 + f.ph) * 0.4, 1.1 + Math.sin(time * 0.9 + f.ph) * 0.45 + Math.sin(time * 3.1 + f.ph) * 0.08, -(s + d));
    f.b.rotation.y = Math.sin(time * 0.31 + f.ph + 1.57) * -1.2;
    const flap = Math.sin(time * 13 + f.ph) * 1.0 + 0.2;
    f.L.rotation.z = flap; f.R.rotation.z = -flap;
  }
  grade.uniforms.t.value = (time * 7) % 10;
  camera.updateMatrixWorld();
  uni.sunV.value.copy(SUNDIR).transformDirection(camera.matrixWorldInverse);
  jungle.vol.uniforms.uTime.value = time;
  jungle.vol.uniforms.sunDir.value.copy(SUNDIR);
  audio.update(time, dt);
}

function draw() {
  if (LEVELS[level].shadow && frame % (level === 3 ? 1 : 3) === 0) renderer.shadowMap.needsUpdate = true;
  frame++;
  composer.render();
}

let last = performance.now(), acc = 0, frames = 0, warm = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  acc += (now - last) / 1000; frames++;
  last = now;
  step(dt); draw();
  if (acc > 3) {
    const fps = frames / acc; acc = 0; frames = 0; warm++;
    if (auto && warm > 1 && !document.hidden) {
      if (fps < 27 && level > 0) { level--; resize(); }
      else if (fps > 56 && level < (touch ? 2 : 3) && warm < 6) { level++; resize(); }
    }
  }
  requestAnimationFrame(loop);
}

resize();
updateChunks(state.s, true);
step(0.016);
$('loading').classList.add('gone');
setTimeout(() => $('hint').classList.add('gone'), 8000);
if (TEST) {
  window.__game = {
    state, renderer,
    run(sec, st = 0) { pointerSteer = st; for (let i = 0; i < sec * 20; i++) step(0.05); pointerSteer = 0; },
    stats() { renderer.info.autoReset = false; renderer.info.reset(); composer.render(); const o = [renderer.info.render.triangles, renderer.info.render.calls, renderer.info.memory.geometries, renderer.info.memory.textures]; renderer.info.autoReset = true; return o; },
    draw() { renderer.shadowMap.needsUpdate = true; composer.render(); return view.toDataURL('image/jpeg', 0.92); },
    setLevel(l) { level = l; auto = false; resize(); },
    pick(x, y) {
      const rc = new THREE.Raycaster(); scene.updateMatrixWorld(true); rc.setFromCamera(new THREE.Vector2(x, y), camera);
      return rc.intersectObjects(chunks.map((c) => c.group), true).slice(0, 6).map((h) => {
        for (const c of chunks) for (const n in c.inst) if (c.inst[n].includes(h.object)) return [n, c.index, h.instanceId, +h.distance.toFixed(2), h.point.toArray().map((v) => +v.toFixed(1))];
        return ['bank', +h.distance.toFixed(2)];
      });
    }
  };
} else requestAnimationFrame(loop);
