// =====================================================================
//  scene.js — the 3-D virtual laboratory (three.js r170 + custom GLSL)
//  World units: centimetres. Bench top at y = 0.
//
//  Camera framing is UI-aware: the projection centre is moved (view
//  offset) to the middle of the screen area that no panel covers, and
//  every "shot" is fitted to that free area — so the object you need is
//  never hidden behind a panel, on a phone or on a desktop.
// =====================================================================
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';
import { EffectComposer } from '../vendor/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/postprocessing/OutputPass.js';
import { PROJECT } from './config.js';
import { BoilingModel, CSF_BOOK, BUBBLE_D } from './physics.js';

// ------------------------------------------------ apparatus geometry (cm)
const PLATE_TOP = 8.2;                    // ceramic top of the hot plate
const BR = 7.2, BH = 17, GLASS = 0.28;    // beaker: inner radius, height, wall
const BEAKER_Y = PLATE_TOP + 0.5;         // inner bottom = water base
const HOLDER_H = 1.1;                     // PTFE holder of the test heater
const HEATER_Y = BEAKER_Y + HOLDER_H;     // the boiling surface
const R_DEP = BUBBLE_D * 50;              // Fritz departure radius (cm) ≈ 0.117
const MAXB = 900, STEAM_N = 150, DROP_N = 70, RIPPLES = 12;
const DEG = Math.PI / 180;
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

const QUALITY = {
  high:   { pr: 2,   shadows: true,  size: 2048, soft: true,  bloom: true,  bubbles: 900, steam: 150 },
  medium: { pr: 1.5, shadows: true,  size: 1024, soft: false, bloom: false, bubbles: 700, steam: 120 },
  low:    { pr: 1,   shadows: false, size: 512,  soft: false, bloom: false, bubbles: 420, steam: 70 },
};
export const QUALITY_ORDER = ['high', 'medium', 'low'];

// ----------------------------------------------------------------- GLSL
const BASIC_VS = /* glsl */`
  varying vec3 vPos; varying vec3 vN; varying vec3 vNv; varying vec2 vUv;
  void main(){
    vec4 wp = modelMatrix * vec4(position, 1.0); vPos = wp.xyz; vUv = uv;
    vN = normalize(mat3(modelMatrix) * normal); vNv = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

// borosilicate glass: fresnel edges + the vertical window streaks that make a beaker read as glass
const GLASS_FS = /* glsl */`
  uniform float uOpacity; uniform vec3 uTint;
  varying vec3 vPos; varying vec3 vN; varying vec3 vNv;
  void main(){
    vec3 V = normalize(cameraPosition - vPos);
    vec3 N = normalize(vN), Nv = normalize(vNv);
    if (!gl_FrontFacing) { N = -N; Nv = -Nv; }
    float fres = pow(1.0 - abs(dot(N, V)), 2.6);
    float stripe = exp(-pow((Nv.x - 0.46) * 7.0, 2.0)) * 0.5 + exp(-pow((Nv.x + 0.64) * 11.0, 2.0)) * 0.2;
    float edge = smoothstep(0.80, 0.985, abs(Nv.x)) * 0.32;
    vec3 R = reflect(-V, N);
    vec3 env = mix(vec3(0.04, 0.07, 0.1), vec3(0.72, 0.84, 0.94), smoothstep(-0.2, 0.9, R.y));
    vec3 col = env * 0.55 + uTint * 0.25 + vec3(1.0) * (stripe + edge);
    float a = uOpacity * (0.05 + 0.75 * fres) + (stripe + edge) * 0.5;
    gl_FragColor = vec4(col, clamp(a, 0.0, 0.9));
    #include <colorspace_fragment>
  }`;

const WATER_FS = /* glsl */`
  uniform vec3 uDeep; uniform vec3 uShallow; uniform float uBase; uniform float uTop; uniform float uTime;
  uniform float uFront; uniform float uAgit;
  varying vec3 vPos; varying vec3 vN;
  void main(){
    vec3 V = normalize(cameraPosition - vPos);
    vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
    float h = clamp((vPos.y - uBase) / max(uTop - uBase, 0.01), 0.0, 1.0);
    float fres = pow(1.0 - abs(dot(N, V)), 3.0);
    vec3 col = mix(uDeep, uShallow, 0.25 + 0.75 * h);
    float c = sin(vPos.x * 2.7 + uTime * 1.3) * sin(vPos.y * 3.1 - uTime * 1.7) + sin(vPos.z * 2.3 + vPos.y * 1.9 + uTime * 1.1);
    col += 0.035 * c * (1.0 + 2.0 * uAgit);
    col += fres * vec3(0.3, 0.5, 0.62);
    float a = uFront > 0.5 ? 0.15 + 0.42 * fres : 0.32;
    a += smoothstep(0.93, 1.0, h) * 0.16;
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }`;

// free surface: boiling agitation, a dome over the vapour column, expanding ripple rings, meniscus
const SURF_VS = /* glsl */`
  uniform float uTime; uniform float uAgit; uniform float uDome; uniform float uDomeW; uniform float uRadius;
  uniform vec4 uRip[${RIPPLES}];
  varying vec3 vPos; varying vec3 vN; varying float vR; varying float vFoam;
  float H(vec2 p){
    float r = length(p);
    float h = uAgit * (sin(p.x * 2.7 + uTime * 6.1) * 0.5 + sin(p.y * 3.3 - uTime * 5.3) * 0.4 + sin((p.x + p.y) * 4.7 + uTime * 8.9) * 0.25);
    h += uDome * exp(-r * r / uDomeW) * (0.8 + 0.2 * sin(uTime * 9.0));
    for (int i = 0; i < ${RIPPLES}; i++) {
      vec4 R = uRip[i];
      float t = uTime - R.z;
      if (R.w > 0.0 && t > 0.0 && t < 2.6) {
        float d = length(p - R.xy), front = t * 5.0;
        h += R.w * exp(-pow((d - front) * 2.3, 2.0)) * cos((d - front) * 8.5) * exp(-t * 1.7);
      }
    }
    h += 0.07 * smoothstep(uRadius - 0.55, uRadius, r);
    return h;
  }
  void main(){
    vec2 p = position.xy;
    float h = H(p), e = 0.06;
    vec3 n = normalize(vec3(-(H(p + vec2(e, 0.0)) - h) / e, -(H(p + vec2(0.0, e)) - h) / e, 1.0));
    vec4 wp = modelMatrix * vec4(p, h, 1.0);
    vPos = wp.xyz; vN = normalize(mat3(modelMatrix) * n); vR = length(p) / uRadius;
    vFoam = clamp(uDome * 2.5 * exp(-dot(p, p) / (uDomeW * 1.8)) + uAgit * 0.8, 0.0, 1.0);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const SURF_FS = /* glsl */`
  uniform vec3 uDeep; uniform vec3 uShallow; uniform float uTime;
  varying vec3 vPos; varying vec3 vN; varying float vR; varying float vFoam;
  void main(){
    vec3 V = normalize(cameraPosition - vPos), N = normalize(vN);
    if (!gl_FrontFacing) N = -N;
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fres = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
    vec3 R = reflect(-V, N);
    vec3 env = mix(vec3(0.03, 0.06, 0.09), vec3(0.62, 0.76, 0.88), smoothstep(-0.1, 0.9, R.y));
    env += vec3(1.0, 0.93, 0.82) * pow(max(dot(R, normalize(vec3(-0.35, 0.85, 0.4))), 0.0), 140.0) * 3.0;
    vec3 body = mix(uDeep, uShallow, 0.45 + 0.3 * (1.0 - vR));
    vec3 col = mix(body, env, fres);
    float foam = vFoam * (0.55 + 0.45 * sin(vPos.x * 13.0 + uTime * 9.0) * sin(vPos.z * 11.0 - uTime * 7.0));
    col += foam * 0.22;
    gl_FragColor = vec4(col, clamp(0.16 + 0.62 * fres + foam * 0.14, 0.0, 0.92));
    #include <colorspace_fragment>
  }`;

// vapour bubbles: clear centre, silvery rim (total internal reflection), two highlights
const BUBBLE_VS = /* glsl */`
  varying vec3 vN; varying vec3 vV; varying vec3 vC;
  void main(){
    vec4 lp = vec4(position, 1.0); vec3 n = normal;
    #ifdef USE_INSTANCING
      lp = instanceMatrix * lp; n = mat3(instanceMatrix) * n;
    #endif
    vec4 wp = modelMatrix * lp;
    vN = normalize(mat3(modelMatrix) * n); vV = cameraPosition - wp.xyz; vC = vec3(1.0);
    #ifdef USE_INSTANCING_COLOR
      vC = instanceColor;
    #endif
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const BUBBLE_FS = /* glsl */`
  uniform vec3 uTint;
  varying vec3 vN; varying vec3 vV; varying vec3 vC;
  void main(){
    vec3 N = normalize(vN), V = normalize(vV);
    float rim = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 1.8);
    float spec = pow(max(dot(N, normalize(vec3(-0.35, 0.85, 0.45) + V)), 0.0), 70.0);
    float spec2 = pow(max(dot(N, normalize(vec3(0.5, -0.2, 0.6) + V)), 0.0), 26.0) * 0.3;
    vec3 col = (mix(uTint * 0.55, vec3(0.93, 0.97, 1.0), rim) + (spec + spec2) * 1.4) * vC.g;
    gl_FragColor = vec4(col, clamp((0.06 + 0.82 * rim + spec) * vC.r, 0.0, 0.95));
    #include <colorspace_fragment>
  }`;

const FILM_VS = /* glsl */`
  uniform float uTime; uniform float uAmp;
  varying vec3 vN; varying vec3 vPos;
  void main(){
    vec3 p = position;
    float w = 0.5 + 0.5 * sin(p.x * 7.0 + uTime * 2.4) * cos(p.z * 7.0 - uTime * 1.9);
    p.y *= 1.0 + uAmp * (w - 0.25) * 1.6;
    vec4 wp = modelMatrix * vec4(p, 1.0); vPos = wp.xyz; vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const FILM_FS = /* glsl */`
  uniform float uOpacity; varying vec3 vN; varying vec3 vPos;
  void main(){
    float rim = pow(1.0 - abs(dot(normalize(vN), normalize(cameraPosition - vPos))), 1.4);
    gl_FragColor = vec4(mix(vec3(0.78, 0.86, 0.95), vec3(1.0), rim), uOpacity * (0.32 + 0.68 * rim));
    #include <colorspace_fragment>
  }`;

const PLUME_FS = /* glsl */`
  uniform float uTime; uniform float uStrength; varying vec2 vUv;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  void main(){
    float n = noise(vec2(vUv.x * 6.0, vUv.y * 4.0 - uTime * 1.6)) * noise(vec2(vUv.x * 11.0 + 3.0, vUv.y * 7.0 - uTime * 2.4));
    float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x);
    float fade = smoothstep(1.0, 0.0, vUv.y) * smoothstep(0.0, 0.1, vUv.y);
    gl_FragColor = vec4(1.0, 0.95, 0.82, n * edge * fade * uStrength);
  }`;

const STREAM_FS = /* glsl */`
  uniform float uTime; varying vec2 vUv; varying vec3 vPos; varying vec3 vN;
  void main(){
    float s = 0.5 + 0.5 * sin(vUv.y * 46.0 + uTime * 32.0 + sin(vUv.x * 25.0) * 2.0);
    float rim = pow(1.0 - abs(dot(normalize(vN), normalize(cameraPosition - vPos))), 1.5);
    gl_FragColor = vec4(mix(vec3(0.55, 0.8, 1.0), vec3(1.0), s * 0.45 + rim * 0.4), 0.38 + 0.3 * s + 0.25 * rim);
    #include <colorspace_fragment>
  }`;

const PUFF_VS = /* glsl */`
  attribute float aSize; attribute float aAlpha; uniform float uScale; varying float vA;
  void main(){
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(-mv.z, 0.1); vA = aAlpha;
    gl_Position = projectionMatrix * mv;
  }`;
const PUFF_FS = /* glsl */`
  uniform vec3 uColor; uniform float uSoft; varying float vA;
  void main(){
    vec2 c = gl_PointCoord * 2.0 - 1.0; float d = dot(c, c);
    if (d > 1.0 || vA < 0.003) discard;
    gl_FragColor = vec4(uColor, pow(1.0 - d, uSoft) * vA);
    #include <colorspace_fragment>
  }`;

// thermal camera (ironbow palette). Modes: 0 uniform temperature, 1 water plume field, 2 rod gradient
const THERMAL_VS = /* glsl */`
  varying vec3 vPos; varying vec3 vN;
  void main(){
    vec4 lp = vec4(position, 1.0); vec3 n = normal;
    #ifdef USE_INSTANCING
      lp = instanceMatrix * lp; n = mat3(instanceMatrix) * n;
    #endif
    vec4 wp = modelMatrix * lp; vPos = wp.xyz; vN = normalize(mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const THERMAL_FS = /* glsl */`
  uniform float uT; uniform vec2 uRange; uniform int uMode; uniform float uTime;
  uniform vec4 uHeat; uniform float uTs; uniform float uTw; uniform float uPlume; uniform float uBottom; uniform float uBase;
  uniform vec3 uA; uniform vec3 uB; uniform float uTA; uniform float uTB;
  varying vec3 vPos; varying vec3 vN;
  vec3 ironbow(float t){
    vec3 c = mix(vec3(0.02, 0.0, 0.07), vec3(0.3, 0.0, 0.52), smoothstep(0.0, 0.22, t));
    c = mix(c, vec3(0.76, 0.04, 0.46), smoothstep(0.18, 0.44, t));
    c = mix(c, vec3(0.98, 0.34, 0.05), smoothstep(0.42, 0.66, t));
    c = mix(c, vec3(1.0, 0.78, 0.1), smoothstep(0.62, 0.86, t));
    return mix(c, vec3(1.0, 1.0, 0.9), smoothstep(0.84, 1.0, t));
  }
  void main(){
    float T = uT;
    if (uMode == 1) {
      float dx = length(vPos.xz - uHeat.xz), dy = max(vPos.y - uHeat.y, 0.0);
      float w = uHeat.w * (0.85 + 0.12 * dy);
      float wig = 1.0 + 0.25 * sin(vPos.y * 2.3 - uTime * 3.0 + vPos.x * 1.7);
      float plume = exp(-dx * dx / (w * w * wig)) * exp(-dy / (1.0 + 5.0 * uPlume));
      float turb = sin(vPos.x * 3.1 + uTime * 1.3) * sin(vPos.y * 2.7 - uTime * 2.1);
      T = uTw + (uTs - uTw) * plume + uBottom * exp(-(vPos.y - uBase) / 1.4) + turb * (0.4 + 1.2 * uPlume);
    } else if (uMode == 2) {
      vec3 ab = uB - uA; float k = clamp(dot(vPos - uA, ab) / dot(ab, ab), 0.0, 1.0);
      T = mix(uTA, uTB, pow(k, 0.5));
    }
    float t = clamp((T - uRange.x) / (uRange.y - uRange.x), 0.0, 1.0);
    float shade = 0.7 + 0.3 * abs(dot(normalize(vN), normalize(cameraPosition - vPos)));
    gl_FragColor = vec4(ironbow(t) * shade, 1.0);
    #include <colorspace_fragment>
  }`;

// ------------------------------------------------------------- helpers
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  t.userData = { canvas: c, ctx: g }; return t;
}
const glowTexture = (() => { let t; return () => t || (t = canvasTex(128, 128, (g, w) => {
  const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,.55)');
  gr.addColorStop(0.5, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, w);
})); })();
function roundRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
function add(parent, geo, mat, { pos, rot, scale, cast, recv, order, layer, th } = {}) {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(...pos); if (rot) m.rotation.set(...rot); if (scale) m.scale.set(...scale);
  m.castShadow = !!cast; m.receiveShadow = !!recv;
  if (order != null) m.renderOrder = order; if (layer != null) m.layers.set(layer); if (th) m.userData.th = th;
  parent.add(m); return m;
}
function detectSoftware(gl) {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const s = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return /swiftshader|basic render|llvmpipe|softpipe|software|warp/i.test(String(s));
  } catch (e) { return false; }
}

// =====================================================================
export class LabScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.t = 0; this.wt = 0; this.mode = 'showcase';
    this.pickables = []; this.highlighted = new Set(); this.listeners = []; this.anims = [];
    this.dials = {}; this.holds = {};
    this.thermal = { Tw: 22, Ts: 22, regime: 'none', qRatio: 0, dte: 0, film: 0, subcool: 0, preheat: 0, bulk: 0, Tamb: 22, heaterOn: false };
    this.thermalView = false; this.thermalRange = [16, 120];
    this.slowmo = 0.35; this.slowTarget = 0.35; this.lens = false;
    this.baseFov = 40; this.free = null; this.Rcu = 1.25; this.waterLevel = 0;
    this.coilHeat = 0; this.stoveLevel = 0; this.powerOn = false; this.alarm = false;
    this._dirtyUntil = 0; this._lastRender = 0; this._box = new THREE.Box3();
    this._shakeT = 0; this._shakeAmp = 0; this._shakeOff = new THREE.Vector3();

    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.software = detectSoftware(r.getContext());
    const coarse = matchMedia('(pointer: coarse)').matches;
    this.quality = this.software ? 'low' : coarse ? 'medium' : 'high';
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.02;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x07121b);
    this.scene.fog = new THREE.Fog(0x07121b, 170, 380);
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.75;
    pm.dispose();

    this.camera = new THREE.PerspectiveCamera(this.baseFov, 1, 0.3, 900);
    this.camera.layers.enable(1);            // layer 1: normal view only (glass, water, steam, glows)
    this.camera.position.set(62, 42, 96);
    const c = this.controls = new OrbitControls(this.camera, canvas);
    c.target.set(6, 13, 1); c.enableDamping = true; c.dampingFactor = 0.08;
    c.minDistance = 3; c.maxDistance = 230; c.maxPolarAngle = Math.PI * 0.495;
    c.autoRotateSpeed = 0.45; c.rotateSpeed = 0.75; c.zoomSpeed = 0.9; c.screenSpacePanning = true;
    c.addEventListener('start', () => { this._cancel('fly'); this.userMoved = true; this.markDirty(); this.onUserCamera && this.onUserCamera(); });
    c.addEventListener('change', () => { this.markDirty(); this._clampTarget(); });

    this.raycaster = new THREE.Raycaster(); this.pointer = new THREE.Vector2();
    this.demoModel = new BoilingModel(0.025, CSF_BOOK, 1);
    this.demoDte = 8; this.demoHold = 0; this.demoPhase = 0.12;

    this._lights(); this._room(); this._bench(); this._apparatus(); this._console(); this._probes();
    this._jug(); this._safety(); this._decor(); this._effects(); this._thermalSetup();

    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.5, 0.86);
    this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass());

    this._bindPointer();
    window.addEventListener('resize', () => this.resize());
    this.setQuality(this.quality);
    this.setDisplays({ Ts: '', Tw: '', V: '', I: '' }); this.setStatus('');
    this.renderer.setAnimationLoop(() => this._frame());
  }

  // ------------------------------------------------------------ lights
  _lights() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xcfe3ff, 0x1a120a, 0.55));
    const key = this.key = new THREE.DirectionalLight(0xfff0dc, 2.2);
    key.position.set(-45, 120, 75); key.castShadow = true;
    Object.assign(key.shadow.camera, { left: -85, right: 85, top: 60, bottom: -45, near: 20, far: 280 });
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03; s.add(key);
    const rim = new THREE.DirectionalLight(0x7fb2ff, 0.9); rim.position.set(85, 55, -70); s.add(rim);
    const fill = new THREE.DirectionalLight(0xffc89a, 0.28); fill.position.set(30, 20, 90); s.add(fill);
    this.heatLight = new THREE.PointLight(0xff6a1a, 0, 40, 2); this.heatLight.position.set(0, PLATE_TOP + 1.2, 0); s.add(this.heatLight);
    this.alarmLight = new THREE.PointLight(0xff2020, 0, 170, 1.4); this.alarmLight.position.set(30, 42, 22); s.add(this.alarmLight);
    this.screenLight = new THREE.PointLight(0x38f2a0, 0, 26, 2); this.screenLight.position.set(44, 12, 16); s.add(this.screenLight);
  }

  // ------------------------------------------------------------- room
  _room() {
    const s = this.scene;
    add(s, new THREE.PlaneGeometry(700, 700), std(0x121a24, 0.92), { pos: [0, -88, 0], rot: [-Math.PI / 2, 0, 0], recv: true });
    const tiles = canvasTex(512, 512, (g, w) => {
      g.fillStyle = '#10222c'; g.fillRect(0, 0, w, w);
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const v = 0.88 + Math.random() * 0.22;
        g.fillStyle = `rgb(${24 * v | 0},${48 * v | 0},${61 * v | 0})`; g.fillRect(x * 64 + 3, y * 64 + 3, 58, 58);
        const gr = g.createLinearGradient(x * 64, y * 64, x * 64 + 64, y * 64 + 64);
        gr.addColorStop(0, 'rgba(255,255,255,.07)'); gr.addColorStop(1, 'rgba(0,0,0,.1)'); g.fillStyle = gr; g.fillRect(x * 64 + 3, y * 64 + 3, 58, 58);
      }
    });
    tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping; tiles.repeat.set(7, 3.5);
    add(s, new THREE.PlaneGeometry(420, 210), std(0xffffff, 0.34, 0.05, { map: tiles }), { pos: [0, 15, -50], recv: true });

    // institution plaque (crest + names, with the crest's red / black / green bands)
    const drawPlaque = (g, w, h, crest) => {
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0d2432'); gr.addColorStop(1, '#071520');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      ['#e3262e', '#05090c', '#22b35e'].forEach((c, i) => { g.fillStyle = c; g.fillRect(0, h - 30 + i * 10, w, 10); });
      g.strokeStyle = '#c9933f'; g.lineWidth = 6; g.strokeRect(10, 10, w - 20, h - 50);
      if (crest) { const ch = h - 90, cw = ch * crest.width / crest.height; g.drawImage(crest, w - cw - 50, 30, cw, ch); }
      g.direction = 'rtl'; g.textAlign = 'right'; const xr = w - (crest ? 290 : 60);
      g.fillStyle = '#ffd24a'; g.font = '700 70px "Reem Kufi", "Plex Arabic", Tahoma'; g.fillText('مختبر انتقال الحرارة', xr, 112);
      g.fillStyle = '#e8f1f6'; g.font = '700 46px "Plex Arabic", Tahoma'; g.fillText(`${PROJECT.college} — ${PROJECT.university}`, xr, 182);
      g.fillStyle = '#8fb1c4'; g.font = '500 34px "Plex Arabic", Tahoma'; g.fillText(PROJECT.department, xr, 236);
    };
    const plaque = canvasTex(1600, 340, (g, w, h) => drawPlaque(g, w, h, null));
    const crest = new Image(); let tries = 0;
    crest.onerror = () => { if (tries++ < 3) setTimeout(() => { crest.src = 'assets/crest.png?r=' + tries; }, 500 * tries); };
    crest.onload = () => { const { ctx, canvas } = plaque.userData; ctx.clearRect(0, 0, canvas.width, canvas.height); drawPlaque(ctx, canvas.width, canvas.height, crest); plaque.needsUpdate = true; this.markDirty(); };
    crest.src = 'assets/crest.png';
    add(s, new THREE.PlaneGeometry(90, 19.1), std(0xffffff, 0.45, 0.1, { map: plaque, emissive: 0xffffff, emissiveMap: plaque, emissiveIntensity: 0.16 }), { pos: [0, 70, -49.5] });

    // boiling-curve poster in the platform's regime colours
    const poster = canvasTex(600, 760, (g, w, h) => {
      g.fillStyle = '#f7f6f0'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#0f2a44'; g.font = '700 46px "Reem Kufi", Tahoma'; g.textAlign = 'center'; g.direction = 'rtl';
      g.fillText('منحنى الغليان', w / 2, 74);
      g.font = '500 24px "Plex Arabic", Tahoma'; g.fillStyle = '#556'; g.fillText('Nukiyama Boiling Curve', w / 2, 110);
      const x0 = 70, y0 = 640, x1 = 560, y1 = 150, xs = [x0, 150, 300, 410, x1];
      ['#d6effc', '#d5f6e3', '#fff1c7', '#fbd9d6'].forEach((c, i) => { g.fillStyle = c; g.fillRect(xs[i] + 2, y1, xs[i + 1] - xs[i] - 2, y0 - y1 - 2); });
      g.strokeStyle = '#223'; g.lineWidth = 4; g.beginPath(); g.moveTo(x0, y1); g.lineTo(x0, y0); g.lineTo(x1, y0); g.stroke();
      g.strokeStyle = '#d0392b'; g.lineWidth = 7; g.beginPath();
      g.moveTo(x0, 600); g.lineTo(150, 560); g.lineTo(300, 200); g.lineTo(410, 470); g.bezierCurveTo(460, 440, 510, 360, 550, 300); g.stroke();
      g.fillStyle = '#223'; g.font = '700 22px "Plex Arabic", Tahoma';
      ['حمل', 'نووي', 'انتقالي', 'غشائي'].forEach((t, i) => g.fillText(t, (xs[i] + xs[i + 1]) / 2, 182));
      g.font = '600 24px "Plex Arabic", Tahoma'; g.fillText('ΔTe (°C)', 320, 690); g.fillText('q″max', 300, 188);
    });
    add(s, new THREE.PlaneGeometry(24, 30), std(0xffffff, 0.7, 0, { map: poster }), { pos: [-64, 40, -49.4] });

    // window: dusk over a refinery, with a flickering flare stack
    const win = canvasTex(256, 192, (g, w, h) => {
      const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#0b2742'); sky.addColorStop(0.62, '#a8502c'); sky.addColorStop(1, '#f39a3c');
      g.fillStyle = sky; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,255,255,.7)'; for (let i = 0; i < 18; i++) g.fillRect(Math.random() * w, Math.random() * 60, 1.2, 1.2);
      g.fillStyle = '#0a1620';
      [[10, 120, 26, 72], [40, 100, 14, 92], [60, 135, 60, 57], [128, 90, 12, 102], [146, 128, 50, 64], [200, 110, 18, 82], [222, 140, 34, 52]].forEach(([x, y, ww, hh]) => g.fillRect(x, y, ww, hh));
      g.fillRect(132, 40, 4, 60);
      g.fillStyle = 'rgba(255,190,90,.8)'; [[16, 130], [66, 150], [150, 140], [204, 120], [230, 150]].forEach(([x, y]) => g.fillRect(x, y, 2, 2));
    });
    const winM = new THREE.MeshBasicMaterial({ map: win, toneMapped: false }); winM.color.setScalar(0.85);
    add(s, new THREE.PlaneGeometry(46, 34), winM, { pos: [72, 42, -49.6] });
    const frameM = std(0xdfe5ea, 0.4);
    [[0, 17.5, 48, 1.4], [0, -17.5, 48, 1.4], [0, 0, 48, 1]].forEach(([x, y, w, h]) => add(s, new THREE.BoxGeometry(w, h, 1.2), frameM, { pos: [72 + x, 42 + y, -49] }));
    [-23.5, 0, 23.5].forEach(x => add(s, new THREE.BoxGeometry(1.2, 36, 1.2), frameM, { pos: [72 + x, 42, -49] }));
    this.flare = this._glow(0xffb347, 3.2, [73.1, 53.2, -49.3]);

    // wall clock showing the real time
    const face = canvasTex(256, 256, (g, w) => {
      g.fillStyle = '#f4f3ee'; g.beginPath(); g.arc(w / 2, w / 2, w / 2 - 4, 0, 7); g.fill();
      g.strokeStyle = '#1b2a36'; g.lineWidth = 8; g.stroke();
      for (let i = 0; i < 60; i++) { const a = i / 60 * Math.PI * 2, l = i % 5 ? 8 : 20; g.lineWidth = i % 5 ? 2 : 6;
        g.beginPath(); g.moveTo(w / 2 + Math.sin(a) * (w / 2 - 14), w / 2 - Math.cos(a) * (w / 2 - 14)); g.lineTo(w / 2 + Math.sin(a) * (w / 2 - 14 - l), w / 2 - Math.cos(a) * (w / 2 - 14 - l)); g.stroke(); }
      g.fillStyle = '#c9933f'; g.font = '700 26px "Reem Kufi", Tahoma'; g.textAlign = 'center'; g.fillText('فَوَران', w / 2, w / 2 + 52);
    });
    const clock = this.clock = new THREE.Group(); clock.position.set(66, 73, -49.4); s.add(clock);
    add(clock, new THREE.CircleGeometry(6, 48), std(0xffffff, 0.5, 0, { map: face }));
    add(clock, new THREE.TorusGeometry(6.05, 0.35, 8, 48), std(0x1b2a36, 0.4, 0.4));
    const hand = (len, wid, col) => { const p = new THREE.Group(); add(p, new THREE.BoxGeometry(wid, len, 0.15), std(col, 0.5), { pos: [0, len / 2 - 0.6, 0.1] }); clock.add(p); return p; };
    this.hands = { h: hand(3.4, 0.38, 0x1b2a36), m: hand(4.9, 0.26, 0x1b2a36), s: hand(5.2, 0.1, 0xe3262e) };

    // shelf with reagent bottles
    add(s, new THREE.BoxGeometry(60, 1.5, 12), std(0x6b4a2e, 0.6), { pos: [-12, 46, -44], cast: true });
    const bc = [0x2e86de, 0x10ac84, 0xee5253, 0xf6b93b, 0x8854d0, 0x48dbfb];
    for (let i = 0; i < 9; i++) {
      const hh = 6 + (i % 3) * 2.5, x = -38 + i * 6.5;
      add(s, new THREE.CylinderGeometry(2, 2, hh, 20), new THREE.MeshPhysicalMaterial({ color: bc[i % bc.length], roughness: 0.1, transparent: true, opacity: 0.78 }), { pos: [x, 46.8 + hh / 2, -44] });
      add(s, new THREE.CylinderGeometry(0.9, 0.9, 1.6, 12), std(0x222222, 0.6), { pos: [x, 46.8 + hh + 0.8, -44] });
    }
  }

  // ------------------------------------------------------------ bench
  _bench() {
    const s = this.scene;
    add(s, new THREE.BoxGeometry(220, 5, 90), std(0x1c232c, 0.36, 0.15), { pos: [0, -2.5, -5], recv: true, cast: true });
    add(s, new THREE.BoxGeometry(220, 1, 1), std(0xc98a3a, 0.3, 0.85), { pos: [0, -0.2, 40.2] });
    add(s, new THREE.BoxGeometry(214, 82, 84), std(0x27354a, 0.72), { pos: [0, -46, -6] });
    for (let i = 0; i < 4; i++) {
      add(s, new THREE.BoxGeometry(50, 76, 0.6), std(0x30425a, 0.6), { pos: [-78 + i * 52, -46, 36.4] });
      add(s, new THREE.BoxGeometry(10, 1, 1.2), std(0xaab4c0, 0.2, 0.9), { pos: [-78 + i * 52, -14, 37] });
    }
  }

  // ------------------------------------------------ boiling apparatus
  _apparatus() {
    const s = this.scene;
    this.steel = std(0xc3ccd4, 0.28, 0.9);

    // --- hot plate (الموقد): rounded enamel body, glass-ceramic top with a radiant spiral
    const stove = this.stove = new THREE.Group(); s.add(stove);
    const bodyGeo = new THREE.ExtrudeGeometry(roundRect(26, 26, 3.2), { depth: 6.4, bevelEnabled: true, bevelThickness: 0.5, bevelSize: 0.5, bevelSegments: 3, curveSegments: 8 });
    bodyGeo.rotateX(-Math.PI / 2);
    add(stove, bodyGeo, std(0xe9eef2, 0.34, 0.1), { pos: [0, 0.5, 0], cast: true, recv: true, th: 'stove' });
    const spiral = canvasTex(512, 512, (g, w) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, w); g.strokeStyle = '#fff'; g.lineCap = 'round';
      g.lineWidth = 15; g.beginPath();
      for (let a = 0; a < Math.PI * 2 * 5.2; a += 0.04) { const rr = 26 + a * 6.6; const x = w / 2 + Math.cos(a) * rr, y = w / 2 + Math.sin(a) * rr; a ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke(); g.filter = 'blur(6px)'; g.globalAlpha = 0.6; g.drawImage(g.canvas, 0, 0); g.filter = 'none'; g.globalAlpha = 1;
    });
    this.hobMat = std(0x0b0d10, 0.14, 0, { emissive: 0xff4a12, emissiveMap: spiral, emissiveIntensity: 0 });
    const rimMat = std(0x9aa3ab, 0.3, 0.8);
    add(stove, new THREE.CylinderGeometry(9.8, 9.9, 0.8, 72), [rimMat, this.hobMat, rimMat], { pos: [0, PLATE_TOP - 0.4, 0], recv: true, th: 'plate' });
    // knob with a printed 0–6 scale
    const knob = this.stoveKnob = new THREE.Group(); knob.position.set(-7, 3.8, 13.6); knob.rotation.z = 130 * DEG; stove.add(knob);
    add(knob, new THREE.CylinderGeometry(2.3, 2.6, 2.2, 32), std(0x1d2229, 0.38), { rot: [Math.PI / 2, 0, 0], pos: [0, 0, 1.1] });
    add(knob, new THREE.BoxGeometry(0.55, 2.8, 0.5), std(0xff6b3d, 0.4, 0, { emissive: 0x551100 }), { pos: [0, 0.9, 2.3] });
    const scale = canvasTex(256, 256, (g, w) => {
      g.clearRect(0, 0, w, w); g.strokeStyle = '#3d4a56'; g.fillStyle = '#3d4a56'; g.lineWidth = 6; g.textAlign = 'center'; g.font = '700 28px "Plex Arabic", Tahoma';
      for (let i = 0; i <= 6; i++) { const a = (-130 + i * (260 / 6)) * DEG; const x = w / 2 + Math.sin(a) * 104, y = w / 2 - Math.cos(a) * 104;
        g.beginPath(); g.moveTo(w / 2 + Math.sin(a) * 82, w / 2 - Math.cos(a) * 82); g.lineTo(w / 2 + Math.sin(a) * 92, w / 2 - Math.cos(a) * 92); g.stroke(); g.fillText(String(i), x, y + 10); }
    });
    add(stove, new THREE.PlaneGeometry(7.6, 7.6), new THREE.MeshBasicMaterial({ map: scale, transparent: true }), { pos: [-7, 3.8, 13.52] });
    const led = this.stoveLed = add(stove, new THREE.SphereGeometry(0.55, 14, 10), std(0x331111, 0.4), { pos: [6.5, 4.6, 13.5] });
    led.userData.noHL = true;
    this.stoveLedGlow = this._glow(0xff3a12, 2.6, [6.5, 4.6, 13.9], stove);
    const lab = canvasTex(256, 64, (g, w) => { g.fillStyle = '#e9eef2'; g.fillRect(0, 0, w, 64); g.fillStyle = '#3a4752'; g.font = '700 34px "Plex Arabic", Tahoma'; g.textAlign = 'center'; g.direction = 'rtl'; g.fillText('الموقد', w / 2, 44); });
    add(stove, new THREE.PlaneGeometry(6, 1.5), new THREE.MeshBasicMaterial({ map: lab }), { pos: [6.5, 2.2, 13.52] });
    this._pickable(knob, 'stoveKnob');
    this.coilGlow = this._glow(0xff5a1a, 30, [0, PLATE_TOP + 0.3, 0]);

    // --- beaker (borosilicate): lathe shell split into back / front so the water sits between
    const pts = [[0, 0], [BR + GLASS - 0.7, 0], [BR + GLASS - 0.2, 0.15], [BR + GLASS, 0.7], [BR + GLASS, BH], [BR + GLASS + 0.18, BH + 0.2], [BR + GLASS + 0.32, BH + 0.32]].map(([x, y]) => new THREE.Vector2(x, y));
    const shell = new THREE.LatheGeometry(pts, 80);
    const glass = side => new THREE.ShaderMaterial({ uniforms: { uOpacity: { value: 1 }, uTint: { value: new THREE.Color(0xbfe6ff) } },
      vertexShader: BASIC_VS, fragmentShader: GLASS_FS, transparent: true, depthWrite: false, side });
    add(s, shell, glass(THREE.BackSide), { pos: [0, PLATE_TOP, 0], order: 1, layer: 1 });
    add(s, shell, glass(THREE.FrontSide), { pos: [0, PLATE_TOP, 0], order: 7, layer: 1 });
    add(s, new THREE.TorusGeometry(BR + GLASS + 0.22, 0.17, 8, 80), glass(THREE.FrontSide), { pos: [0, PLATE_TOP + BH + 0.32, 0], rot: [Math.PI / 2, 0, 0], order: 7, layer: 1 });
    // printed centimetre scale on the front arc
    const marks = canvasTex(512, 1024, (g, w, h) => {
      g.clearRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,.9)'; g.font = '600 34px "JetBrains Mono", monospace'; g.textAlign = 'left';
      const px = h / 16;
      for (let i = 0; i <= 16; i++) { const y = h - i * px; const long = i % 2 === 0; g.fillRect(w * 0.62, y - 2, long ? 74 : 40, 4); if (long && i) g.fillText(String(i), w * 0.62 + 84, y + 12); }
      for (let i = 0; i < 16; i++) g.fillRect(w * 0.62, h - (i + 0.5) * px - 1, 20, 2);
      g.font = '600 26px "JetBrains Mono", monospace'; g.fillText('cm', w * 0.62 + 84, 40);
      g.save(); g.translate(w * 0.36, h * 0.55); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.font = '700 40px "Reem Kufi", Tahoma'; g.fillStyle = 'rgba(255,255,255,.55)'; g.fillText('FAWARAN LAB', 0, 0); g.restore();
    });
    add(s, new THREE.CylinderGeometry(BR + GLASS + 0.03, BR + GLASS + 0.03, 16, 32, 1, true, -Math.PI / 3.2, Math.PI / 1.6),
      new THREE.MeshBasicMaterial({ map: marks, transparent: true, depthWrite: false }), { pos: [0, BEAKER_Y + 8, 0], order: 8, layer: 1 });
    // target fill band (shown during the fill step)
    this.fillBand = add(s, new THREE.CylinderGeometry(BR + GLASS + 0.08, BR + GLASS + 0.08, 1, 72, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x3dd68c, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }), { order: 8, layer: 1 });

    // --- water: back wall, front wall, animated free surface
    const wGeo = new THREE.CylinderGeometry(BR - 0.02, BR - 0.02, 1, 72, 1, true); wGeo.translate(0, 0.5, 0);
    const waterU = () => ({ uDeep: { value: new THREE.Color(0x0b4a7c) }, uShallow: { value: new THREE.Color(0x3b9fdd) }, uBase: { value: BEAKER_Y }, uTop: { value: BEAKER_Y + 1 },
      uTime: { value: 0 }, uFront: { value: 0 }, uAgit: { value: 0 } });
    this.waterBackMat = new THREE.ShaderMaterial({ uniforms: waterU(), vertexShader: BASIC_VS, fragmentShader: WATER_FS, transparent: true, depthWrite: false, side: THREE.BackSide });
    this.waterFrontMat = new THREE.ShaderMaterial({ uniforms: waterU(), vertexShader: BASIC_VS, fragmentShader: WATER_FS, transparent: true, depthWrite: false, side: THREE.FrontSide });
    this.waterFrontMat.uniforms.uFront.value = 1;
    this.waterBack = add(s, wGeo, this.waterBackMat, { pos: [0, BEAKER_Y, 0], order: 2, layer: 1 });
    this.waterFront = add(s, wGeo, this.waterFrontMat, { pos: [0, BEAKER_Y, 0], order: 6, layer: 1 });
    this.rip = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, -99, 0)); this.ripI = 0; this.lastRipple = -99;
    this.surfMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uAgit: { value: 0 }, uDome: { value: 0 }, uDomeW: { value: 2 }, uRadius: { value: BR - 0.02 }, uRip: { value: this.rip },
        uDeep: { value: new THREE.Color(0x0b4a7c) }, uShallow: { value: new THREE.Color(0x4fb0ea) } },
      vertexShader: SURF_VS, fragmentShader: SURF_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.surface = add(s, new THREE.RingGeometry(0.001, BR - 0.02, 72, 20), this.surfMat, { rot: [-Math.PI / 2, 0, 0], order: 5, layer: 1 });

    // --- copper test heater in its PTFE holder
    const cuTex = canvasTex(512, 512, (g, w) => {
      const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); gr.addColorStop(0, '#d9946a'); gr.addColorStop(1, '#b8703f');
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
      for (let i = 0; i < 260; i++) { g.strokeStyle = `rgba(${Math.random() > 0.5 ? '255,220,190' : '90,40,20'},${0.05 + Math.random() * 0.08})`; g.lineWidth = 1 + Math.random() * 1.5;
        g.beginPath(); g.arc(w / 2, w / 2, Math.random() * w / 2, 0, 7); g.stroke(); }
      for (let i = 0; i < 140; i++) { g.fillStyle = 'rgba(60,25,10,.55)'; g.beginPath(); g.arc(Math.random() * w, Math.random() * w, 1 + Math.random() * 1.6, 0, 7); g.fill(); }
    });
    this.copperTop = std(0xffffff, 0.3, 1, { map: cuTex });
    this.copperSide = std(0xc27a48, 0.32, 1);
    this.copperTop.userData.keep = this.copperSide.userData.keep = true;
    this.holder = add(s, new THREE.CylinderGeometry(1, 1, 1, 48), std(0xf2efe8, 0.62), { recv: true, th: 'holder' });
    this.copper = add(s, new THREE.CylinderGeometry(1, 1, 1, 48), [this.copperSide, this.copperTop, this.copperSide], { cast: true, th: 'copper' });
    this._pickable(this.copper, 'copper');

    // --- vapour film (transition / film boiling) and the convective heat plume
    this.filmMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uAmp: { value: 0.4 }, uOpacity: { value: 0 } },
      vertexShader: FILM_VS, fragmentShader: FILM_FS, transparent: true, depthWrite: false });
    this.film = add(s, new THREE.SphereGeometry(1, 40, 12, 0, Math.PI * 2, 0, Math.PI / 2), this.filmMat, { order: 3, th: 'film' });
    this.plumeMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uStrength: { value: 0 } },
      vertexShader: BASIC_VS, fragmentShader: PLUME_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.plume = add(s, new THREE.CylinderGeometry(0.6, 1, 1, 24, 1, true), this.plumeMat, { order: 3, layer: 1 });
    this.burnGlow = this._glow(0xff8c3a, 6, [0, HEATER_Y + 0.4, 0]);

    // --- heater lead: up the inner wall, over the rim, to the console
    const lead = new THREE.CatmullRomCurve3([[0.9, HEATER_Y - 0.6, -1.2], [BR - 0.7, BEAKER_Y + 0.5, -2.2], [BR - 0.55, BEAKER_Y + BH - 1.5, -2.6],
      [BR + 0.9, PLATE_TOP + BH + 1.3, -2.8], [BR + 3.5, PLATE_TOP + 7, -6.5], [18, 0.6, -10], [25.5, 0.6, -3], [27.9, 3.4, -0.6]].map(p => new THREE.Vector3(...p)));
    add(s, new THREE.TubeGeometry(lead, 120, 0.3, 8), std(0x7a1f1a, 0.5), { cast: true, th: 'lead' });
    this.setHeaterDiameter(0.025);
  }

  // --------------------------------------------------- control console
  _console() {
    const s = this.scene;
    const g = this.consoleG = new THREE.Group(); g.position.set(44, 0, 0); s.add(g);
    const bodyM = std(0x223041, 0.45, 0.3);
    add(g, new THREE.BoxGeometry(32, 15, 20), bodyM, { pos: [0, 7.5, 0], cast: true, recv: true, th: 'console' });
    add(g, new THREE.BoxGeometry(32.4, 1, 20.4), std(0x111a24, 0.5, 0.4), { pos: [0, 0.5, 0] });
    add(g, new THREE.BoxGeometry(32, 13.4, 1), std(0x16212d, 0.5), { pos: [0, 8.2, 10.2], rot: [-0.2, 0, 0], th: 'console' });
    const P = this.panel = new THREE.Group(); P.position.set(0, 8.2, 10.75); P.rotation.x = -0.2; g.add(P);
    this.displays = {};
    [['Ts', -11.4, 'Ts سطح'], ['Tw', -3.8, 'Tw ماء'], ['V', 3.8, 'V جهد'], ['I', 11.4, 'I تيار']].forEach(([k, x, label]) => {
      const tex = canvasTex(256, 128, () => {});
      add(P, new THREE.BoxGeometry(7.3, 3.7, 0.3), std(0x0a0f14, 0.4, 0.3), { pos: [x, 4.1, -0.1] });
      add(P, new THREE.PlaneGeometry(6.8, 3.4), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), { pos: [x, 4.1, 0.07] });
      this.displays[k] = { tex, label, value: null, color: '#38f2a0' };
    });
    const st = canvasTex(1024, 80, () => {});
    add(P, new THREE.BoxGeometry(21, 1.9, 0.2), std(0x0a0f14, 0.4, 0.3), { pos: [0, 0.95, -0.06] });
    add(P, new THREE.PlaneGeometry(20.5, 1.6), new THREE.MeshBasicMaterial({ map: st, toneMapped: false }), { pos: [0, 0.95, 0.06] });
    this.statusDisp = { tex: st, text: null, color: '#38f2a0' };
    const label = (text, w, h, pos) => {
      const t = canvasTex(w * 40, h * 40, (c, cw, ch) => { c.fillStyle = '#16212d'; c.fillRect(0, 0, cw, ch); c.fillStyle = '#9fb7cf'; c.font = `700 ${ch * 0.62}px "Plex Arabic", Tahoma`; c.textAlign = 'center'; c.direction = 'rtl'; c.fillText(text, cw / 2, ch * 0.74); });
      add(P, new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t }), { pos });
    };
    // main power lever
    const sw = this.powerSwitch = new THREE.Group(); sw.position.set(-11.6, -3.0, 0.3); P.add(sw);
    add(sw, new THREE.BoxGeometry(3.4, 4.4, 0.8), std(0x0d131a, 0.5));
    this.lever = add(sw, new THREE.BoxGeometry(1.3, 3, 1.3), std(0xd63031, 0.3, 0, { emissive: 0x000000 }));
    this.lever.geometry.translate(0, 1.4, 0); this.lever.position.z = 0.6; this.lever.rotation.x = 0.6;
    this._pickable(sw, 'power');
    label('تشغيل', 5, 1.3, [-11.6, -5.9, 0.05]);
    // set-point knob with its dial (scale 0–35 V / °C·10 — the lab maps it per mode)
    const dial = canvasTex(256, 256, (c, w) => {
      c.clearRect(0, 0, w, w); c.strokeStyle = '#9fb7cf'; c.fillStyle = '#9fb7cf'; c.lineWidth = 3; c.textAlign = 'center'; c.font = '600 20px "JetBrains Mono", monospace';
      for (let i = 0; i <= 35; i++) { const a = (-135 + i * 270 / 35) * DEG, l = i % 5 ? 8 : 16;
        c.beginPath(); c.moveTo(w / 2 + Math.sin(a) * 118, w / 2 - Math.cos(a) * 118); c.lineTo(w / 2 + Math.sin(a) * (118 - l), w / 2 - Math.cos(a) * (118 - l)); c.stroke();
        if (i % 10 === 0 || i === 35) c.fillText(String(i), w / 2 + Math.sin(a) * 90, w / 2 - Math.cos(a) * 90 + 7); }
      c.direction = 'rtl'; c.font = '700 26px "Plex Arabic", Tahoma'; c.fillText('الضبط', w / 2, w - 22);
    });
    add(P, new THREE.PlaneGeometry(6.6, 6.6), new THREE.MeshBasicMaterial({ map: dial, transparent: true }), { pos: [-3.4, -3.2, 0.05] });
    const kn = this.setKnob = new THREE.Group(); kn.position.set(-3.4, -3.2, 0.6); P.add(kn);
    add(kn, new THREE.CylinderGeometry(1.75, 2.0, 2, 40), std(0x0e1116, 0.35, 0.5), { rot: [Math.PI / 2, 0, 0] });
    add(kn, new THREE.TorusGeometry(1.88, 0.15, 8, 40), std(0xc98a3a, 0.25, 0.9), { pos: [0, 0, 0.6] });
    add(kn, new THREE.BoxGeometry(0.38, 1.6, 0.4), std(0xffffff, 0.4, 0, { emissive: 0x333333 }), { pos: [0, 0.85, 1.05] });
    this._pickable(kn, 'setKnob');
    // LEDs
    this.leds = {};
    [['power', 4.6, 0x22ff88], ['heat', 7.6, 0xffa31a], ['steady', 10.6, 0x2fa8ff], ['alarm', 13.6, 0xff2d2d]].forEach(([k, x, c]) => {
      const m = add(P, new THREE.SphereGeometry(0.55, 14, 10), std(0x222222, 0.4), { pos: [x, -2.4, 0.3] });
      m.userData.on = c; m.userData.noHL = true;
      this.leds[k] = { m, glow: this._glow(c, 2.4, [x, -2.4, 0.75], P) };
    });
    const tag = canvasTex(1040, 72, (c, w, h) => {
      c.fillStyle = '#16212d'; c.fillRect(0, 0, w, h); c.fillStyle = '#9fb7cf'; c.font = '700 34px "Plex Arabic", Tahoma'; c.textAlign = 'center'; c.direction = 'rtl';
      ['طاقة', 'تسخين', 'ثبات', 'إنذار'].forEach((t, i) => c.fillText(t, w * (0.154 + i * 0.2307), 50));
    });
    add(P, new THREE.PlaneGeometry(13, 0.9), new THREE.MeshBasicMaterial({ map: tag }), { pos: [9.1, -4.0, 0.05] });
    // input jacks on the left side (thermocouples + heater lead)
    [[-6, 0x2e86de], [-3.5, 0xe17055], [-0.6, 0x7a1f1a]].forEach(([z, c]) => {
      add(g, new THREE.CylinderGeometry(0.75, 0.75, 0.5, 18), std(0x101820, 0.4, 0.6), { pos: [-16.1, z === -0.6 ? 3.4 : 9, z], rot: [0, 0, Math.PI / 2] });
      add(g, new THREE.TorusGeometry(0.55, 0.16, 8, 20), std(c, 0.4), { pos: [-16.35, z === -0.6 ? 3.4 : 9, z], rot: [0, Math.PI / 2, 0] });
    });
    const brand = canvasTex(512, 64, (c, w) => { c.fillStyle = '#223041'; c.fillRect(0, 0, w, 64); c.fillStyle = '#f5d39a'; c.font = '700 32px "JetBrains Mono", monospace'; c.textAlign = 'center'; c.fillText('BOILING CONTROL UNIT  BCU-1', w / 2, 43); });
    add(g, new THREE.PlaneGeometry(24, 3), new THREE.MeshBasicMaterial({ map: brand }), { pos: [0, 15.02, -1], rot: [-Math.PI / 2, 0, 0] });
    this._pickable(g, 'console');
  }

  // ----------------------------------------------------- thermocouples
  _probes() {
    const s = this.scene, steel = this.steel;
    // retort stand behind-left of the beaker; its arm swings over the beaker only when the probes go in
    const PIV = this.armPivot = new THREE.Vector3(-22, 31, -11);
    add(s, new THREE.BoxGeometry(13, 1.2, 9), std(0x2a2f36, 0.45, 0.5), { pos: [-22, 0.6, -8.2], cast: true, recv: true });
    add(s, new THREE.CylinderGeometry(0.45, 0.45, 40, 12), steel, { pos: [PIV.x, 20, PIV.z], cast: true });
    add(s, new THREE.BoxGeometry(2, 2.2, 2), std(0x2a2f36, 0.4, 0.6), { pos: [PIV.x, PIV.y, PIV.z] });
    const END = new THREE.Vector3(0.5, PIV.y, 0.3), dx = END.x - PIV.x, dz = END.z - PIV.z, L = Math.hypot(dx, dz);
    this.armIn = -Math.atan2(dz, dx); this.armOut = 1.2;
    const arm = this.arm = new THREE.Group(); arm.position.copy(PIV); arm.rotation.y = this.armOut; s.add(arm);
    add(arm, new THREE.CylinderGeometry(0.35, 0.35, L + 1, 10), steel, { pos: [(L + 1) / 2 - 0.5, 0, 0], rot: [0, 0, Math.PI / 2], cast: true });
    const tW = (-4.2 - PIV.x) / dx;                          // where the water probe hangs on the arm
    [tW * L, L].forEach(x => add(arm, new THREE.BoxGeometry(1.3, 1.5, 1.3), std(0x2a2f36, 0.4, 0.6), { pos: [x, 0, 0] }));
    this.probes = {}; this.cables = {};
    const mk = (key, color, rest, place) => {
      const g = new THREE.Group();
      add(g, new THREE.CylinderGeometry(0.2, 0.2, 22, 10), steel, { pos: [0, 11, 0], th: key === 'probeWater' ? 'probeW' : 'probeS' });
      add(g, new THREE.SphereGeometry(0.32, 12, 10), std(0xffd36b, 0.3, 0.8), { pos: [0, 0.2, 0], th: key === 'probeWater' ? 'probeW' : 'probeS' });
      add(g, new THREE.CylinderGeometry(0.75, 0.75, 4.4, 16), std(color, 0.4), { pos: [0, 24.2, 0], cast: true });
      add(g, new THREE.CylinderGeometry(0.95, 0.95, 0.6, 16), std(0x1d232a, 0.4), { pos: [0, 22.2, 0] });
      g.position.set(...rest); s.add(g); this._pickable(g, key);
      this.probes[key] = { g, rest, place, inserted: false, color };
      this._cable(key);
    };
    const zW = PIV.z + tW * dz;
    mk('probeWater', 0x2e86de, [-24.6, 1.2, -6.6], [-4.2, BEAKER_Y + 3.2, zW]);
    mk('probeSurface', 0xe17055, [-19.4, 1.2, -6.6], [END.x, HEATER_Y + 0.13, END.z]);
  }
  _cable(key) {
    const p = this.probes[key], top = p.g.position.clone().add(new THREE.Vector3(0, 26.4, 0));
    const jack = key === 'probeWater' ? new THREE.Vector3(27.6, 9, -6) : new THREE.Vector3(27.6, 9, -3.5);
    const mid = top.clone().lerp(jack, 0.5); mid.y = Math.max(top.y, jack.y) + 4;
    const curve = new THREE.CatmullRomCurve3([top, top.clone().add(new THREE.Vector3(0, 2.5, 0)), mid, jack.clone().add(new THREE.Vector3(-3, 1, 0)), jack]);
    const geo = new THREE.TubeGeometry(curve, 40, 0.16, 6);
    if (this.cables[key]) { this.cables[key].geometry.dispose(); this.cables[key].geometry = geo; }
    else this.cables[key] = add(this.scene, geo, std(p.color, 0.6));
  }
  /** swing the stand's arm over the beaker (on) or park it back (off) */
  _armTo(on, dur = 0.7, done) {
    const from = this.arm.rotation.y, to = on ? this.armIn : this.armOut;
    if (Math.abs(from - to) < 1e-3) { done && done(); return; }
    if (!dur) { this.arm.rotation.y = to; this.markDirty(); done && done(); return; }
    this.tween(dur, k => { this.arm.rotation.y = lerp(from, to, ease(k)); }, done);
  }

  // --------------------------------------------------------- water jug
  _jug() {
    const s = this.scene, g = this.jug = new THREE.Group();
    const jm = new THREE.MeshPhysicalMaterial({ color: 0xe3f4ff, roughness: 0.06, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false });
    const prof = [[0, 0], [5.3, 0], [5.6, 0.5], [5.4, 8], [4.8, 13], [5.1, 15.6], [5.5, 16]].map(([x, y]) => new THREE.Vector2(x, y));
    add(g, new THREE.LatheGeometry(prof, 40), jm, { order: 3 });
    this.jugWater = add(g, new THREE.CylinderGeometry(5.0, 5.2, 1, 36), std(0x3aa0ff, 0.1, 0, { transparent: true, opacity: 0.5 }), { th: 'jugwater' });
    add(g, new THREE.TorusGeometry(3.6, 0.6, 10, 24, Math.PI), std(0x9fb3c8, 0.3), { pos: [-5.3, 8.6, 0], rot: [0, 0, Math.PI / 2] });
    add(g, new THREE.ConeGeometry(1.4, 2.8, 16, 1, true), jm, { pos: [5.9, 15.4, 0], rot: [0, 0, -Math.PI / 2 - 0.5] });
    g.position.set(-44, 0, 14); s.add(g);
    this.jugRest = g.position.clone(); this.setJugLevel(1);
    this._pickable(g, 'jug');
    this.streamMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 } }, vertexShader: BASIC_VS, fragmentShader: STREAM_FS, transparent: true, depthWrite: false });
    const sg = new THREE.CylinderGeometry(0.34, 0.26, 1, 12, 1, true); sg.translate(0, -0.5, 0);
    this.stream = add(s, sg, this.streamMat, { order: 5, layer: 1 }); this.stream.visible = false;
  }

  // ------------------------------------------------------ safety gear
  _safety() {
    const s = this.scene;
    const g = this.goggles = new THREE.Group();
    const lensM = new THREE.MeshPhysicalMaterial({ color: 0x9fe6ff, roughness: 0.05, transparent: true, opacity: 0.5 });
    const frameM = std(0x1e272e, 0.5);
    [-2.6, 2.6].forEach(x => {
      add(g, new THREE.SphereGeometry(2.3, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2.6), lensM, { rot: [Math.PI / 2, 0, 0], scale: [1, 1, 0.6], pos: [x, 0, 0] });
      add(g, new THREE.TorusGeometry(2.3, 0.35, 8, 30), frameM, { pos: [x, 0, 0] });
    });
    add(g, new THREE.TorusGeometry(5.2, 0.4, 6, 40, Math.PI), std(0xf39c12, 0.5), { rot: [0, Math.PI, 0], pos: [0, 0, -0.3] });
    this.gearHome = { goggles: [-17, 1.2, 27.5], gloves: [-31, 0, 29] };
    g.rotation.x = -1.2; g.position.set(...this.gearHome.goggles); s.add(g);
    this._pickable(g, 'goggles');
    const gl = this.gloves = new THREE.Group(), gm = std(0x2d6cdf, 0.7);
    [-3, 3.5].forEach((x, i) => {
      add(gl, new THREE.BoxGeometry(4.2, 1.2, 6), gm, { pos: [x, 0.6, 0], rot: [0, i ? 0.3 : -0.2, 0], cast: true });
      for (let f = 0; f < 4; f++) add(gl, new THREE.CapsuleGeometry(0.45, 2.4, 4, 8), gm, { pos: [x - 1.5 + f, 0.6, -4.2], rot: [Math.PI / 2, 0, i ? 0.3 : -0.2] });
      add(gl, new THREE.CylinderGeometry(2.2, 2.4, 3, 16), std(0x1d4fb0, 0.7), { pos: [x, 1.1, 4.2], rot: [Math.PI / 2, 0, 0] });
    });
    gl.position.set(...this.gearHome.gloves); s.add(gl);
    this._pickable(gl, 'gloves');
  }

  // -------------------------------------------------------------- decor
  _decor() {
    const s = this.scene;
    const cover = canvasTex(256, 352, (g, w, h) => {
      g.fillStyle = '#1e3a8a'; g.fillRect(0, 0, w, h); g.fillStyle = '#c9933f'; g.fillRect(0, 26, w, 6); g.fillRect(0, h - 32, w, 6);
      g.fillStyle = '#e8eefc'; g.font = '700 30px "Reem Kufi", Tahoma'; g.textAlign = 'center'; g.direction = 'rtl'; g.fillText('دفتر المختبر', w / 2, h / 2 - 8);
      g.font = '500 20px "Plex Arabic", Tahoma'; g.fillStyle = '#b9c6ea'; g.fillText('انتقال الحرارة', w / 2, h / 2 + 30);
    });
    const book = new THREE.Group(); book.position.set(22, 0, 27); book.rotation.y = -0.25; s.add(book);
    add(book, new THREE.BoxGeometry(16, 1.6, 22), [std(0x1e3a8a, 0.7), std(0x1e3a8a, 0.7), std(0xffffff, 0.7, 0, { map: cover }), std(0x1e3a8a, 0.7), std(0x1e3a8a, 0.7), std(0x1e3a8a, 0.7)], { pos: [0, 0.8, 0], cast: true });
    add(book, new THREE.BoxGeometry(15.4, 1.2, 21.4), std(0xf6f4ee, 0.8), { pos: [0.3, 0.8, 0] });
    this._pickable(book, 'notebook');
    add(s, new THREE.CylinderGeometry(0.35, 0.35, 13, 10), std(0xc98a3a, 0.3, 0.8), { pos: [33, 0.4, 25], rot: [0, 0.5, Math.PI / 2] });
    // fire extinguisher
    add(s, new THREE.CylinderGeometry(3.2, 3.2, 22, 24), std(0xd63031, 0.35, 0.2), { pos: [96, 11, -38], cast: true });
    add(s, new THREE.CylinderGeometry(1, 1.4, 3, 12), std(0x222222, 0.5), { pos: [96, 23.5, -38] });
    // stopwatch
    add(s, new THREE.CylinderGeometry(3, 3, 1, 32), std(0xdfe6e9, 0.3, 0.6), { pos: [62, 0.5, 22], cast: true });
    add(s, new THREE.CircleGeometry(2.6, 32), new THREE.MeshBasicMaterial({ color: 0xf4f3ee }), { pos: [62, 1.02, 22], rot: [-Math.PI / 2, 0, 0] });
  }

  // ---------------------------------------------- particles & effects
  _effects() {
    const s = this.scene;
    // bubbles
    this.bubbleMat = new THREE.ShaderMaterial({ uniforms: { uTint: { value: new THREE.Color(0x9fd6ff) } }, vertexShader: BUBBLE_VS, fragmentShader: BUBBLE_FS, transparent: true, depthWrite: false });
    const bm = this.bubbleMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), this.bubbleMat, MAXB);
    bm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const c0 = new THREE.Color(1, 1, 1); for (let i = 0; i < MAXB; i++) bm.setColorAt(i, c0);
    bm.instanceColor.setUsage(THREE.DynamicDrawUsage);
    bm.count = 0; bm.frustumCulled = false; bm.renderOrder = 4; bm.userData.th = 'bubble'; s.add(bm);
    const F = () => new Float32Array(MAXB);
    this.B = { n: 0, x: F(), y: F(), z: F(), r: F(), g: F(), vy: F(), ph: F(), life: F(), base: F(), kind: new Uint8Array(MAXB), att: new Uint8Array(MAXB) };
    this._m4 = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._sc = new THREE.Vector3(); this._col = new THREE.Color();
    this._mush = 0; this._filmT = 0; this._bulkAcc = 0; this._steamAcc = 0; this._entrainAcc = 0;

    // steam and droplets (soft point sprites)
    const pts = (n, color, soft) => {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(n * 3).fill(-999), size = new Float32Array(n), alpha = new Float32Array(n);
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
      const mat = new THREE.ShaderMaterial({ uniforms: { uScale: { value: 600 }, uColor: { value: new THREE.Color(color) }, uSoft: { value: soft } },
        vertexShader: PUFF_VS, fragmentShader: PUFF_FS, transparent: true, depthWrite: false });
      const p = new THREE.Points(geo, mat); p.frustumCulled = false; p.renderOrder = 9; p.layers.set(1); s.add(p);
      return { p, mat, pos, size, alpha, n, life: new Float32Array(n).fill(-1), max: new Float32Array(n), vel: new Float32Array(n * 3), s0: new Float32Array(n), cur: 0, alive: 0 };
    };
    this.steam = pts(STEAM_N, 0xffffff, 1.6); this.steamMat = this.steam.mat;
    this.drops = pts(DROP_N, 0xe8f6ff, 0.6); this.dropMat = this.drops.mat;
  }
  _glow(color, size, pos, parent) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.scale.set(size, size, 1); sp.position.set(...pos); sp.layers.set(1); sp.renderOrder = 10;
    (parent || this.scene).add(sp); sp.userData.size = size; return sp;
  }

  // ------------------------------------------------------ thermal view
  _thermalSetup() {
    this.thBase = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 22 }, uRange: { value: new THREE.Vector2(16, 120) }, uMode: { value: 0 }, uTime: { value: 0 },
        uHeat: { value: new THREE.Vector4(0, HEATER_Y, 0, 1.25) }, uTs: { value: 22 }, uTw: { value: 22 }, uPlume: { value: 0 }, uBottom: { value: 0 }, uBase: { value: BEAKER_Y },
        uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3(0, 1, 0) }, uTA: { value: 22 }, uTB: { value: 22 } },
      vertexShader: THERMAL_VS, fragmentShader: THERMAL_FS });
    this.thMats = {};
    // a vertical cut through the water (layer 2: thermal only) so the hot plume above the heater is visible
    this.slice = add(this.scene, new THREE.PlaneGeometry(2 * BR - 0.1, 1), this._thMat('slice'), { layer: 2 });
  }
  _thMat(kind, inst) {
    const key = kind + (inst ? ':i' : '');
    if (!this.thMats[key]) { const m = this.thBase.clone(); m.userData.kind = kind; m.side = kind === 'slice' ? THREE.DoubleSide : THREE.FrontSide; this.thMats[key] = m; }
    return this.thMats[key];
  }
  setThermalView(on) {
    if (on === this.thermalView) return;
    this.thermalView = on;
    this.scene.traverse(o => {
      if (!o.isMesh || o === this.slice || !o.layers.isEnabled(0)) return;
      if (on) { o.userData.mat0 = o.material; o.material = this._thMat(o.userData.th || 'room', o.isInstancedMesh); }
      else if (o.userData.mat0) { o.material = o.userData.mat0; delete o.userData.mat0; }
    });
    if (on) { this.camera.layers.disable(1); this.camera.layers.enable(2); } else { this.camera.layers.enable(1); this.camera.layers.disable(2); }
    const bg = on ? 0x05010a : 0x07121b; this.scene.background.setHex(bg); this.scene.fog.color.setHex(bg);
    this.markDirty();
  }
  _thermalUpdate() {
    const th = this.thermal, Ta = th.Tamb ?? 22, heat = this.coilHeat;
    const lo = Math.min(Ta - 4, 16), hi = clamp(Math.max(th.Ts, th.Tw) + 15, 60, 360);
    this.thermalRange = [lo, hi];
    for (const key in this.thMats) {
      const m = this.thMats[key], u = m.uniforms, kind = m.userData.kind;
      u.uRange.value.set(lo, hi); u.uMode.value = 0; u.uTime.value = this.t;
      switch (kind) {
        case 'plate': u.uT.value = Ta + (380 - Ta) * heat; break;
        case 'stove': u.uT.value = Ta + 22 * heat; break;
        case 'copper': u.uT.value = th.Ts; break;
        case 'holder': u.uT.value = (th.Ts + th.Tw) / 2; break;
        case 'bubble': u.uT.value = Math.max(th.Tw, 99); break;
        case 'film': u.uT.value = (th.Ts + 100) / 2; break;
        case 'console': u.uT.value = Ta + (this.powerOn ? 9 : 0); break;
        case 'lead': u.uT.value = Ta + (th.heaterOn ? 16 : 0); break;
        case 'probeW': case 'probeS': {
          const p = this.probes[kind === 'probeW' ? 'probeWater' : 'probeSurface'], tip = p.g.position;
          u.uMode.value = 2; u.uA.value.copy(tip); u.uB.value.set(tip.x, tip.y + 26, tip.z);
          u.uTA.value = p.inserted ? (kind === 'probeW' ? th.Tw : th.Ts) : Ta; u.uTB.value = Ta + 6; break;
        }
        case 'slice':
          u.uMode.value = 1; u.uTs.value = th.heaterOn ? th.Ts : th.Tw; u.uTw.value = th.Tw; u.uPlume.value = clamp(th.qRatio, 0, 1);
          u.uHeat.value.set(0, HEATER_Y, 0, this.Rcu); u.uBottom.value = heat * Math.max(0, 100 - th.Tw) * 0.12; break;
        default: u.uT.value = Ta;
      }
    }
    const lv = Math.max(this.waterLevel, 0.01);
    this.slice.visible = this.waterLevel > 0.1;
    this.slice.scale.y = lv; this.slice.position.set(0, BEAKER_Y + lv / 2, 0);
    this.slice.rotation.y = Math.atan2(this.camera.position.x, this.camera.position.z);
  }

  // ------------------------------------------------------- picking
  _pickable(obj, name) {
    obj.userData.pick = name;
    // each pickable gets its own copies of shared materials, so highlighting it never lights up its neighbours
    const copies = new Map();
    const own = m => { if (!m.emissive || m.userData.keep) return m; if (!copies.has(m)) copies.set(m, m.clone()); return copies.get(m); };
    obj.traverse(o => {
      if (!o.isMesh || o.userData.pickRoot) return;
      o.userData.pickRoot = obj;
      if (!o.userData.noHL) o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material);
    });
    this.pickables.push(obj);
  }
  _hit(e) {
    const r = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    for (const h of this.raycaster.intersectObjects(this.pickables, true))
      if (h.object.userData.pickRoot && this._visibleChain(h.object)) return h.object.userData.pickRoot;
    return null;
  }
  _visibleChain(o) { for (; o; o = o.parent) if (!o.visible) return false; return true; }
  _bindPointer() {
    const c = this.canvas; let down = null;
    const release = () => { this.controls.enabled = this.mode !== 'paused'; };
    c.addEventListener('pointerdown', e => {
      down = { x: e.clientX, y: e.clientY };
      if (this.mode !== 'lab') return;
      const o = this._hit(e), name = o && o.userData.pick;
      const dial = name && this.dials[name], hold = name && this.holds[name];
      if (dial && dial.enabled()) {
        this.controls.enabled = false; c.setPointerCapture(e.pointerId);
        this._drag = { name, x: e.clientX, y: e.clientY, moved: 0, h: dial }; dial.start && dial.start();
      } else if (hold && hold.enabled()) {
        this.controls.enabled = false; c.setPointerCapture(e.pointerId);
        this._hold = { name, h: hold }; hold.start();
      }
    }, { capture: true });
    c.addEventListener('pointermove', e => {
      if (this._drag) {
        const d = this._drag, dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY; d.moved += Math.abs(dx) + Math.abs(dy);
        d.h.move((dx - dy) / 180); this.markDirty(); return;
      }
      if (this.mode !== 'lab' || e.pointerType !== 'mouse' || e.buttons) return;
      const o = this._hit(e), n = o ? o.userData.pick : null;
      if (n !== this.hoverName) { this.hoverName = n; this.markDirty(); this.onHover && this.onHover(n); }
      c.style.cursor = n ? 'pointer' : 'grab';
    });
    const up = e => {
      if (this._drag) { const d = this._drag; this._drag = null; d.h.end && d.h.end(); release();
        if (d.moved < 8 && e.type === 'pointerup') this.listeners.forEach(fn => fn(d.name)); down = null; return; }
      if (this._hold) { this._hold.h.stop(); this._hold = null; release(); down = null; return; }
      if (!down || e.type !== 'pointerup') { down = null; return; }
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < (e.pointerType === 'touch' ? 12 : 6)) {
        const o = this._hit(e); if (o) this.listeners.forEach(fn => fn(o.userData.pick, o));
      }
      down = null;
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => { if (this.hoverName) { this.hoverName = null; this.onHover && this.onHover(null); } });
  }
  onPick(fn) { this.listeners.push(fn); }
  setDial(name, h) { this.dials[name] = h; }
  setHold(name, h) { this.holds[name] = h; }

  // ------------------------------------------------------- framing
  setFreeRect(r) {
    const f = this.free;
    if (f && r && Math.abs(f.x - r.x) < 2 && Math.abs(f.y - r.y) < 2 && Math.abs(f.w - r.w) < 2 && Math.abs(f.h - r.h) < 2) return;
    this.free = r; this.resize();
    if (this.curShot && !this.userMoved) this.flyTo(this.curShot, 0.7);
  }
  resize() {
    const W = this.canvas.clientWidth || innerWidth, H = this.canvas.clientHeight || innerHeight;
    if (!W || !H) return;
    this.renderer.setSize(W, H, false);
    if (this.useBloom) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(W, H); }
    const fr = this.free && this.free.w > 100 && this.free.h > 80 ? this.free : { x: 0, y: 0, w: W, h: H };
    const cx = fr.x + fr.w / 2, cy = fr.y + fr.h / 2;
    const FW = W + 2 * Math.abs(W / 2 - cx), FH = H + 2 * Math.abs(H / 2 - cy);
    const f = this.focal = (Math.min(fr.w, fr.h) / 2) / Math.tan(this.baseFov * DEG / 2);
    this.camera.fov = 2 * Math.atan((FH / 2) / f) / DEG;
    this.camera.aspect = FW / FH;
    this.camera.setViewOffset(FW, FH, FW / 2 - cx, FH / 2 - cy, W, H);
    this.camera.updateProjectionMatrix();
    const ps = f * this.renderer.getPixelRatio();
    this.steamMat.uniforms.uScale.value = ps; this.dropMat.uniforms.uScale.value = ps;
    this.markDirty();
  }
  _shot(name) {
    const R = this.Rcu, L = Math.max(this.waterLevel, 3), top = BEAKER_Y + L;
    const S = {
      showcase: { c: [6, 13, 1], r: 27, az: 30, el: 19 },
      overview: { c: [2, 14, 2], r: 40, az: 0, el: 22 },
      heater: { c: [0, HEATER_Y + 0.2, 0], r: R * 2.3 + 0.6, az: 4, el: 48 },
      lens: { c: [0, HEATER_Y + R * 0.5, 0], r: R * 1.5, az: 0, el: 14 },
      safety: { c: [-24, 2, 28.5], r: 11.5, az: -4, el: 50 },
      jug: { c: [-21, 13, 7], r: 23, az: -18, el: 22 },
      pour: { c: [-7, 20, 2], r: 14.5, az: -6, el: 12 },
      probes: { c: [-10, 17, -3], r: 22, az: -14, el: 18 },
      console: { c: [44, 8.6, 10], r: 16.8, az: 4, el: 14 },
      stove: { c: [0, 10, 6], r: 15.5, az: 6, el: 18 },
      beaker: { c: [0, (HEATER_Y + top) / 2 + 0.4, 0], r: Math.max((top - HEATER_Y) / 2 + 1.8, 4.3), az: 0, el: 9 },
    };
    return S[name];
  }
  flyTo(name, dur = 1.3) {
    const s = this._shot(name); if (!s) return;
    this.curShot = name; this.userMoved = false;
    const t0 = this.controls.target.clone(), t1 = new THREE.Vector3(...s.c);
    const o0 = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(t0));
    const o1 = new THREE.Spherical(s.r / Math.sin(this.baseFov * DEG / 2), (90 - s.el) * DEG, s.az * DEG);
    let dth = o1.theta - o0.theta; dth = Math.atan2(Math.sin(dth), Math.cos(dth));
    const sp = new THREE.Spherical();
    this._cancel('fly');
    this.tween(dur, k => {
      const e = ease(k);
      sp.set(lerp(o0.radius, o1.radius, e), lerp(o0.phi, o1.phi, e), o0.theta + dth * e);
      this.controls.target.lerpVectors(t0, t1, e);
      this.camera.position.setFromSpherical(sp).add(this.controls.target);
    }, null, 'fly');
  }
  recenter() { if (this.curShot) this.flyTo(this.curShot, 0.9); }
  _clampTarget() { const t = this.controls.target; t.x = clamp(t.x, -90, 90); t.y = clamp(t.y, -5, 60); t.z = clamp(t.z, -40, 40); }
  tween(dur, fn, done, tag) { this.anims.push({ t: 0, dur, fn, done, tag }); this.markDirty(); }
  _cancel(tag) { this.anims = this.anims.filter(a => a.tag !== tag); }
  markDirty(ms = 350) { this._dirtyUntil = Math.max(this._dirtyUntil, performance.now() + ms); }
  shake(amp = 0.6, dur = 1.2) { this._shakeAmp = amp; this._shakeT = dur; this._shakeDur = dur; }

  setMode(m) {
    this.mode = m;
    this.controls.autoRotate = m === 'showcase';
    this.controls.enabled = m !== 'paused';
    if (m === 'showcase') this.flyTo('showcase', 1.8);
    this.markDirty();
  }
  setLens(on, back = true) {
    if (on === this.lens) return;
    this.lens = on; this.slowTarget = on ? 0.07 : 0.35;
    if (on) { this._prevShot = this.curShot; this.flyTo('lens', 1.2); }
    else if (back && this._prevShot) this.flyTo(this._prevShot, 1.1);
  }
  highlight(names = []) { this.highlighted = new Set(names); this.markDirty(); }
  anchor(name) {
    if (name === 'copper') return new THREE.Vector3(0, HEATER_Y + 0.25, 0);
    const o = this.pickables.find(p => p.userData.pick === name);
    if (!o || !this._visibleChain(o)) return null;
    const b = this._box.setFromObject(o), c = b.getCenter(new THREE.Vector3()); c.y = b.max.y; return c;
  }
  worldPos(name) { return this.anchor(name); }
  project(v) {
    const p = v.clone().project(this.camera), r = this.canvas.getBoundingClientRect();
    return { x: (p.x + 1) / 2 * r.width + r.left, y: (1 - p.y) / 2 * r.height + r.top, behind: p.z > 1 || p.z < -1 };
  }

  // ------------------------------------------------------- apparatus API
  setHeaterDiameter(Dm) {
    const R = this.Rcu = clamp(Dm * 50, 0.8, 2), Rh = R + 0.6;
    this.holder.geometry.dispose(); this.holder.geometry = new THREE.CylinderGeometry(Rh, Rh + 0.15, HOLDER_H, 56);
    this.holder.position.set(0, BEAKER_Y + HOLDER_H / 2 - 0.02, 0);
    this.copper.geometry.dispose(); this.copper.geometry = new THREE.CylinderGeometry(R, R, 0.5, 56);
    this.copper.position.set(0, HEATER_Y - 0.24, 0);
    this.film.scale.set(R * 1.08, 0.42, R * 1.08); this.film.position.set(0, HEATER_Y + 0.01, 0);
    this.plume.geometry.dispose(); this.plume.geometry = new THREE.CylinderGeometry(R * 0.55, R, 1, 24, 1, true);
    const sites = []; const n = 72;
    for (let i = 0; i < n; i++) { const rr = Math.sqrt((i + 0.5) / n) * (R - 0.08), a = i * 2.39996 + Math.random() * 0.5; sites.push({ x: Math.cos(a) * rr, z: Math.sin(a) * rr, w: Math.random() * 0.2, rank: Math.random() }); }
    this.sites = sites;
    const sp = this.probes && this.probes.probeSurface; if (sp) { sp.place = [R * 0.6, HEATER_Y + 0.08, 0.3]; if (sp.inserted) this.placeProbe('probeSurface', true); }
    this.markDirty();
  }
  setWaterLevel(cm) {
    this.waterLevel = clamp(cm, 0, BH - 2);
    const h = Math.max(this.waterLevel, 0.001), on = this.waterLevel > 0.05;
    this.waterBack.scale.y = this.waterFront.scale.y = h;
    this.waterBack.visible = this.waterFront.visible = this.surface.visible = on;
    this.surface.position.y = BEAKER_Y + h;
    for (const m of [this.waterBackMat, this.waterFrontMat]) m.uniforms.uTop.value = BEAKER_Y + h;
    this.markDirty();
  }
  showFillBand(target, tol = 0.3) {
    this.fillBand.scale.y = tol * 2; this.fillBand.position.y = BEAKER_Y + (target || 0);
    this.fillBand.material.opacity = target ? 0.32 : 0; this.markDirty();
  }
  setJugLevel(frac) { const f = Math.max(frac, 0.03); this.jugWater.scale.y = 12.5 * f; this.jugWater.position.y = 0.4 + 6.25 * f; this.markDirty(); }
  jugToPour(on, done) {
    const from = this.jug.position.clone(), rz0 = this.jug.rotation.z;
    const to = on ? new THREE.Vector3(-19, PLATE_TOP + BH + 1.5, 2) : this.jugRest.clone(), rz1 = on ? -1.05 : 0;
    this.tween(1.0, k => { const e = ease(k); this.jug.position.lerpVectors(from, to, e); this.jug.position.y += Math.sin(k * Math.PI) * 4; this.jug.rotation.z = lerp(rz0, rz1, e); }, done);
  }
  setPouring(on) { this.pouring = on; this.stream.visible = on; this.markDirty(); }
  insertProbe(key, done) {
    const p = this.probes[key], from = p.g.position.clone(), to = new THREE.Vector3(...p.place);
    const lift = Math.max(from.y, to.y) + 14;
    this._armTo(true, 0.7, () => this.tween(1.6, k => {
      const e = ease(k);
      if (e < 0.35) p.g.position.set(from.x, lerp(from.y, lift, e / 0.35), from.z);
      else if (e < 0.7) { const u = (e - 0.35) / 0.35; p.g.position.set(lerp(from.x, to.x, u), lift, lerp(from.z, to.z, u)); }
      else p.g.position.set(to.x, lerp(lift, to.y, (e - 0.7) / 0.3), to.z);
      this._cable(key);
    }, () => { p.inserted = true; this._cable(key); done && done(); }));
  }
  placeProbe(key, inserted) {
    const p = this.probes[key];
    p.g.position.set(...(inserted ? p.place : p.rest)); p.g.rotation.z = 0; p.inserted = inserted; this._cable(key);
    this._armTo(Object.values(this.probes).some(q => q.inserted), 0);
    this.markDirty();
  }
  wearItem(obj, done) {
    const from = obj.position.clone(), to = this.camera.position.clone().lerp(this.controls.target, 0.12), s0 = obj.scale.clone();
    this.tween(1.0, k => { const e = ease(k); obj.position.lerpVectors(from, to, e); obj.scale.copy(s0).multiplyScalar(1 - 0.65 * e); },
      () => { obj.visible = false; done && done(); });
  }
  resetGear(name, worn = false) {
    const o = this[name]; o.position.set(...this.gearHome[name]); o.scale.set(1, 1, 1); o.visible = !worn; this.markDirty();
  }
  setPower(on) {
    const from = this.lever.rotation.x, to = on ? -0.6 : 0.6;
    this.tween(0.35, k => { this.lever.rotation.x = lerp(from, to, ease(k)); });
    this.powerOn = on; this._led('power', on);
    if (!on) { Object.values(this.displays).forEach(d => { d.value = null; this._drawDisplay(d, true); }); this.setStatus(''); }
    this.markDirty();
  }
  setStove(level) {
    this.stoveLevel = level;
    const from = this.stoveKnob.rotation.z, to = (130 - clamp(level, 0, 1) * 260) * DEG;
    this.tween(0.3, k => { this.stoveKnob.rotation.z = lerp(from, to, ease(k)); });
    this.stoveLed.material.emissive.setHex(level > 0 ? 0xff3300 : 0x000000);
    this.stoveLedGlow.material.opacity = level > 0 ? 0.9 : 0;
  }
  setKnobAngle(frac) { this.setKnob.rotation.z = -clamp(frac, 0, 1) * 4.71 + 2.355; this.markDirty(); }
  _led(k, on) {
    const L = this.leds[k]; L.m.material.emissive.setHex(on ? L.m.userData.on : 0x000000);
    L.m.material.color.setHex(on ? L.m.userData.on : 0x222222); L.glow.material.opacity = on ? 0.85 : 0;
  }
  setLeds(st) { for (const k in st) this._led(k, st[k]); }
  setAlarm(on) { this.alarm = on; if (!on) this.alarmLight.intensity = 0; this._led('alarm', on); this.markDirty(); }
  setDisplays(vals) {
    for (const k in vals) {
      const d = this.displays[k]; if (!d) continue;
      const [v, color] = Array.isArray(vals[k]) ? vals[k] : [vals[k], '#38f2a0'];
      if (!this.powerOn && !this.demo) { if (d.value !== null) { d.value = null; this._drawDisplay(d, true); } continue; }
      if (d.value !== v || d.color !== color) { d.value = v; d.color = color; this._drawDisplay(d, v === ''); }
    }
  }
  _drawDisplay(d, off) {
    const { ctx: g, canvas: c } = d.tex.userData, w = c.width, h = c.height;
    g.fillStyle = '#04080b'; g.fillRect(0, 0, w, h);
    if (!off) {
      g.textAlign = 'right'; g.direction = 'rtl'; g.fillStyle = '#6f8aa3'; g.font = '600 22px "Plex Arabic", Tahoma'; g.fillText(d.label, w - 14, 30);
      g.direction = 'ltr'; g.textAlign = 'center'; g.font = '500 58px "JetBrains Mono", Consolas, monospace';
      g.globalAlpha = 0.07; g.fillStyle = d.color; g.fillText(String(d.value).replace(/[0-9-]/g, '8'), w / 2, 100); g.globalAlpha = 1;
      g.shadowColor = d.color; g.shadowBlur = 18; g.fillStyle = d.color; g.fillText(d.value, w / 2, 100); g.shadowBlur = 0;
    }
    d.tex.needsUpdate = true; this.markDirty();
  }
  setStatus(text, color = '#38f2a0') {
    const s = this.statusDisp; if (s.text === text && s.color === color) return;
    s.text = text; s.color = color;
    const { ctx: g, canvas: c } = s.tex.userData;
    g.fillStyle = '#04080b'; g.fillRect(0, 0, c.width, c.height);
    if (text && (this.powerOn || this.demo)) { g.font = '600 34px "JetBrains Mono", monospace'; g.textAlign = 'center'; g.shadowColor = color; g.shadowBlur = 12; g.fillStyle = color; g.fillText(text, c.width / 2, 45); g.shadowBlur = 0; }
    s.tex.needsUpdate = true; this.markDirty();
  }
  setThermal(th) { Object.assign(this.thermal, th); }
  /** cinematic demo state for the home page */
  showcase(on) {
    this.demo = on;
    if (!on) return;
    this.setHeaterDiameter(0.025);
    this.setWaterLevel(6.6); this.setJugLevel(0.45); this.showFillBand(0);
    this.placeProbe('probeWater', true); this.placeProbe('probeSurface', true);
    this.goggles.visible = this.gloves.visible = true;
    this.powerOn = true; this._led('power', true); this.setStove(0.4); this.setAlarm(false); this.setPouring(false);
    this.jug.position.copy(this.jugRest); this.jug.rotation.z = 0;
    this.highlight([]);
  }
  setDemoDte(v) { this.demoDte = v; this.demoHold = this.t + 7; }

  setQuality(q) {
    const Q = QUALITY[q] || QUALITY.high; this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(q === 'low' && this.software ? 0.6 : Math.min(dpr, Q.pr));
    const type = Q.soft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    const shadowChange = this.renderer.shadowMap.enabled !== Q.shadows || this.renderer.shadowMap.type !== type;
    this.renderer.shadowMap.enabled = Q.shadows; this.key.castShadow = Q.shadows; this.renderer.shadowMap.type = type;
    if (this.key.shadow.mapSize.x !== Q.size) { this.key.shadow.mapSize.set(Q.size, Q.size); if (this.key.shadow.map) { this.key.shadow.map.dispose(); this.key.shadow.map = null; } }
    if (shadowChange) this.scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
    this.useBloom = Q.bloom; this.maxBubbles = Q.bubbles; this.steamCap = Q.steam;
    this._fa = this._fn = 0; this._fCool = 1;
    this.resize(); this.markDirty(800);
  }

  // ------------------------------------------------------- frame loop
  _frame() {
    const now = performance.now();
    let dt = (now - (this._last || now)) / 1000; this._last = now; dt = Math.min(dt, 0.1);
    if (this.mode === 'paused') return;
    this.t += dt;
    for (let i = this.anims.length - 1; i >= 0; i--) {
      const a = this.anims[i]; a.t += dt; const k = Math.min(a.t / a.dur, 1); a.fn(k);
      if (k >= 1) { this.anims.splice(i, 1); a.done && a.done(); }
    }
    this.camera.position.sub(this._shakeOff); this._shakeOff.set(0, 0, 0);
    this.controls.update(dt);
    if (this._shakeT > 0) {
      this._shakeT -= dt; const a = this._shakeAmp * Math.max(this._shakeT / this._shakeDur, 0);
      this._shakeOff.set((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, (Math.random() - 0.5) * a); this.camera.position.add(this._shakeOff);
    }
    if (this.demo) this._demoUpdate(dt);
    this.slowmo += (this.slowTarget - this.slowmo) * Math.min(dt * 3, 1);
    const sim = dt * this.slowmo; this.wt += sim / 0.35;   // wt: "water time", slows down under the lens
    this._updateHeat(dt); this._updateCopper(); this._updateWater(dt); this._updateFilm(dt);
    this._pour(dt, sim); this._emit(sim); this._bubbles(sim); this._steamUpdate(dt); this._dropUpdate(dt);
    this._highlightPulse(); this._clockTick(); this.flare.material.opacity = 0.75 + 0.25 * Math.sin(this.t * 13) * Math.sin(this.t * 7.3);
    this.flare.scale.setScalar(3.2 * (0.9 + 0.15 * Math.sin(this.t * 9.1)));
    if (this.alarm) this.alarmLight.intensity = (Math.sin(this.t * 14) > 0 ? 1 : 0.08) * 500;
    if (this.thermalView) this._thermalUpdate();

    const active = this._isActive(now);
    if (active && this._activeLast) this._fpsMonitor(dt);
    this._activeLast = active;
    if (!active && now - this._lastRender < 110) return;
    this._lastRender = now;
    if (this.useBloom && !this.thermalView) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }
  _isActive(now) {
    return this.anims.length > 0 || this.demo || this._dirtyUntil > now || this.B.n > 0 || this.steam.alive > 0 || this.drops.alive > 0 ||
      this.pouring || this.alarm || this._shakeT > 0 || this.highlighted.size > 0 || this.filmMat.uniforms.uOpacity.value > 0.01 ||
      Math.abs(this.coilHeat - this.stoveLevel) > 0.004 || this.plumeMat.uniforms.uStrength.value > 0.01 || this.wt - this.lastRipple < 2.6 ||
      this.surfMat.uniforms.uAgit.value > 0.002 || this.controls.autoRotate;
  }
  _fpsMonitor(dt) {
    if (document.hidden || this.quality === 'low' || this.lockQuality) return;
    this._fa = (this._fa || 0) + dt; this._fn = (this._fn || 0) + 1;
    if (this._fa < 2.5) return;
    const fps = this._fn / this._fa; this._fa = this._fn = 0;
    if (this._fCool > 0) { this._fCool--; return; }
    if (fps < 24) { const q = this.quality === 'high' ? 'medium' : 'low'; this.setQuality(q); this.onAutoQuality && this.onAutoQuality(q, fps); }
  }
  _demoUpdate(dt) {
    const M = this.demoModel;
    if (this.t > this.demoHold) {
      this.demoPhase = (this.demoPhase + dt / 28) % 1;
      const c = 0.5 - 0.5 * Math.cos(this.demoPhase * 2 * Math.PI);
      this.demoDte = 1.6 + 31 * Math.pow(c, 1.5);
    }
    const dte = this.demoDte, reg = M.regime(dte), q = M.q(dte);
    const film = reg === 'tb' ? clamp(Math.log(dte / M.dteCHF) / Math.log(M.dteLeid / M.dteCHF), 0, 1) : reg === 'fb' ? 1 : 0;
    this.setThermal({ Tw: 100, Ts: 100 + dte, regime: reg, qRatio: q / M.qmax, dte, film, subcool: 0, preheat: 1, bulk: 0.12, heaterOn: true });
    if (this.t - (this._demoTick || -1) > 0.25) {
      this._demoTick = this.t;
      const V = Math.sqrt(q * M.A * 20), I = V / 20;
      this.setDisplays({ Ts: [(100 + dte).toFixed(1), reg === 'fb' ? '#ff5a4f' : '#38f2a0'], Tw: '100.0', V: [V.toFixed(2), '#ffc44d'], I: [I.toFixed(3), '#ffc44d'] });
      this.setStatus({ nc: 'NATURAL CONVECTION', nb: 'NUCLEATE BOILING', tb: 'TRANSITION BOILING', fb: 'FILM BOILING' }[reg] || '', reg === 'fb' || reg === 'tb' ? '#ffb347' : '#38f2a0');
    }
  }
  _updateHeat(dt) {
    this.coilHeat += (this.stoveLevel - this.coilHeat) * Math.min(dt * 0.9, 1);
    const h = this.coilHeat;
    this.hobMat.emissiveIntensity = h * 2.4;
    this.hobMat.emissive.setRGB(1, 0.18 + 0.32 * h, 0.04 + 0.05 * h);
    this.heatLight.intensity = h * 120;
    this.coilGlow.material.opacity = h * 0.55; this.coilGlow.scale.setScalar(26 + 6 * h);
    this.screenLight.intensity = this.powerOn ? 18 : 0;
  }
  _updateCopper() {
    const Ts = this.thermal.Ts;
    if (this._cuT !== undefined && Math.abs(this._cuT - Ts) < 0.5) return;
    this._cuT = Ts;
    // temper colours of oxidising copper as the surface overheats (150 → 330 °C)
    const k = clamp((Ts - 150) / 180, 0, 1), c = this._col;
    if (k < 0.5) c.setHex(0xffffff).lerp(new THREE.Color(0xc8763f), k * 2); else c.setHex(0xc8763f).lerp(new THREE.Color(0x6e5a92), (k - 0.5) * 2);
    this.copperTop.color.copy(c); this.copperSide.color.setHex(0xc27a48).lerp(c.clone().multiply(new THREE.Color(0xc27a48)), k);
    const glow = clamp((Ts - 200) / 150, 0, 1);
    this.copperTop.emissive.setRGB(glow * 0.35, glow * 0.07, 0); this.copperSide.emissive.copy(this.copperTop.emissive);
  }
  _updateWater(dt) {
    const th = this.thermal, t = this.wt;
    for (const m of [this.waterBackMat, this.waterFrontMat]) m.uniforms.uTime.value = t;
    const q = clamp(th.qRatio, 0, 1);
    const agit = { none: 0, nc: 0.004, nb: 0.012 + 0.05 * q, tb: 0.07, fb: 0.045 }[th.regime] || 0;
    const tgt = Math.max(agit, th.preheat * 0.006, th.bulk * 0.03, th.subcool * 0.01);
    const u = this.surfMat.uniforms;
    u.uAgit.value += (tgt - u.uAgit.value) * Math.min(dt * 2, 1);
    const dome = th.regime === 'nb' ? 0.05 + 0.25 * q * q : th.regime === 'tb' ? 0.28 : th.regime === 'fb' ? 0.18 : 0;
    u.uDome.value += (dome * (this.waterLevel > 1 ? 1 : 0) - u.uDome.value) * Math.min(dt * 2.5, 1);
    u.uDomeW.value = 1 + this.Rcu * this.Rcu * 1.6; u.uTime.value = t;
    this.waterFrontMat.uniforms.uAgit.value = this.waterBackMat.uniforms.uAgit.value = u.uAgit.value * 6;
    // convective plume (natural convection, pre-heating)
    this.plumeMat.uniforms.uTime.value = t;
    const ps = this.waterLevel > 1 ? (th.regime === 'nc' ? 0.4 : th.regime === 'none' && th.preheat > 0.2 ? 0.18 : 0) : 0;
    const pu = this.plumeMat.uniforms.uStrength; pu.value += (ps - pu.value) * Math.min(dt * 2, 1);
    const L = Math.max(this.waterLevel - HOLDER_H - 0.2, 0.01);
    this.plume.scale.y = L; this.plume.position.y = HEATER_Y + L / 2; this.plume.visible = pu.value > 0.01;
  }
  _updateFilm(dt) {
    const th = this.thermal, u = this.filmMat.uniforms;
    let op = 0;
    if (th.regime === 'fb') op = 0.85;
    else if (th.regime === 'tb') op = (0.25 + 0.55 * th.film) * (0.6 + 0.4 * Math.sin(this.t * 9) * Math.sin(this.t * 5.3));
    if (this.waterLevel < 1) op = 0;
    u.uOpacity.value += (op - u.uOpacity.value) * Math.min(dt * 5, 1);
    u.uTime.value = this.wt; u.uAmp.value = th.regime === 'fb' ? 0.7 : 0.45;
    this.film.visible = u.uOpacity.value > 0.01;
    this.burnGlow.material.opacity = th.regime === 'fb' ? clamp((th.Ts - 150) / 200, 0, 0.7) : 0;
  }
  _clockTick() {
    const d = new Date(), s = d.getSeconds() + d.getMilliseconds() / 1000, m = d.getMinutes() + s / 60, h = d.getHours() % 12 + m / 60;
    this.hands.s.rotation.z = -s / 60 * Math.PI * 2; this.hands.m.rotation.z = -m / 60 * Math.PI * 2; this.hands.h.rotation.z = -h / 12 * Math.PI * 2;
  }
  _highlightPulse() {
    const pulse = 0.18 + 0.18 * Math.sin(this.t * 5);
    for (const p of this.pickables) {
      const hl = this.highlighted.has(p.userData.pick), hov = this.mode === 'lab' && this.hoverName === p.userData.pick;
      const amt = hl ? pulse + (hov ? 0.2 : 0) : hov ? 0.22 : 0;
      if (amt === 0 && !p.userData.lit) continue;
      p.traverse(o => {
        if (!o.isMesh || o.userData.pickRoot !== p || o.userData.noHL || this.thermalView) return;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (!m.emissive || m === this.copperTop || m === this.copperSide || m === this.hobMat) continue;
          if (amt > 0) { if (m.userData.baseEm === undefined) m.userData.baseEm = m.emissive.getHex(); m.emissive.setRGB(amt * 0.95, amt * 0.62, amt * 0.12); }
          else if (m.userData.baseEm !== undefined) { m.emissive.setHex(m.userData.baseEm); delete m.userData.baseEm; }
        }
      });
      p.userData.lit = amt > 0;
    }
  }

  // ------------------------------------------------------------ pouring
  _pour(dt, sim) {
    if (!this.pouring) return;
    this.streamMat.uniforms.uTime.value = this.t;
    const spout = this.jug.localToWorld(this._v.set(6.6, 16.2, 0)).clone();
    const surf = BEAKER_Y + this.waterLevel, end = new THREE.Vector3(spout.x + 0.6, surf, spout.z);
    const len = Math.max(spout.y - surf, 0.1);
    this.stream.position.copy(spout); this.stream.scale.set(1, len, 1);
    this.stream.rotation.z = Math.atan2(end.x - spout.x, len);
    this._entrainAcc += sim * 60;
    while (this._entrainAcc >= 1) { this._entrainAcc--; if (this.waterLevel > 0.8) this._addBubble(end.x + (Math.random() - .5) * 0.8, Math.max(surf - 0.4 - Math.random() * Math.min(this.waterLevel * 0.6, 3), BEAKER_Y + 0.3), end.z + (Math.random() - .5) * 0.8, 0.05 + Math.random() * 0.1, 4, false); }
    if (this.t - (this._pourRip || 0) > 0.12) { this._pourRip = this.t; this._ripple(end.x, end.z, 0.07); }
    if (Math.random() < dt * 20) this._drop(end.x, surf, end.z, 1);
  }

  // ------------------------------------------------------------ bubbles
  _addBubble(x, y, z, r, kind, attached) {
    const B = this.B; if (B.n >= this.maxBubbles) return -1;
    const i = B.n++;
    B.x[i] = x; B.y[i] = y; B.z[i] = z; B.base[i] = y; B.g[i] = r; B.r[i] = attached ? r * 0.15 : r;
    B.vy[i] = attached ? 0 : 4; B.ph[i] = Math.random() * 6.28; B.life[i] = 0; B.kind[i] = kind; B.att[i] = attached ? 1 : 0;
    return i;
  }
  _emit(sim) {
    const th = this.thermal, B = this.B;
    if (this.waterLevel < HOLDER_H + 0.6 || sim <= 0) return;
    const reg = th.regime, q = clamp(th.qRatio, 0, 1), R = this.Rcu;
    if (reg === 'nb' || reg === 'tb') {
      const frac = reg === 'tb' ? 0.4 * (1 - th.film) + 0.1 : clamp(0.05 + 0.95 * Math.pow(q, 0.7), 0.05, 1);
      const period = reg === 'tb' ? 0.07 : lerp(0.17, 0.035, Math.sqrt(q));
      const Rd = R_DEP * (0.75 + 0.6 * q), merge = reg === 'tb' ? 0.55 : smooth(0.5, 0.95, q);
      for (const s of this.sites) {
        if (s.rank > frac) continue;
        s.w -= sim; if (s.w > 0) continue;
        s.w = period * (0.6 + 0.8 * Math.random());
        const big = Math.random() < merge * 0.32;
        this._addBubble(s.x, HEATER_Y, s.z, big ? Rd * (1.7 + Math.random() * 1.4) : Rd * (0.65 + Math.random() * 0.55), big ? 5 : 0, true);
      }
      if ((reg === 'nb' && q > 0.8) || reg === 'tb') {
        this._mush -= sim;
        if (this._mush <= 0) { this._mush = (reg === 'tb' ? 0.13 : 0.24) * (0.7 + Math.random() * 0.6);
          this._addBubble((Math.random() - .5) * R * 0.5, HEATER_Y, (Math.random() - .5) * R * 0.5, R * (0.42 + 0.22 * Math.random()), 6, true); }
      }
    }
    if (reg === 'fb' || (reg === 'tb' && th.film > 0.45)) {
      this._filmT -= sim;
      if (this._filmT <= 0) { this._filmT = (reg === 'fb' ? 0.16 : 0.24) * (0.7 + Math.random() * 0.6);
        const a = Math.random() * 6.28, rr = R * 0.45 * Math.random(); this._addBubble(Math.cos(a) * rr, HEATER_Y + 0.3, Math.sin(a) * rr, R * (0.3 + 0.2 * Math.random()), 2, true); }
    }
    // stove-driven boiling at the beaker bottom: subcooled (collapsing) and saturated
    const rate = th.subcool > 0 ? 55 * th.subcool : th.bulk > 0 ? 34 * th.bulk : 0;
    this._bulkAcc += rate * sim;
    while (this._bulkAcc >= 1) {
      this._bulkAcc--;
      const a = Math.random() * 6.28, rr = R + 1.6 + Math.random() * (BR - R - 2.2);
      const sub = th.subcool > 0;
      this._addBubble(Math.cos(a) * rr, BEAKER_Y + 0.02, Math.sin(a) * rr, sub ? 0.05 + Math.random() * 0.06 : 0.07 + Math.random() * 0.09, sub ? 1 : 3, true);
    }
  }
  _bubbles(sim) {
    const B = this.B, top = BEAKER_Y + this.waterLevel, Tw = this.thermal.Tw;
    for (let i = 0; i < B.n; i++) {
      B.life[i] += sim;
      const k = B.kind[i];
      if (B.att[i]) {
        B.r[i] += (B.g[i] - B.r[i]) * Math.min(sim * (k === 6 ? 5 : k === 2 ? 7 : 16), 1);
        B.y[i] = B.base[i] + B.r[i] * (k === 6 ? 0.35 : 0.55);
        if (B.r[i] > B.g[i] * 0.94) { B.att[i] = 0; B.vy[i] = 2; }
      } else {
        const vt = k === 6 ? 10 : k === 2 ? 16 : k === 5 ? 18 : 11 + 40 * Math.min(B.r[i], 0.25);
        B.vy[i] += (vt - B.vy[i]) * Math.min(sim * 6, 1);
        B.y[i] += B.vy[i] * sim;
        const wob = k === 0 || k === 3 || k === 4 ? 0.55 : 0.2;
        B.x[i] += Math.sin(B.life[i] * 26 + B.ph[i]) * wob * sim * 4;
        B.z[i] += Math.cos(B.life[i] * 23 + B.ph[i]) * wob * sim * 4;
        if (k === 1 && Tw < 99.6) B.r[i] *= 1 - sim * 5.5;
        else B.r[i] *= 1 + 0.05 * sim;
        const lim = BR - B.r[i] - 0.15, rr = Math.hypot(B.x[i], B.z[i]);
        if (rr > lim) { B.x[i] *= lim / rr; B.z[i] *= lim / rr; }
      }
      if (B.y[i] + B.r[i] * 0.4 > top || B.r[i] < 0.012) {
        if (B.y[i] + B.r[i] * 0.4 > top && k !== 1) this._burst(B.x[i], top, B.z[i], B.r[i], k);
        const j = --B.n;
        B.x[i] = B.x[j]; B.y[i] = B.y[j]; B.z[i] = B.z[j]; B.r[i] = B.r[j]; B.g[i] = B.g[j]; B.vy[i] = B.vy[j]; B.ph[i] = B.ph[j];
        B.life[i] = B.life[j]; B.base[i] = B.base[j]; B.kind[i] = B.kind[j]; B.att[i] = B.att[j];
        i--; continue;
      }
    }
    const m = this.bubbleMesh, c = this._col;
    for (let i = 0; i < B.n; i++) {
      const r = B.r[i], k = B.kind[i];
      let sy = B.att[i] ? 0.78 : r > 0.25 ? 0.72 : r > 0.15 ? 0.86 : 1;
      if (k === 6) sy = B.att[i] ? 0.5 : 0.58; else if (k === 5 && !B.att[i]) sy = 1.3;
      this._v.set(B.x[i], B.y[i], B.z[i]); this._sc.set(r, r * sy, r);
      this._m4.compose(this._v, this._q, this._sc); m.setMatrixAt(i, this._m4);
      c.setRGB(Math.min(1, B.life[i] * 25), k === 6 ? 1.08 : 1, 1); m.setColorAt(i, c);
    }
    m.count = B.n; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
  _burst(x, y, z, r, kind) {
    if (r > 0.08 || Math.random() < 0.25) this._ripple(x, z, Math.min(0.04 + r * 0.32, 0.26));
    if (Math.random() < 0.15 + r * 1.5) this._puff(x, y + 0.1, z, 0.6 + r * 2);
    if (r > 0.28) { const n = 2 + (r * 6 | 0); for (let i = 0; i < n; i++) this._drop(x, y, z, 1 + r * 2); }
    if (this.onBurst) this.onBurst(r, kind);
  }
  _ripple(x, z, amp) {
    const v = this.rip[this.ripI++ % RIPPLES]; v.set(x, -z, this.wt, amp); this.lastRipple = this.wt;
  }

  // ------------------------------------------------- steam & droplets
  _puff(x, y, z, k = 1) {
    const S = this.steam; if (S.alive >= this.steamCap) return;
    for (let n = 0; n < S.n; n++) {
      const i = S.cur = (S.cur + 1) % S.n;
      if (S.life[i] >= 0) continue;
      S.life[i] = 0; S.max[i] = 2.4 + Math.random() * 1.6; S.s0[i] = (1.1 + Math.random() * 1.3) * k;
      S.pos[i * 3] = x; S.pos[i * 3 + 1] = y; S.pos[i * 3 + 2] = z;
      S.vel[i * 3] = (Math.random() - .5) * 0.8; S.vel[i * 3 + 1] = 3.2 + Math.random() * 2.6; S.vel[i * 3 + 2] = (Math.random() - .5) * 0.8;
      S.alive++; return;
    }
  }
  _steamUpdate(dt) {
    const th = this.thermal, S = this.steam;
    if (this.waterLevel > 1) {
      const vap = { nb: 0.25 + 1.6 * clamp(th.qRatio, 0, 1), tb: 1.8, fb: 1.5 }[th.regime] || 0;
      const hot = th.Tw > 92 ? smooth(92, 100, th.Tw) * (0.25 + th.bulk * 1.2) : 0;
      this._steamAcc += (vap * 8 + hot * 7) * dt;
      while (this._steamAcc >= 1) { this._steamAcc--; const a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * (vap > hot ? this.Rcu * 2.2 : BR * 0.85); this._puff(Math.cos(a) * rr, BEAKER_Y + this.waterLevel + 0.15, Math.sin(a) * rr, 1); }
    }
    if (!S.alive) return;
    for (let i = 0; i < S.n; i++) {
      if (S.life[i] < 0) continue;
      S.life[i] += dt;
      const L = S.life[i], k = L / S.max[i];
      if (k >= 1) { S.life[i] = -1; S.alpha[i] = 0; S.pos[i * 3 + 1] = -999; S.alive--; continue; }
      S.vel[i * 3] += Math.sin(L * 1.7 + i) * dt * 0.9; S.vel[i * 3 + 2] += Math.cos(L * 1.3 + i * 0.7) * dt * 0.9;
      S.pos[i * 3] += S.vel[i * 3] * dt; S.pos[i * 3 + 1] += S.vel[i * 3 + 1] * dt; S.pos[i * 3 + 2] += S.vel[i * 3 + 2] * dt;
      S.size[i] = S.s0[i] * (1 + L * 1.5);
      S.alpha[i] = smooth(0, 0.35, L) * Math.pow(1 - k, 1.6) * 0.3;
    }
    const g = S.p.geometry; g.attributes.position.needsUpdate = g.attributes.aSize.needsUpdate = g.attributes.aAlpha.needsUpdate = true;
  }
  _drop(x, y, z, k = 1) {
    const D = this.drops; if (D.alive >= D.n) return;
    for (let n = 0; n < D.n; n++) {
      const i = D.cur = (D.cur + 1) % D.n;
      if (D.life[i] >= 0) continue;
      D.life[i] = 0; D.max[i] = 0.5 + Math.random() * 0.4; D.s0[i] = 0.07 + Math.random() * 0.07;
      D.pos[i * 3] = x; D.pos[i * 3 + 1] = y; D.pos[i * 3 + 2] = z;
      const a = Math.random() * 6.28, sp = (0.6 + Math.random()) * 3 * k;
      D.vel[i * 3] = Math.cos(a) * sp * 0.4; D.vel[i * 3 + 1] = sp * 1.4; D.vel[i * 3 + 2] = Math.sin(a) * sp * 0.4;
      D.alive++; return;
    }
  }
  _dropUpdate(dt) {
    const D = this.drops; if (!D.alive) return;
    const surf = BEAKER_Y + this.waterLevel;
    for (let i = 0; i < D.n; i++) {
      if (D.life[i] < 0) continue;
      D.life[i] += dt; D.vel[i * 3 + 1] -= 98 * dt * 0.35;
      D.pos[i * 3] += D.vel[i * 3] * dt; D.pos[i * 3 + 1] += D.vel[i * 3 + 1] * dt; D.pos[i * 3 + 2] += D.vel[i * 3 + 2] * dt;
      if (D.life[i] > D.max[i] || (D.vel[i * 3 + 1] < 0 && D.pos[i * 3 + 1] < surf)) { D.life[i] = -1; D.alpha[i] = 0; D.pos[i * 3 + 1] = -999; D.alive--; continue; }
      D.size[i] = D.s0[i]; D.alpha[i] = 0.85;
    }
    const g = D.p.geometry; g.attributes.position.needsUpdate = g.attributes.aSize.needsUpdate = g.attributes.aAlpha.needsUpdate = true;
  }
}
