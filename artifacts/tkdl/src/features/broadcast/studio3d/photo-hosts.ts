/**
 * TKDL LIVE — Chalky and Ton (Graeme, 1 Jan 2027: keep the original hosts, "better and not as 2d looking").
 *
 * They are still the commissioned photographs, but no longer flat cards. Each portrait has three files:
 *   <state>.webp      the photo, sharpened to twice its old size
 *   <state>.map.webp  how far each part stands out towards the camera (red), what moves with the head (green), hands (blue)
 *   <state>.nrm.webp  which way each part faces, so the studio lights fall across it
 * The photo is laid over a fine mesh pushed out by that depth, so the camera sees a nose, shoulders and hands with
 * real shape, the head turns as a solid thing, and the studio's pink and gold catch the edges. The eyes and lips are
 * moved inside the photo itself: blinking, brows, and a mouth that follows the line being read (lip-sync.ts).
 */
import * as THREE from "three";
import type { PresenterState } from "../presenters/presenter-config";
import { FACE_MAPS, type FaceMap } from "./face-maps";
import { mouthBeats, type Beat, type Mouth } from "./lip-sync";

export type HostSide = "left" | "right";
export const HOST_H = 1.56; // the portrait's full height in the studio, in metres-ish
const WHITE = new THREE.Color("#ffe9dc"), ASPECT = 0.75, DEPTH = (140 / 640) * HOST_H; // the depth map's full range, in the same units

const VERT = `
  uniform sampler2D uMap; uniform vec2 uNeck; uniform vec3 uHead; uniform float uBreath, uSway, uLean, uBob; uniform vec2 uHands;
  varying vec2 vUv; varying vec3 vHeadRot; varying vec3 vWorld;
  mat3 rotY(float a){ float c=cos(a), s=sin(a); return mat3(c,0.,-s, 0.,1.,0., s,0.,c); }
  mat3 rotX(float a){ float c=cos(a), s=sin(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }
  mat3 rotZ(float a){ float c=cos(a), s=sin(a); return mat3(c,s,0., -s,c,0., 0.,0.,1.); }
  void main(){
    vUv = uv; const float H = ${HOST_H.toFixed(3)}; const float D = ${DEPTH.toFixed(4)};
    vec3 m = texture2D(uMap, uv).rgb; vec3 p = position; p.z = m.r * D;
    float torso = smoothstep(0.1, 0.5, uv.y) * (1.0 - m.g);
    // breathing lifts and fills the chest rather than stretching the picture
    p.z += uBreath * 0.012 * torso; p.y += uBreath * 0.006 * smoothstep(0.1, 0.55, uv.y); p.x *= 1.0 + uBreath * 0.004 * torso;
    // the head is solid: it turns, nods and tilts about the neck in three dimensions
    vec3 pivot = vec3((uNeck.x - ${(ASPECT / 2).toFixed(4)}) * H, (uNeck.y - 0.5) * H, D * 0.24);
    vec3 a = uHead * m.g; vHeadRot = a;
    p = rotY(a.x) * rotX(a.y) * rotZ(a.z) * (p - pivot) + pivot;
    // hands drift a little as he talks; the whole body sways and leans from the seat
    p.xy += uHands * m.b * H; p.z += m.b * uHands.y * 0.6;
    float up = uv.y; p.x += uSway * up * up * H; p.z += uLean * up * up; p.y += uBob * up;
    vec4 w = modelMatrix * vec4(p, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const FRAG = `
  uniform sampler2D uPhoto, uNrm; uniform float uAlpha, uBlink, uBrow, uJaw, uPinch, uFlicker; uniform vec3 uRimL, uRimR;
  uniform vec4 uEyeA, uEyeB; uniform vec2 uLidA, uLidB; uniform vec4 uMouth; uniform vec4 uLip, uTop; uniform float uLip0, uTop0; uniform vec2 uGap;
  varying vec2 vUv; varying vec3 vHeadRot; varying vec3 vWorld;
  // All face work is in "frame heights", so a pixel is square.
  vec2 into(vec2 p, vec4 f){ vec2 d = p - f.xy; float c = cos(f.w), s = sin(f.w); return vec2(c*d.x + s*d.y, -s*d.x + c*d.y); }
  vec2 outof(vec2 q, vec4 f){ float c = cos(f.w), s = sin(f.w); return f.xy + vec2(c*q.x - s*q.y, s*q.x + c*q.y); }
  // Draw the upper lid down over the eye by stretching the lid's own skin, with a lash line along its edge.
  vec2 lid(vec2 p, vec4 f, vec2 h, float c, inout float shade){
    vec2 q = into(p, f); float t = q.x / (f.z * 1.16); if (abs(t) >= 1.0) return p;
    float prof = sqrt(1.0 - t*t), top = h.x * prof * 1.08, bot = -h.y * prof, edge = mix(top, bot, c), band = f.z * 0.55;
    if (q.y > edge && q.y < top + band) {
      float k = (top + band - q.y) / (top + band - edge); q.y = top + band - k * band;
      shade *= 1.0 - 0.10 * c * smoothstep(0.35, 1.0, k); return outof(q, f);
    }
    return p;
  }
  float lash(vec2 p, vec4 f, vec2 h, float c){
    vec2 q = into(p, f); float t = q.x / (f.z * 1.16); if (abs(t) >= 1.0) return 0.0;
    float prof = sqrt(1.0 - t*t), edge = mix(h.x * prof * 1.08, -h.y * prof, c); return c * (1.0 - smoothstep(0.0, f.z * 0.15, abs(q.y - edge))) * smoothstep(0.0, 0.35, prof);
  }
  void main(){
    vec2 p = vec2(vUv.x * ${ASPECT.toFixed(2)}, vUv.y); float shade = 1.0, inside = 0.0, depthIn = 0.0;
    // ── Mouth: the lower lip and jaw drop away from the lip's own edge, easing out by the chin. The upper lip and
    // teeth stay put; the gap is the dark of the mouth, blended in softly along both edges so nothing looks cut. ──
    vec2 q = into(p, uMouth); float t = q.x / uMouth.z, tc = clamp(t, -1.1, 1.1);
    float line = (((uLip.x * tc + uLip.y) * tc + uLip.z) * tc + uLip.w) * tc + uLip0;
    float below = line - q.y, reach = uGap.y * 1.45, soft = max(fwidth(below), 0.0011);
    float wide = mix(0.98, 2.1, smoothstep(0.0, uGap.y, max(below, 0.0))), prof = pow(max(0.0, 1.0 - (t*t) / (wide*wide)), 0.9), j = uJaw * prof;
    float lower = smoothstep(j - soft, j + soft, below), open = smoothstep(0.0, soft * 2.0, j); // j < 0: the lip rises to close the mouth
    if (below > j - soft && below < reach + uJaw) { // invert y' = s + j*fall(s)
      float src = max(below - j, 0.0); for (int i = 0; i < 4; i++) { float fall = 1.0 - smoothstep(uGap.y * 0.35, reach, src); src = max(below - j * fall, 0.0); }
      q.y = line - src;
    }
    float roof = (((uTop.x * tc + uTop.y) * tc + uTop.z) * tc + uTop.w) * tc + uTop0, under = roof - into(p, uMouth).y; // the whole space under the upper teeth is one dark opening
    inside = smoothstep(-soft, soft, under) * (1.0 - lower) * open * (1.0 - smoothstep(0.96, 1.06, abs(t))); depthIn = clamp(under / max(j + roof - line, 1e-5), 0.0, 1.0);
    float near = exp(-dot(q, q) / (uMouth.z * uMouth.z * 1.6)); q.x *= 1.0 + uPinch * near; // rounder for "oh" and "oo", wider for "ee"
    p = outof(q, uMouth);
    // ── Brows, then lids ──
    for (int i = 0; i < 2; i++) { vec4 e = i == 0 ? uEyeA : uEyeB; vec2 d = p - e.xy - vec2(0.0, e.z * 1.15); p.y -= uBrow * exp(-dot(d, d) / (e.z * e.z * 1.5)); }
    vec2 before = p; p = lid(p, uEyeA, uLidA, uBlink, shade); p = lid(p, uEyeB, uLidB, uBlink, shade);
    float lashes = max(lash(before, uEyeA, uLidA, uBlink), lash(before, uEyeB, uLidB, uBlink));
    vec2 uvp = vec2(p.x / ${ASPECT.toFixed(2)}, p.y);
    vec4 c = texture2D(uPhoto, uvp); if (c.a * uAlpha < 0.01) discard;
    vec3 col = c.rgb * shade * (1.0 - 0.55 * lashes);
    // Inside the mouth: near black under the teeth, a little warmth from the tongue lower down.
    vec3 dark = mix(vec3(0.030, 0.008, 0.009), vec3(0.120, 0.030, 0.030), smoothstep(0.35, 1.0, depthIn) * (1.0 - t * t * 0.8));
    col *= 1.0 - 0.22 * open * smoothstep(j + 0.006, j, below) * step(j, below); // the lip's own edge turns away from the light
    col = mix(col, dark, inside);
    vec2 gp = floor(uvp * vec2(960.0, 1280.0)); float grain = fract(sin(dot(gp, vec2(12.9898, 78.233))) * 43758.5453) + fract(sin(dot(gp, vec2(39.346, 11.135))) * 24634.6345) - 1.0;
    col *= 1.0 + 0.055 * grain * (1.0 - inside);
    // ── Studio light: the photo was lit flat from the front, so shape it with where the lights really are ──
    vec3 n3 = texture2D(uNrm, vUv).rgb; vec2 nxy = n3.xy * 2.0 - 1.0; vec3 n = vec3(nxy, sqrt(max(0.05, 1.0 - dot(nxy, nxy))));
    n.x += vHeadRot.x * 1.1; n.y -= vHeadRot.y * 1.1; n = normalize(n);
    vec3 key = normalize(vec3(-0.55, 0.62, 0.72)), fillD = normalize(vec3(0.8, 0.1, 0.65));
    float lit = 0.46 + 0.50 * max(0.0, dot(n, key)) + 0.10 * max(0.0, dot(n, fillD));
    col *= lit;
    col = mix(vec3(dot(col, vec3(0.3, 0.59, 0.11))), col, 0.90);
    float edge = pow(1.0 - n.z, 3.0), solid = smoothstep(0.35, 0.98, c.a) * (1.0 - inside);
    col += solid * edge * uFlicker * (uRimL * smoothstep(0.05, 0.85, -n.x) + uRimR * smoothstep(0.05, 0.85, n.x) + 0.10 * vec3(1.0, 0.95, 0.88) * smoothstep(0.3, 0.9, n.y));
    col *= mix(0.72, 1.0, smoothstep(0.02, 0.26, vUv.y)); // falls off towards the desk
    gl_FragColor = vec4(col, smoothstep(0.02, 0.98, c.a) * uAlpha);
  }`;

/** How far the jaw drops (0..1) and how the lips round (+) or widen (−) for each sound. */
const SHAPES: Record<Mouth, [jaw: number, pinch: number]> = { PP: [0, 0], FF: [0.06, 0], aa: [0.9, 0], E: [0.6, -0.03], I: [0.38, -0.05], O: [0.72, 0.09], U: [0.36, 0.12] };

type Layer = { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; src: string; ready: boolean };
type Person = {
  side: HostSide; group: THREE.Group; layers: [Layer, Layer]; top: 0 | 1; want: string; fadeT0: number; fading: boolean;
  seed: number; talk: number; listen: number; beats: Beat[]; t0: number; end: number; jaw: number; jawTo: number; shut: number; pinch: number; pinchTo: number; brow: number;
  blinkAt: number; nodT0: number; nodAmp: number; nodAt: number; head: THREE.Vector3; aim: THREE.Vector3; aimTo: THREE.Vector3; aimAt: number; shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
};
type Tex = { photo: THREE.Texture; map: THREE.Texture; nrm: THREE.Texture };
export type PhotoHosts = ReturnType<typeof buildPhotoHosts>;

/** The portrait to talk from. Nobody speaks through a fixed grin or closed lips, so those expressions borrow a photo taken mid-sentence. */
export const talkingPose = (who: "A" | "B", state: PresenterState): PresenterState =>
  state === "amused" || state === "neutral" || state === "listening" ? "speaking" : state === "confident" && who === "A" ? "explaining" : state;

const stateOf = (src: string): PresenterState => (/([a-z]+)\.webp/.exec(src)?.[1] ?? "neutral") as PresenterState;
const whoOf = (src: string): "chalky" | "ton" => (src.includes("/ton/") ? "ton" : "chalky");

export function buildPhotoHosts(scene: THREE.Scene, opts: { deskY: number; clock: () => number; anisotropy: number; still: boolean; onReady?: () => void }) {
  const loader = new THREE.TextureLoader(), cache = new Map<string, Promise<Tex>>();
  const load = (src: string) => {
    let hit = cache.get(src);
    if (!hit) {
      const one = (u: string, colour: boolean) => loader.loadAsync(u).then(t => { if (colour) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = opts.anisotropy; } else { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; } return t; });
      hit = Promise.all([one(src, true), one(src.replace(".webp", ".map.webp"), false), one(src.replace(".webp", ".nrm.webp"), false)]).then(([photo, map, nrm]) => ({ photo, map, nrm }));
      hit.catch(() => cache.delete(src)); cache.set(src, hit);
    }
    return hit;
  };
  const v = (a: number[], i: number, j: number, k = 0, l = 0) => new THREE.Vector4(a[i], a[j], a[k], a[l]);
  const layer = (order: number): Layer => {
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, uniforms: {
      uPhoto: { value: null }, uMap: { value: null }, uNrm: { value: null }, uAlpha: { value: 0 }, uNeck: { value: new THREE.Vector2(0.375, 0.5) }, uHead: { value: new THREE.Vector3() },
      uBreath: { value: 0 }, uSway: { value: 0 }, uLean: { value: 0 }, uBob: { value: 0 }, uHands: { value: new THREE.Vector2() }, uBlink: { value: 0 }, uBrow: { value: 0 }, uJaw: { value: 0 }, uPinch: { value: 0 }, uFlicker: { value: 1 },
      uRimL: { value: new THREE.Color() }, uRimR: { value: new THREE.Color() }, uEyeA: { value: new THREE.Vector4() }, uEyeB: { value: new THREE.Vector4() }, uLidA: { value: new THREE.Vector2() }, uLidB: { value: new THREE.Vector2() },
      uMouth: { value: new THREE.Vector4(0, 0, 1, 0) }, uLip: { value: new THREE.Vector4() }, uLip0: { value: 0 }, uTop: { value: new THREE.Vector4() }, uTop0: { value: 0 }, uGap: { value: new THREE.Vector2(0, 0.06) } } });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(HOST_H * ASPECT, HOST_H, 90, 120), mat); mesh.renderOrder = order; mesh.visible = false; mesh.frustumCulled = false;
    return { mesh, src: "", ready: false };
  };
  const shadowMat = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: {}, vertexShader: "varying vec2 vUv; varying vec2 vXZ; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vXZ = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: "varying vec2 vUv; varying vec2 vXZ; void main(){ float r = length(vXZ - vec2(0.0, -3.3)); if (r < 2.69 || r > 3.58) discard; vec2 d = (vUv - vec2(0.5, 0.5)) * 2.0; float a = smoothstep(1.0, 0.1, length(d)); gl_FragColor = vec4(0.02, 0.005, 0.02, a * 0.8); }" });

  const make = (side: HostSide): Person => {
    const s = side === "left" ? -1 : 1, group = new THREE.Group(), now = opts.clock(), layers: [Layer, Layer] = [layer(5), layer(6)];
    group.position.set(s * 0.74, opts.deskY - 0.05 + HOST_H * 0.5 - HOST_H * 0.075, -0.62); group.rotation.y = -s * 0.1;
    layers.forEach(l => group.add(l.mesh)); scene.add(group);
    // Arms resting on a desk leave a soft shadow on it; without one he looks pasted in.
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(HOST_H * 0.95, 0.72), shadowMat()); shadow.rotation.x = -Math.PI / 2; shadow.position.set(s * 0.74, opts.deskY + 0.006, -0.30); shadow.renderOrder = 4; scene.add(shadow);
    return { side, group, layers, top: 0, want: "", fadeT0: 0, fading: false, seed: side === "left" ? 0.3 : 2.1, talk: 0, listen: 0, beats: [], t0: 0, end: 0, jaw: 0, jawTo: 0, shut: 0, pinch: 0, pinchTo: 0, brow: 0,
      blinkAt: now + (side === "left" ? 900 : 2100), nodT0: -1e9, nodAmp: 0, nodAt: now + 2500, head: new THREE.Vector3(), aim: new THREE.Vector3(), aimTo: new THREE.Vector3(), aimAt: 0, shadow };
  };
  const people: Record<HostSide, Person> = { left: make("left"), right: make("right") };

  const dress = (l: Layer, src: string, t: Tex) => {
    const u = l.mesh.material.uniforms, f: FaceMap = FACE_MAPS[whoOf(src)][stateOf(src)] ?? FACE_MAPS[whoOf(src)].neutral, [a, b] = f.eyes, m = f.mouth;
    u.uPhoto.value = t.photo; u.uMap.value = t.map; u.uNrm.value = t.nrm; u.uNeck.value.fromArray(f.neck);
    u.uEyeA.value = v(a, 0, 1, 2, 3); u.uEyeB.value = v(b, 0, 1, 2, 3); u.uLidA.value.set(a[4], a[5]); u.uLidB.value.set(b[4], b[5]);
    u.uMouth.value = v(m, 0, 1, 2, 3); u.uLip.value.fromArray(f.lip); u.uLip0.value = f.lip[4]; u.uTop.value.fromArray(f.top); u.uTop0.value = f.top[4]; u.uGap.value.set(m[4], m[5]);
    l.src = src; l.ready = true; l.mesh.visible = true;
  };
  const setPose = (side: HostSide, src: string, instant: boolean) => {
    const p = people[side]; if (p.want === src) return; p.want = src;
    void load(src).then(t => {
      if (p.want !== src) return;
      const cur = p.layers[p.top], next = (p.top === 0 ? 1 : 0) as 0 | 1;
      if (!cur.ready || instant) { dress(cur, src, t); cur.mesh.material.uniforms.uAlpha.value = 1; p.layers[next].mesh.visible = false; p.fading = false; if (people.left.layers[people.left.top].ready && people.right.layers[people.right.top].ready) opts.onReady?.(); return; }
      const nl = p.layers[next]; dress(nl, src, t); nl.mesh.material.uniforms.uAlpha.value = 0; nl.mesh.renderOrder = 6; cur.mesh.renderOrder = 5; p.top = next; p.fadeT0 = opts.clock() + 60; p.blinkAt = opts.clock(); p.fading = true;
    }).catch(() => undefined);
  };

  const update = (dt: number, now: number, speaker: HostSide | null, rim: { a: THREE.Color; b: THREE.Color }) => {
    const t = now / 1000;
    for (const side of ["left", "right"] as const) {
      const p = people[side], s = side === "left" ? 1 : -1, k = (secs: number) => 1 - Math.exp(-dt / secs), ease = (c: number, g: number, secs: number) => c + (g - c) * k(secs);
      const speaking = speaker === side, lips = speaking && now < p.end, still = opts.still ? 0 : 1;
      p.talk = ease(p.talk, lips ? 1 : 0, 0.45); p.listen = ease(p.listen, speaker !== null && !speaking ? 1 : 0, 0.7);
      if (p.fading) { // a slow dissolve shows two faces at once, so the change is over in a few frames, inside a blink
        const f = (now - p.fadeT0) / 70, nl = p.layers[p.top], ol = p.layers[p.top === 0 ? 1 : 0];
        nl.mesh.material.uniforms.uAlpha.value = Math.min(1, Math.max(0, f)); ol.mesh.material.uniforms.uAlpha.value = Math.min(1, Math.max(0, 1.6 - f));
        if (f >= 1.6) { ol.mesh.visible = false; p.fading = false; }
      }
      // ── Lips ──
      const beat = lips ? p.beats.find(b => now - p.t0 >= b.from && now - p.t0 < b.to) : undefined, [jaw, pinch] = beat?.mouth ? SHAPES[beat.mouth] : [0, 0];
      // Two soft steps, so the jaw has weight: it gathers speed and settles instead of snapping between shapes.
      p.jawTo = ease(p.jawTo, jaw * (beat?.stress ? 1 : 0.62), 0.055); p.jaw = ease(p.jaw, p.jawTo, 0.06); p.shut = ease(p.shut, beat?.mouth === "PP" ? 1 : beat?.mouth === "FF" ? 0.7 : 0, 0.05); p.pinchTo = ease(p.pinchTo, pinch, 0.08); p.pinch = ease(p.pinch, p.pinchTo, 0.08); p.brow = ease(p.brow, beat?.stress ? 1 : 0, beat?.stress ? 0.16 : 0.4);
      // ── Blink: quick down, slower up, now and then twice ──
      const bt = now - p.blinkAt; let lid = 0;
      if (bt >= 0) { lid = bt < 70 ? bt / 70 : bt < 105 ? 1 : 1 - (bt - 105) / 130; if (bt > 235) { lid = 0; p.blinkAt = now + (Math.random() < 0.14 ? 120 : 1800 + Math.random() * 3600); } }
      // ── Head: picks a new place to rest every second or two, plays to camera when talking, turns in to listen ──
      if (now > p.aimAt) {
        const a = p.talk > 0.5 ? 1 : 0.55;
        p.aim.set((Math.random() - 0.5) * 0.20 * a + p.listen * s * 0.10, (Math.random() - 0.5) * 0.07 * a, (Math.random() - 0.5) * 0.06 * a + (p.talk > 0.5 ? (Math.random() - 0.5) * 0.03 : 0));
        p.aimAt = now + (p.talk > 0.5 ? 1500 + Math.random() * 1900 : 2600 + Math.random() * 3200);
      }
      p.aimTo.lerp(p.aim, k(0.3)); p.head.lerp(p.aimTo, k(p.talk > 0.5 ? 0.3 : 0.5));
      if (now > p.nodAt) { p.nodT0 = now; p.nodAmp = lips ? 0.022 + Math.random() * 0.026 : p.listen > 0.5 ? 0.05 + Math.random() * 0.03 : 0; p.nodAt = now + (lips ? 2300 + Math.random() * 2200 : 3000 + Math.random() * 3200); }
      const nk = Math.min(1, Math.max(0, (now - p.nodT0) / (lips ? 850 : 1300))), nod = p.nodAmp * Math.sin(nk * Math.PI * (lips ? 1 : 2)) ** 2 * (1 - nk * 0.35);
      const drift = (a: number, b: number) => Math.sin(t * a + p.seed) * 0.65 + Math.sin(t * b + p.seed * 2.7) * 0.35;
      for (const l of p.layers) {
        if (!l.mesh.visible) continue; const u = l.mesh.material.uniforms, drop = u.uGap.value.y as number;
        u.uHead.value.set(p.head.x * still, (p.head.y + nod + p.jaw * 0.012) * still, p.head.z * still);
        u.uBreath.value = Math.sin(t * (1.25 + p.talk * 0.4) + p.seed) * still; u.uSway.value = drift(0.31, 0.53) * (0.007 + p.talk * 0.008) * still; u.uLean.value = (drift(0.23, 0.41) * 0.02 + p.talk * 0.035 - p.listen * 0.01) * still; u.uBob.value = nod * -0.05 * still;
        u.uHands.value.set(drift(0.6, 1.1) * (0.002 + p.talk * 0.007) * still, (Math.sin(t * 1.25 + p.seed) * 0.6 + Math.sin(t * 2.1) * 0.4) * (0.001 + p.talk * 0.008) * still);
        u.uBlink.value = Math.max(0, lid); u.uBrow.value = p.brow * 0.0026; 
        // Many of the portraits have the mouth a little open. While talking, "p", "b" and "m" bring the lower lip up over that gap.
        const ajar = Math.max(0, (u.uTop0.value as number) - (u.uLip0.value as number)); u.uJaw.value = p.jaw * drop * 0.125 - p.shut * ajar * 0.85; u.uPinch.value = p.pinch;
        (u.uRimL.value as THREE.Color).copy(side === "left" ? rim.b : rim.a).lerp(WHITE, 0.45).multiplyScalar(0.22); (u.uRimR.value as THREE.Color).copy(side === "left" ? rim.a : rim.b).lerp(WHITE, 0.45).multiplyScalar(0.22); u.uFlicker.value = 1 + Math.sin(t * 0.8 + p.seed) * 0.12;
      }
    }
  };
  return {
    setPose, update,
    say: (side: HostSide, text: string, holdMs: number) => {
      const p = people[side]; p.beats = mouthBeats(text, Math.max(600, holdMs - 350)); p.t0 = opts.clock() + 160; p.end = p.t0 + (p.beats[p.beats.length - 1]?.to ?? 0); people[side === "left" ? "right" : "left"].end = 0;
    },
    /** Close-ups beside a story card show one host; the other would be half hidden behind it. */
    solo: (side: HostSide | null) => { for (const id of ["left", "right"] as const) people[id].group.visible = people[id].shadow.visible = side === null || side === id; },
    preload: (srcs: string[]) => { for (const s of srcs) void load(s).catch(() => undefined); },
    dispose: () => { for (const c of cache.values()) void c.then(t => { t.photo.dispose(); t.map.dispose(); t.nrm.dispose(); }).catch(() => undefined); cache.clear(); },
  };
}
