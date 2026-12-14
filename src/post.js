import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VERT = `out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`;

/* Scene render + half-resolution ambient occlusion and sun shafts traced through the shadow map */
export class JunglePass extends Pass {
  constructor(scene, camera, sun) {
    super();
    Object.assign(this, { scene, camera, sun, steps: 28, aoSamples: 12, samples: 4 });
    this.sceneRT = this.makeScene(4, 4);
    this.volRT = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false });
    this.vol = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: VERT,
      uniforms: {
        tDepth: { value: null }, tShadow: { value: null }, shadowM: { value: new THREE.Matrix4() },
        projI: { value: new THREE.Matrix4() }, camW: { value: new THREE.Matrix4() }, sunDir: { value: new THREE.Vector3() },
        uTime: { value: 0 }, steps: { value: 28 }, aoN: { value: 12 }, projY: { value: 1 }, aspect: { value: 1 }
      },
      fragmentShader: `
        precision highp float; precision highp sampler2DShadow;
        uniform sampler2D tDepth; uniform sampler2DShadow tShadow; uniform mat4 shadowM, projI, camW; uniform vec3 sunDir;
        uniform float uTime, projY, aspect; uniform int steps, aoN; in vec2 vUv; out vec4 o;
        vec3 viewPos(vec2 uv){ float d=texture(tDepth,uv).x; vec4 p=projI*vec4(vec3(uv,d)*2.0-1.0,1.0); return p.xyz/p.w; }
        float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }
        float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.55); }
        float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        void main(){
          vec3 vp=viewPos(vUv); float jit=ign(gl_FragCoord.xy);
          // contact shading between leaves, roots and wood
          float ao=1.0;
          float zd=-vp.z;
          if(aoN>0 && zd<45.0){
            vec3 dx=viewPos(vUv+vec2(dFdx(vUv.x),0.0))-vp, dy=viewPos(vUv+vec2(0.0,dFdy(vUv.y)))-vp;
            vec3 n=normalize(cross(dx,dy));
            float rad=0.55; float sr=min(rad*projY/zd*0.5,0.09); float occ=0.0;
            for(int i=0;i<aoN;i++){
              float a=(float(i)+jit)*2.39996, r=sr*sqrt((float(i)+0.5)/float(aoN));
              vec3 d=viewPos(vUv+vec2(cos(a)/aspect,sin(a))*r)-vp; float l=length(d);
              occ+=max(dot(n,d/(l+1e-4))-0.12,0.0)*smoothstep(rad*1.8,rad*0.4,l);
            }
            ao=clamp(1.0-occ/float(aoN)*2.1,0.25,1.0); ao=mix(ao,1.0,smoothstep(28.0,45.0,zd));
          }
          // light shafts and river mist
          vec3 ro=camW[3].xyz; vec3 wp=(camW*vec4(vp,1.0)).xyz; vec3 rd=wp-ro; float len=length(rd); rd/=len;
          len=min(len,55.0);
          float mu=dot(rd,sunDir);
          float phase=0.35+1.5*pow(max(mu,0.0),5.0);
          float stp=len/float(steps), t=stp*jit, T=1.0; vec3 L=vec3(0.0);
          for(int i=0;i<steps;i++){
            vec3 p=ro+rd*t;
            vec4 sc=shadowM*vec4(p,1.0); vec3 c=sc.xyz/sc.w;
            float vis=0.12;
            if(all(greaterThan(c,vec3(0.0))) && all(lessThan(c,vec3(1.0)))) vis=texture(tShadow,vec3(c.xy,c.z-0.002));
            float drift=noise(p.xz*0.28+vec2(uTime*0.05,uTime*0.11));
            float haze=0.010*exp(-max(p.y,0.0)*0.07)*(0.5+drift);
            float mist=0.045*exp(-max(p.y,0.0)*2.2)*smoothstep(0.42,0.85,noise(p.xz*0.55+vec2(0.0,uTime*0.23)))*smoothstep(3.0,14.0,t);
            L+=T*stp*( (haze*vis*phase*2.1)*vec3(1.0,0.92,0.66) + mist*(vec3(0.34,0.46,0.42)+vis*vec3(0.5,0.46,0.32)) );
            T*=exp(-(haze*0.25+mist)*stp);
            t+=stp;
          }
          o=vec4(L,ao);
        }`
    });
    this.comp = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: VERT,
      uniforms: { tScene: { value: null }, tVol: { value: null }, tDepth: { value: null }, texel: { value: new THREE.Vector2() }, near: { value: 0.08 }, far: { value: 400 } },
      fragmentShader: `
        precision highp float; uniform sampler2D tScene, tVol, tDepth; uniform vec2 texel; uniform float near, far; in vec2 vUv; out vec4 o;
        float lin(vec2 uv){ float d=texture(tDepth,uv).x; return near*far/(far-d*(far-near)); }
        void main(){
          float z=lin(vUv); vec4 sum=vec4(0.0); float W=0.0;
          for(int y=-2;y<2;y++) for(int x=-2;x<2;x++){
            vec2 uv=vUv+(vec2(x,y)+0.5)*texel;
            float w=1.0/(0.02+abs(lin(uv)-z)/z*6.0);
            sum+=texture(tVol,uv)*w; W+=w;
          }
          sum/=W;
          o=vec4(texture(tScene,vUv).rgb*sum.a+sum.rgb,1.0);
        }`
    });
    this.quad = new FullScreenQuad();
    this.w = this.h = 4;
  }
  makeScene(w, h) {
    return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.samples, depthTexture: new THREE.DepthTexture(w, h, THREE.FloatType) });
  }
  setSize(w, h) {
    this.w = w; this.h = h;
    this.sceneRT.depthTexture.dispose(); this.sceneRT.dispose();
    this.sceneRT = this.makeScene(w, h);
    this.volRT.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.comp.uniforms.texel.value.set(2 / w, 2 / h);
  }
  render(renderer, writeBuffer) {
    const { camera, sun } = this;
    renderer.setRenderTarget(this.sceneRT);
    renderer.render(this.scene, camera);
    const map = sun.shadow.map;
    if (this.steps > 0 && map && map.depthTexture) {
      const u = this.vol.uniforms;
      u.tDepth.value = this.sceneRT.depthTexture; u.tShadow.value = map.depthTexture; u.shadowM.value.copy(sun.shadow.matrix);
      u.projI.value.copy(camera.projectionMatrixInverse); u.camW.value.copy(camera.matrixWorld);
      u.steps.value = this.steps; u.aoN.value = this.aoSamples;
      u.projY.value = camera.projectionMatrix.elements[5]; u.aspect.value = camera.aspect;
      this.quad.material = this.vol; renderer.setRenderTarget(this.volRT); this.quad.render(renderer);
      const c = this.comp.uniforms;
      c.tScene.value = this.sceneRT.texture; c.tVol.value = this.volRT.texture; c.tDepth.value = this.sceneRT.depthTexture;
      this.quad.material = this.comp;
    } else {
      this.copy ||= new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: VERT, uniforms: { t: { value: null } },
        fragmentShader: `precision highp float; uniform sampler2D t; in vec2 vUv; out vec4 o; void main(){ o=texture(t,vUv); }` });
      this.copy.uniforms.t.value = this.sceneRT.texture; this.quad.material = this.copy;
    }
    renderer.setRenderTarget(writeBuffer); this.quad.render(renderer);
  }
}
