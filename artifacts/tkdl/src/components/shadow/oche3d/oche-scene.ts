// The Shadow replay's 3D oche, staged like a TV match night: a regulation board with a chrome
// number ring and ring light, a gold-framed backdrop, light towers, haze and a glossy stage, and two
// "shadow" figures (smoked-glass silhouettes edge-lit in each player's colour, dissolving into mist
// at the feet) taking turns to throw. Darts fly with a glowing trail and land in their recorded bed
// (see landing.ts) with a spark; 180s, checkouts and the win get a gold shower. Bloom makes the
// lights glow. Camera cuts like TV: wide from behind the thrower, the board close-up, and the
// winner's close-up at the end. Everything is built in code.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { studioEnvironment } from "@/components/achievements-v2/model/trophies3d.js";
import { BOARD, SEGMENTS, dartSeed, landing, segmentAngle, type ReplayDart } from "./landing";

export type OcheShot = "wide" | "board" | "hero";
export type OcheVisit = { player: 0 | 1; darts: ReplayDart[]; matchId: number; leg: number; visit: number; big: boolean };

const BOARD_Y = 1.73;           // bull height
const OCHE_Z = 2.37;            // throw line distance from the board face
const PLAYER_COLORS: [number, number] = [0x38e1ff, 0xff4fa3];

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  draw(c.getContext("2d")!, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** The board face, drawn to scale on a canvas: beds, wires, number ring. Covers the surround radius. */
function boardTexture() {
  return canvasTex(2048, (g, s) => {
    const c = s / 2, k = (s / 2) / BOARD.surround; // pixels per metre
    g.fillStyle = "#0b0b0c"; g.beginPath(); g.arc(c, c, c, 0, Math.PI * 2); g.fill();
    const wedge = Math.PI / 10;
    const ring = (r0: number, r1: number, colour: (i: number) => string) => {
      for (let i = 0; i < 20; i++) {
        // canvas angles: 0 = +x, clockwise. Our 0 is up, so subtract 90°.
        const a0 = i * wedge - wedge / 2 - Math.PI / 2, a1 = a0 + wedge;
        g.beginPath(); g.arc(c, c, r1 * k, a0, a1); g.arc(c, c, r0 * k, a1, a0, true); g.closePath();
        g.fillStyle = colour(i); g.fill();
      }
    };
    const dark = "#121212", light = "#d9caa4", red = "#b81c26", green = "#127a44";
    ring(BOARD.outerBull, BOARD.trebleIn, i => (i % 2 ? light : dark));
    ring(BOARD.trebleIn, BOARD.trebleOut, i => (i % 2 ? green : red));
    ring(BOARD.trebleOut, BOARD.doubleIn, i => (i % 2 ? light : dark));
    ring(BOARD.doubleIn, BOARD.doubleOut, i => (i % 2 ? green : red));
    g.fillStyle = green; g.beginPath(); g.arc(c, c, BOARD.outerBull * k, 0, Math.PI * 2); g.fill();
    g.fillStyle = red; g.beginPath(); g.arc(c, c, BOARD.bull * k, 0, Math.PI * 2); g.fill();
    // sisal grain
    g.globalAlpha = 0.07;
    for (let i = 0; i < 9000; i++) { const a = Math.random() * Math.PI * 2, r = Math.random() * BOARD.doubleOut * k;
      g.fillStyle = Math.random() < 0.5 ? "#000" : "#fff"; g.fillRect(c + Math.cos(a) * r, c + Math.sin(a) * r, 2, 2); }
    g.globalAlpha = 1;
    // wires
    g.strokeStyle = "#c9ccd2"; g.lineWidth = 3;
    for (const r of [BOARD.bull, BOARD.outerBull, BOARD.trebleIn, BOARD.trebleOut, BOARD.doubleIn, BOARD.doubleOut]) { g.beginPath(); g.arc(c, c, r * k, 0, Math.PI * 2); g.stroke(); }
    for (let i = 0; i < 20; i++) { const a = i * wedge - wedge / 2 - Math.PI / 2;
      g.beginPath(); g.moveTo(c + Math.cos(a) * BOARD.outerBull * k, c + Math.sin(a) * BOARD.outerBull * k);
      g.lineTo(c + Math.cos(a) * BOARD.doubleOut * k, c + Math.sin(a) * BOARD.doubleOut * k); g.stroke(); }
    // number ring
    g.fillStyle = "#f4f1ea"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = `700 ${Math.round(0.026 * k)}px "Oswald", "Arial Narrow", sans-serif`;
    SEGMENTS.forEach((n, i) => { const a = i * wedge - Math.PI / 2, r = (BOARD.doubleOut + BOARD.surround) / 2 * k;
      g.save(); g.translate(c + Math.cos(a) * r, c + Math.sin(a) * r); g.rotate(a + Math.PI / 2); g.fillText(String(n), 0, 0); g.restore(); });
  });
}

/** A soft round puff for smoke particles. */
function puffTexture() {
  return canvasTex(64, (g, n) => { const r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    r.addColorStop(0, "rgba(255,255,255,0.9)"); r.addColorStop(0.4, "rgba(255,255,255,0.35)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, n, n); });
}

/** Value noise for the shadow material (GLSL, shared by the figure's shaders). */
const GLSL_NOISE = `
  float sh_hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float sh_noise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(sh_hash(i), sh_hash(i + vec3(1,0,0)), f.x), mix(sh_hash(i + vec3(0,1,0)), sh_hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(sh_hash(i + vec3(0,0,1)), sh_hash(i + vec3(1,0,1)), f.x), mix(sh_hash(i + vec3(0,1,1)), sh_hash(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

/**
 * A "shadow" player: a smooth, properly proportioned silhouette (about 1.78m) in dark smoked glass,
 * edge-lit in the player's colour, with slow energy drifting up through it and the lower legs
 * dissolving into mist. Stands side-on like a right-handed thrower: right foot forward, right
 * shoulder towards the board. The throwing arm has a shoulder and an elbow joint; setArm() poses it
 * (fold 0 = arm straight at the board, ~2.3 = elbow cocked with the dart by the eye).
 */
function makeFigure(colour: number) {
  const g = new THREE.Group();
  const rim = { value: 0.9 };
  const time = { value: 0 };
  const body = new THREE.MeshStandardMaterial({ color: 0x020204, roughness: 0.92, metalness: 0, envMapIntensity: 0 });
  body.onBeforeCompile = sh => {
    sh.uniforms.uRim = { value: new THREE.Color(colour) }; sh.uniforms.uRimStrength = rim; sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vShWorld;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvShWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform vec3 uRim;\nuniform float uRimStrength;\nuniform float uTime;\nvarying vec3 vShWorld;\n${GLSL_NOISE}`)
      // the lower legs dissolve into mist, with a glowing edge where they break up
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
        float shN = sh_noise(vec3(vShWorld.xz * 11.0, vShWorld.y * 7.0 - uTime * 0.7));
        float shCut = smoothstep(0.06, 0.5, vShWorld.y) - shN * 0.42;
        if (shCut < 0.0) discard;
        float shEdge = 1.0 - smoothstep(0.0, 0.07, shCut);`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        float fres = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.2);
        // fine streaks of energy drifting upwards through the body
        float veins = smoothstep(0.74, 0.9, sh_noise(vec3(vShWorld.x * 22.0, vShWorld.y * 2.6 - uTime * 0.55, vShWorld.z * 22.0)));
        totalEmissiveRadiance += uRim * (fres * 1.25 + veins * 0.32 + shEdge * 2.2) * uRimStrength;`);
  };
  const add = (geo: THREE.BufferGeometry, parent: THREE.Object3D, at: [number, number, number] = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, body); m.position.set(...at); parent.add(m);
    return m;
  };
  // Capsules overlap at the joints, so limbs read as one smooth surface (no ball joints).
  /** A rounded limb hanging down (-y) from its parent's origin. */
  const down = (r: number, len: number, taper = 0.85) => {
    const geo = new THREE.CapsuleGeometry(r, len, 8, 20).translate(0, -len / 2, 0);
    const pos = geo.attributes.position; // taper towards the far end
    for (let i = 0; i < pos.count; i++) { const k = 1 - (1 - taper) * Math.min(1, Math.max(0, -pos.getY(i) / len)); pos.setX(i, pos.getX(i) * k); pos.setZ(i, pos.getZ(i) * k); }
    geo.computeVertexNormals(); return geo;
  };
  /** A rounded limb reaching forward (-z) from its parent's origin. */
  const fwd = (r: number, len: number, taper = 0.85) => down(r, len, taper).rotateX(Math.PI / 2);

  const turn = 0.55; // side-on: right shoulder towards the board
  const torso = new THREE.Group(); torso.position.y = 0.98; torso.rotation.y = turn; g.add(torso);
  const lean = new THREE.Group(); lean.rotation.x = -0.1; torso.add(lean);
  // hips to shoulders in one lathe profile, flattened front to back
  const profile = [[0.0, -0.13], [0.08, -0.125], [0.125, -0.09], [0.14, -0.02], [0.135, 0.07], [0.126, 0.17], [0.142, 0.27], [0.17, 0.37], [0.186, 0.44], [0.17, 0.5], [0.11, 0.545], [0.05, 0.565], [0.0, 0.57]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  add(new THREE.LatheGeometry(profile, 40).scale(1, 1, 0.6), lean);
  add(new THREE.CapsuleGeometry(0.048, 0.07, 6, 16), lean, [0, 0.6, 0.005]);                      // neck
  add(new THREE.SphereGeometry(0.1, 32, 24).scale(0.84, 1.1, 0.96), lean, [0, 0.745, -0.008]);    // head
  add(new THREE.SphereGeometry(0.062, 20, 14).scale(1.1, 0.8, 0.9), lean, [0.17, 0.475, 0]);      // shoulders
  add(new THREE.SphereGeometry(0.062, 20, 14).scale(1.1, 0.8, 0.9), lean, [-0.17, 0.475, 0]);
  // legs (hip -> knee); the shins fade into the mist
  const leg = (x: number, forward: number) => {
    const hip = new THREE.Group(); hip.position.set(x, -0.03, 0); hip.rotation.x = forward; torso.add(hip);
    add(down(0.084, 0.4, 0.74), hip);
    const knee = new THREE.Group(); knee.position.y = -0.44; knee.rotation.x = -forward * 0.4; hip.add(knee);
    add(down(0.058, 0.42, 0.7), knee);
  };
  leg(0.088, 0.12); leg(-0.088, -0.16);
  // resting (left) arm, hanging
  const lShoulder = new THREE.Group(); lShoulder.position.set(-0.2, 0.46, 0); lShoulder.rotation.z = -0.1; lean.add(lShoulder);
  add(down(0.047, 0.27), lShoulder);
  const lElbow = new THREE.Group(); lElbow.position.y = -0.29; lElbow.rotation.x = -0.15; lShoulder.add(lElbow);
  add(down(0.038, 0.24, 0.8), lElbow); add(new THREE.SphereGeometry(0.036, 14, 10).scale(0.8, 1.2, 1), lElbow, [0, -0.28, 0]);
  // throwing (right) arm: the shoulder group faces the board whatever the stance
  const shoulder = new THREE.Group(); shoulder.position.set(0.2, 0.46, 0); shoulder.rotation.y = -turn; lean.add(shoulder);
  const aim = new THREE.Group(); shoulder.add(aim);
  add(fwd(0.047, 0.27), aim);
  const elbow = new THREE.Group(); elbow.position.z = -0.29; aim.add(elbow);
  add(fwd(0.038, 0.25, 0.8), elbow);
  const hand = new THREE.Group(); hand.position.z = -0.28; elbow.add(hand);
  add(new THREE.SphereGeometry(0.036, 14, 10).scale(0.9, 1.1, 1.2), hand);
  const held = makeDart(colour); held.scale.setScalar(1.1); held.position.set(0, 0.02, -0.02); hand.add(held);
  const heldTrail = held.getObjectByName("trail"); if (heldTrail) heldTrail.visible = false;
  // a pool of light on the floor in the player's colour
  const poolTex = canvasTex(128, (c, n) => { const r = c.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    r.addColorStop(0, "rgba(255,255,255,0.75)"); r.addColorStop(0.45, "rgba(255,255,255,0.2)"); r.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = r; c.fillRect(0, 0, n, n); });
  const pool = new THREE.Mesh(new THREE.CircleGeometry(0.7, 40), new THREE.MeshBasicMaterial({ color: colour, map: poolTex, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = 0.004; g.add(pool);
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.36, 28), new THREE.MeshBasicMaterial({ color: 0x000000, map: poolTex, transparent: true, opacity: 0.8, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.005; g.add(blob);

  /** lift: upper arm angle above level (radians); fold: elbow bend; holding: dart in hand. */
  const setArm = (lift: number, fold: number, holding: boolean) => {
    aim.rotation.x = lift; elbow.rotation.x = fold;
    held.visible = holding; held.rotation.x = -(lift + fold); // the dart keeps pointing at the board
  };
  setArm(-1.4, 0.2, false);
  // Darts shirt: the player's name across the back, like the pros.
  const nameTex = { tex: null as THREE.CanvasTexture | null };
  const back = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.075), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, color: 0xffffff }));
  back.position.set(0, 0.4, 0.106); lean.add(back); // just off the back of the shirt (the back faces +z)
  const setName = (name: string) => {
    nameTex.tex?.dispose();
    const hex = "#" + new THREE.Color(colour).getHexString();
    const t = canvasTex(512, (c, n) => {
      c.clearRect(0, 0, n, n); c.textAlign = "center"; c.textBaseline = "middle";
      const word = name.toUpperCase().slice(0, 12); let size = n * 0.2;
      c.font = `700 ${size}px "Oswald", "Arial Narrow", sans-serif`;
      while (c.measureText(word).width > n * 0.92 && size > 20) { size -= 4; c.font = `700 ${size}px "Oswald", "Arial Narrow", sans-serif`; }
      c.shadowColor = hex; c.shadowBlur = n * 0.04; c.fillStyle = hex; c.fillText(word, n / 2, n / 2);
      c.shadowBlur = 0; c.fillStyle = "rgba(255,255,255,0.85)"; c.fillText(word, n / 2, n / 2);
    });
    t.repeat.set(1, 0.25); t.offset.set(0, 0.375); nameTex.tex = t;
    (back.material as THREE.MeshBasicMaterial).map = t; (back.material as THREE.MeshBasicMaterial).needsUpdate = true;
  };
  // Shadow smoke: mist pooling round the feet and wisps rising off the shoulders and head.
  const N = 100, pos = new Float32Array(N * 3), life = new Float32Array(N), speed = new Float32Array(N);
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const smoke = new THREE.Points(geo, new THREE.PointsMaterial({ color: colour, size: 0.26, map: puffTexture(), transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
  smoke.frustumCulled = false; g.add(smoke);
  const spawn = (i: number) => {
    const part = Math.random();
    if (part < 0.42) { const a = Math.random() * Math.PI * 2, r = 0.05 + Math.random() * 0.28; // feet mist
      pos.set([Math.cos(a) * r, 0.04 + Math.random() * 0.35, Math.sin(a) * r * 0.8], i * 3); speed[i] = 0.08 + Math.random() * 0.1; }
    else { const y = part < 0.7 ? 1.74 + Math.random() * 0.08 : 1.44 + Math.random() * 0.1, w = part < 0.7 ? 0.07 : 0.24;
      pos.set([(Math.random() - 0.5) * w * 2, y, (Math.random() - 0.5) * 0.16], i * 3); speed[i] = 0.18 + Math.random() * 0.2; }
    life[i] = Math.random();
  };
  for (let i = 0; i < N; i++) spawn(i);
  const tick = (dt: number, strength: number, t: number) => {
    time.value = t / 1000;
    for (let i = 0; i < N; i++) {
      life[i] += dt * speed[i] * 0.9;
      if (life[i] > 1) { spawn(i); life[i] = 0; }
      pos[i * 3 + 1] += dt * speed[i] * 0.5; pos[i * 3] += Math.sin(life[i] * 6 + i) * dt * 0.05;
    }
    geo.attributes.position.needsUpdate = true;
    (smoke.material as THREE.PointsMaterial).opacity = 0.14 * strength * (0.7 + 0.3 * Math.sin(t / 700));
    (pool.material as THREE.MeshBasicMaterial).opacity = 0.12 + 0.28 * strength;
    lean.position.y = Math.sin(t / 1300) * 0.004; // breathing
  };
  return { group: g, setArm, setName, tick, rim };
}

/** A steel-tip dart pointing along -z, tip at the origin. Its "trail" child is a glowing streak shown in flight. */
function makeDart(colour: number) {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xe6e9ef, metalness: 1, roughness: 0.18 });
  const tungsten = new THREE.MeshStandardMaterial({ color: 0x8a8f99, metalness: 1, roughness: 0.28 });
  const grip = new THREE.MeshStandardMaterial({ color: 0x3a3d45, metalness: 1, roughness: 0.5 });
  const shaftM = new THREE.MeshStandardMaterial({ color: 0x101014, metalness: 0.6, roughness: 0.3 });
  const flightM = new THREE.MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: 0.9, side: THREE.DoubleSide, roughness: 0.4, metalness: 0.2 });
  const along = (m: THREE.Mesh, z: number) => { m.rotation.x = Math.PI / 2; m.position.z = z; g.add(m); return m; };
  along(new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0002, 0.032, 8), steel), 0.016);
  along(new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0036, 0.05, 16), tungsten), 0.057);
  for (let i = 0; i < 5; i++) along(new THREE.Mesh(new THREE.CylinderGeometry(0.00375, 0.00375, 0.003, 16), grip), 0.044 + i * 0.006); // knurled grip rings
  along(new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0028, 0.038, 10), shaftM), 0.101);
  const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.lineTo(0.017, 0.012); shape.lineTo(0.017, 0.036); shape.lineTo(0, 0.036);
  for (let i = 0; i < 4; i++) {
    // Each flight is a fin standing out from the shaft: stand the shape up along the dart's axis
    // (shape y -> +z), then turn it round the axis. Order ZXY applies X first, then Z.
    const f = new THREE.Mesh(new THREE.ShapeGeometry(shape), flightM);
    f.rotation.order = "ZXY"; f.rotation.set(Math.PI / 2, 0, (i * Math.PI) / 2); f.position.z = 0.108; g.add(f);
  }
  const trail = new THREE.Mesh(new THREE.CylinderGeometry(0.0002, 0.006, 0.42, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.14 + 0.21),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(1.6), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  trail.name = "trail"; trail.visible = false; g.add(trail);
  return g;
}

/** The stage backdrop behind the board: a deep panel with a faint gold grid and a soft halo. */
function backdropTexture() {
  const c = document.createElement("canvas"); c.width = 1024; c.height = 640; const g = c.getContext("2d")!;
  const r = g.createRadialGradient(512, 300, 20, 512, 320, 640);
  r.addColorStop(0, "#2a1d3d"); r.addColorStop(0.45, "#140f22"); r.addColorStop(1, "#06050b");
  g.fillStyle = r; g.fillRect(0, 0, 1024, 640);
  g.strokeStyle = "rgba(255,210,74,0.06)"; g.lineWidth = 1.5;
  for (let x = -640; x < 1024 + 640; x += 48) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 640, 640); g.stroke(); g.beginPath(); g.moveTo(x + 640, 0); g.lineTo(x, 640); g.stroke(); }
  g.fillStyle = "rgba(255,255,255,0.025)"; for (let y = 0; y < 640; y += 4) g.fillRect(0, y, 1024, 1); // LED scanlines
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** Out-of-focus arena lights for the far end of the room (seen in the winner's close-up). */
function bokehTexture() {
  return canvasTex(1024, (g, s) => {
    g.fillStyle = "#000"; g.fillRect(0, 0, s, s);
    const cols = ["255,196,74", "167,139,250", "56,225,255", "255,79,163", "255,240,220"];
    for (let i = 0; i < 140; i++) {
      const x = Math.random() * s, y = s * (0.25 + Math.random() * 0.6), rad = 8 + Math.random() * 34, col = cols[Math.floor(Math.random() * cols.length)];
      const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, `rgba(${col},${0.25 + Math.random() * 0.35})`); gr.addColorStop(0.7, `rgba(${col},0.08)`); gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
  });
}

type Burst = { pts: THREE.Points; vel: Float32Array; start: number; dur: number; gravity: number; ring?: THREE.Mesh };

export function buildOche(el: HTMLElement, opts: { manualClock?: boolean } = {}) {
  let virtualNow = 0;
  const now = () => (opts.manualClock ? virtualNow : performance.now());
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(el.clientWidth || 1, el.clientHeight || 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.92; renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  el.appendChild(renderer.domElement);

  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x050409); scene.fog = new THREE.FogExp2(0x050409, 0.085);
  scene.environment = studioEnvironment(renderer); scene.environmentIntensity = 0.32;
  scene.add(new THREE.HemisphereLight(0x8c88a8, 0x05050a, 0.22));
  const GOLD = 0xffc24a;
  const glowMat = (c: number, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false });

  // back wall, the stage backdrop behind the board with a gold frame, and light towers either side
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(12, 6), new THREE.MeshStandardMaterial({ color: 0x0a0812, roughness: 0.9 }));
  wall.position.set(0, 3, -0.06); scene.add(wall);
  const PANEL_W = 2.6, PANEL_H = 1.7;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W, PANEL_H), new THREE.MeshBasicMaterial({ map: backdropTexture() }));
  panel.position.set(0, BOARD_Y + 0.12, -0.03); scene.add(panel);
  const frameMat = glowMat(GOLD, 2.2);
  for (const [w, h, x, y] of [[PANEL_W + 0.04, 0.018, 0, PANEL_H / 2], [PANEL_W + 0.04, 0.018, 0, -PANEL_H / 2], [0.018, PANEL_H, -PANEL_W / 2, 0], [0.018, PANEL_H, PANEL_W / 2, 0]] as const) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.01), frameMat); bar.position.set(x, BOARD_Y + 0.12 + y, -0.02); scene.add(bar);
  }
  const towerMat = new THREE.MeshStandardMaterial({ color: 0x121018, metalness: 0.8, roughness: 0.3 });
  const towerLed = glowMat(0x9b7bff, 1.8);
  for (const x of [-1.75, 1.75]) {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.2, 0.16), towerMat); tower.position.set(x, 1.6, 0.15); scene.add(tower);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.024, 3.0, 0.01), towerLed); led.position.set(x + (x < 0 ? 0.081 : -0.081), 1.6, 0.231); scene.add(led);
    for (let k = 0; k < 4; k++) { const lens = new THREE.Mesh(new THREE.CircleGeometry(0.035, 20), glowMat(0xfff0d0, 2.4)); lens.position.set(x, 0.6 + k * 0.7, 0.241); scene.add(lens); }
  }
  // the TKDL sign above the board, in gold
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.24), new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, map: canvasTex(1024, (g2, n) => {
    g2.clearRect(0, 0, n, n); g2.textAlign = "center"; g2.textBaseline = "middle"; g2.font = `700 ${n * 0.2}px "Oswald", "Arial Narrow", sans-serif`;
    const gr = g2.createLinearGradient(0, n * 0.4, 0, n * 0.6); gr.addColorStop(0, "#fff6d6"); gr.addColorStop(0.5, "#ffd24a"); gr.addColorStop(1, "#c98a12");
    g2.shadowColor = "rgba(255,190,60,0.9)"; g2.shadowBlur = n * 0.03; g2.fillStyle = gr; g2.fillText("T K D L", n / 2, n / 2); }) }));
  (sign.material as THREE.MeshBasicMaterial).map!.repeat.set(1, 0.25); (sign.material as THREE.MeshBasicMaterial).map!.offset.set(0, 0.375);
  (sign.material as THREE.MeshBasicMaterial).color.setScalar(1.5);
  sign.position.set(0, BOARD_Y + 0.6, -0.01); scene.add(sign);

  // glossy stage floor, a mat to the board with gold edge lines, and the gold oche
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 14), new THREE.MeshStandardMaterial({ color: 0x040307, roughness: 0.24, metalness: 0.6, envMapIntensity: 0.12 }));
  floor.rotation.x = -Math.PI / 2; floor.position.z = 5; scene.add(floor);
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(1.0, OCHE_Z + 0.9), new THREE.MeshStandardMaterial({ color: 0x13101c, roughness: 0.75, metalness: 0.2 }));
  mat.rotation.x = -Math.PI / 2; mat.position.set(0, 0.003, (OCHE_Z + 0.9) / 2); scene.add(mat);
  for (const x of [-0.5, 0.5]) { const line = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.004, OCHE_Z + 0.9), glowMat(GOLD, 1.4)); line.position.set(x, 0.005, (OCHE_Z + 0.9) / 2); scene.add(line); }
  const oche = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.038, 0.05), new THREE.MeshStandardMaterial({ color: 0xd9b25a, metalness: 1, roughness: 0.2, emissive: 0x4a3208 }));
  oche.position.set(0, 0.019, OCHE_Z); scene.add(oche);

  // the board: black surround, chrome number ring, and a ring light round the cabinet
  const board = new THREE.Mesh(new THREE.CircleGeometry(BOARD.surround, 128), new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 0.95, metalness: 0, envMapIntensity: 0 }));
  board.position.set(0, BOARD_Y, 0.02); scene.add(board);
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe3ea, metalness: 1, roughness: 0.14 });
  const numberRing = new THREE.Mesh(new THREE.TorusGeometry(BOARD.doubleOut + 0.004, 0.0025, 10, 128), chrome); numberRing.position.set(0, BOARD_Y, 0.023); scene.add(numberRing);
  const cabinet = new THREE.Mesh(new THREE.CylinderGeometry(BOARD.surround + 0.035, BOARD.surround + 0.035, 0.05, 128, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x0f0f13, metalness: 0.9, roughness: 0.25, side: THREE.DoubleSide }));
  cabinet.rotation.x = Math.PI / 2; cabinet.position.set(0, BOARD_Y, 0.02); scene.add(cabinet);
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(BOARD.surround + 0.035, 0.008, 12, 128), chrome); bezel.position.set(0, BOARD_Y, 0.045); scene.add(bezel);
  const ringMat = glowMat(0xfff1d8, 1.5);
  const ringLight = new THREE.Mesh(new THREE.TorusGeometry(BOARD.surround + 0.06, 0.011, 12, 128), ringMat);
  ringLight.position.set(0, BOARD_Y, 0.06); scene.add(ringLight);
  const boardLight = new THREE.SpotLight(0xfff4e4, 2.0, 4, 0.5, 0.55, 1.4); boardLight.position.set(0, BOARD_Y + 0.3, 0.9);
  boardLight.target = board; scene.add(boardLight, boardLight.target);
  const ocheLight = new THREE.SpotLight(0xc9c2ff, 16, 7, 0.5, 0.7, 1.2); ocheLight.position.set(0, 3.8, OCHE_Z + 0.6);
  const ocheTarget = new THREE.Object3D(); ocheTarget.position.set(0, 0, OCHE_Z + 0.2); scene.add(ocheTarget); ocheLight.target = ocheTarget; scene.add(ocheLight);
  const backLight = new THREE.SpotLight(GOLD, 10, 8, 0.45, 0.8, 1.2); backLight.position.set(0, 3.6, OCHE_Z + 3.2);
  const backTarget = new THREE.Object3D(); backTarget.position.set(-0.3, 1.2, OCHE_Z); scene.add(backTarget); backLight.target = backTarget; scene.add(backLight);
  const rim = [0, 1].map(p => { const l = new THREE.PointLight(PLAYER_COLORS[p], 0, 3.5, 1.6); scene.add(l); return l; });

  // haze: light beams from the rig, and dust drifting through them
  const beamTex = canvasTex(256, (g2, n) => { const gr = g2.createLinearGradient(0, 0, 0, n); gr.addColorStop(0, "rgba(255,255,255,0.6)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g2.fillStyle = gr; g2.fillRect(0, 0, n, n); });
  const beams: THREE.Mesh[] = [];
  for (const [x, z, c, o] of [[-1.5, 1.0, 0x8b6cff, 0.1], [1.5, 1.0, 0x8b6cff, 0.1], [0, OCHE_Z + 0.6, 0xd8d2ff, 0.035], [-1.3, OCHE_Z + 5.6, GOLD, 0.06], [1.3, OCHE_Z + 5.6, GOLD, 0.06]] as const) {
    const beamGeo = new THREE.ConeGeometry(0.6, 4.4, 32, 1, true).translate(0, -2.2, 0);
    const beamM = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: c, map: beamTex, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    beamM.position.set(x, 4.4, z); beamM.rotation.z = x > 0 ? 0.14 : x < 0 ? -0.14 : 0; beamM.userData.base = o; scene.add(beamM); beams.push(beamM);
  }
  const DUST = 260, dustPos = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) dustPos.set([(Math.random() - 0.5) * 4, Math.random() * 3.4, Math.random() * 6], i * 3);
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xfff0dc, size: 0.014, map: puffTexture(), transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }));
  dust.frustumCulled = false; scene.add(dust);
  // the far end of the room: arena lights out of focus
  const bokeh = new THREE.Mesh(new THREE.PlaneGeometry(14, 7), new THREE.MeshBasicMaterial({ map: bokehTexture(), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  bokeh.position.set(0, 2.4, OCHE_Z + 7.5); bokeh.rotation.y = Math.PI; scene.add(bokeh);

  // players
  const figures = [makeFigure(PLAYER_COLORS[0]), makeFigure(PLAYER_COLORS[1])];
  figures.forEach(f => scene.add(f.group));
  const SPOT_THROW = new THREE.Vector3(-0.3, 0, OCHE_Z + 0.3), SPOT_WAIT = [new THREE.Vector3(-1.2, 0, OCHE_Z + 1.6), new THREE.Vector3(1.1, 0, OCHE_Z + 1.35)];
  let active: 0 | 1 = 0;
  const figPos = [SPOT_THROW.clone(), SPOT_WAIT[1].clone()];
  const figFrom = figPos.map(p => p.clone()), figTo = figPos.map(p => p.clone());
  let walkStart = -1e9; const WALK_MS = 520;

  // The bed each dart hit glows in the thrower's colour, so the board always matches the score.
  const bedGlow = (d: ReplayDart, r: number, colour: number) => {
    if (d.val === 0 || d.seg === 0) return null;
    let geo: THREE.BufferGeometry;
    if (d.seg === 25) geo = d.mult === 2 ? new THREE.CircleGeometry(BOARD.bull, 32) : new THREE.RingGeometry(BOARD.bull, BOARD.outerBull, 32);
    else {
      const [r0, r1] = d.mult === 3 ? [BOARD.trebleIn, BOARD.trebleOut] : d.mult === 2 ? [BOARD.doubleIn, BOARD.doubleOut]
        : r < BOARD.trebleIn ? [BOARD.outerBull, BOARD.trebleIn] : [BOARD.trebleOut, BOARD.doubleIn];
      const wedge = Math.PI / 10, centre = Math.PI / 2 - segmentAngle(d.seg); // three.js angles: from +x, anticlockwise
      geo = new THREE.RingGeometry(r0, r1, 12, 1, centre - wedge / 2, wedge);
    }
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(1.3), transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    m.position.set(0, BOARD_Y, 0.021); scene.add(m);
    return m;
  };
  let glows: { m: THREE.Mesh; at: number }[] = [];

  // sparks: a small burst where each dart lands, and a gold shower for the big moments
  const sparkTex = puffTexture();
  let bursts: Burst[] = [];
  const burst = (at: THREE.Vector3, colour: number, n: number, spread: number, up: number, gravity: number, dur: number, size: number, ring = false) => {
    const p = new Float32Array(n * 3), vel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p.set([at.x, at.y, at.z], i * 3);
      const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.3) * Math.PI, sp = spread * (0.4 + Math.random() * 0.6);
      vel.set([Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + up, Math.abs(Math.sin(a)) * Math.cos(e) * sp * 0.6], i * 3);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(p, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: new THREE.Color(colour).multiplyScalar(2), size, map: sparkTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    pts.frustumCulled = false; scene.add(pts);
    const b: Burst = { pts, vel, start: now(), dur, gravity };
    if (ring) {
      b.ring = new THREE.Mesh(new THREE.RingGeometry(0.004, 0.009, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(2.2), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      b.ring.position.copy(at); b.ring.position.z += 0.004; scene.add(b.ring);
    }
    bursts.push(b);
  };
  const removeBurst = (b: Burst) => { scene.remove(b.pts); b.pts.geometry.dispose(); (b.pts.material as THREE.Material).dispose();
    if (b.ring) { scene.remove(b.ring); b.ring.geometry.dispose(); (b.ring.material as THREE.Material).dispose(); } };
  let flashAt = -1e9, flashColour = new THREE.Color(GOLD);

  // darts currently in the board
  type Flying = { obj: THREE.Group; from: THREE.Vector3; to: THREE.Vector3; start: number; dur: number; tilt: THREE.Euler; done: boolean; colour: number };
  let darts: Flying[] = [];
  let armThrowAt = -1e9;
  let throwing = false; // still has darts to throw this visit

  // cameras: a TV wide from behind the thrower, the board close-up, and the winner's close-up
  const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 40);
  let shot: OcheShot = "wide"; let shotStart = now();
  const SHOTS: Record<OcheShot, { pos: THREE.Vector3; look: THREE.Vector3; fov: number; drift: THREE.Vector3 }> = {
    wide: { pos: new THREE.Vector3(1.0, 2.0, OCHE_Z + 4.6), look: new THREE.Vector3(-0.18, 1.42, 1.1), fov: 30, drift: new THREE.Vector3(-0.14, -0.04, -0.4) },
    board: { pos: new THREE.Vector3(0.05, BOARD_Y + 0.08, 0.82), look: new THREE.Vector3(0, BOARD_Y, 0), fov: 34, drift: new THREE.Vector3(-0.03, 0, -0.07) },
    hero: { pos: new THREE.Vector3(0.55, 1.15, OCHE_Z - 2.4), look: new THREE.Vector3(-0.3, 1.42, OCHE_Z + 0.3), fov: 32, drift: new THREE.Vector3(-0.1, 0.03, 0.35) },
  };

  // post: bloom on everything that glows, then a soft vignette
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.7, 0.5, 0.9); composer.addPass(bloom);
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null }, amount: { value: 0.45 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform sampler2D tDiffuse; uniform float amount; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - 0.5; float v = smoothstep(0.85, 0.2, length(d * vec2(1.0, 0.9))); c.rgb *= mix(1.0 - amount, 1.0, v); gl_FragColor = c; }",
  }));
  composer.addPass(new OutputPass());

  const resize = () => { const w = el.clientWidth || 1, h = el.clientHeight || 1; renderer.setSize(w, h); composer.setSize(w, h);
    bloom.resolution.set(w / 2, h / 2); camera.aspect = w / h;
    // Portrait phones: widen the view so the board and the thrower both fit.
    camera.userData.portrait = h > w; camera.updateProjectionMatrix(); };
  resize();
  const ro = new ResizeObserver(resize); ro.observe(el);

  let lastT = now();
  const ease = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
  function frame() {
    const t = now(), dt = Math.min(0.05, (t - lastT) / 1000);
    // camera with a slow push-in
    const s = SHOTS[shot], k = ease(Math.min(1, (t - shotStart) / 7000));
    camera.position.copy(s.pos).addScaledVector(s.drift, k);
    // Portrait phones: pull the board close-up back so the whole board fits the narrow screen.
    if (camera.userData.portrait && shot === "board") camera.position.sub(s.look).multiplyScalar(1.55).add(s.look);
    camera.fov = s.fov * (camera.userData.portrait ? (shot === "board" ? 1.3 : 1.4) : 1); camera.updateProjectionMatrix();
    camera.lookAt(s.look);
    // walking
    const w = ease((t - walkStart) / WALK_MS);
    figures.forEach((f, i) => { figPos[i].lerpVectors(figFrom[i], figTo[i], w); f.group.position.copy(figPos[i]);
      f.group.position.y = Math.abs(Math.sin(w * Math.PI * 3)) * 0.02 * (w < 1 ? 1 : 0);
      f.group.rotation.z = Math.sin(t / 900 + i) * 0.008;
      f.rim.value = i === active ? 1 + Math.sin(t / 380) * 0.08 : 0.4;
      f.tick(dt, i === active ? 1 : 0.35, t); });
    lastT = t;
    // Throw: from the set position (elbow cocked, dart by the eye) the forearm snaps forward to
    // release, the arm follows through towards the board, then comes back up for the next dart.
    const act = figures[active], a = (t - armThrowAt) / 1000;
    if (shot === "hero") act.setArm(1.25 + Math.sin(t / 500) * 0.06, 0.35, false); // the winner's arm raised
    else if (a < 0 || a > 0.7) act.setArm(0.12, 2.25, throwing);
    else if (a < 0.12) act.setArm(0.12, 2.25 + ease(a / 0.12) * 0.25, true);            // draw back
    else if (a < 0.24) act.setArm(0.12 - ease((a - 0.12) / 0.12) * 0.2, 2.5 * (1 - ease((a - 0.12) / 0.12)), a < 0.2); // release
    else if (a < 0.45) act.setArm(-0.08 - ease((a - 0.24) / 0.21) * 0.12, 0, false);   // follow-through
    else act.setArm(-0.2 + ease((a - 0.45) / 0.25) * 0.32, ease((a - 0.45) / 0.25) * 2.25, throwing); // back to set
    figures[1 - active].setArm(-1.4, 0.2, false);
    rim.forEach((l, i) => { l.intensity = i === active ? 1.1 : 0.2; l.position.set(figPos[i].x, 1.6, figPos[i].z + 0.6); });
    // darts in flight, with their trails
    for (const d of darts) {
      const p = Math.min(1, (t - d.start) / d.dur);
      if (p <= 0) { d.obj.visible = false; continue; }
      d.obj.visible = true;
      const trail = d.obj.getObjectByName("trail");
      const pos = new THREE.Vector3().lerpVectors(d.from, d.to, p); pos.y += Math.sin(p * Math.PI) * 0.16;
      if (p < 1) {
        const ahead = new THREE.Vector3().lerpVectors(d.from, d.to, Math.min(1, p + 0.02)); ahead.y += Math.sin(Math.min(1, p + 0.02) * Math.PI) * 0.16;
        d.obj.position.copy(pos); d.obj.lookAt(ahead); d.obj.rotateY(Math.PI); d.obj.rotation.z += p * 6; // lookAt points +z; dart points -z
        if (trail) { trail.visible = true; trail.scale.set(1, 1, Math.min(1, p * 3)); }
      } else if (!d.done) {
        d.done = true; d.obj.position.copy(d.to); d.obj.rotation.copy(d.tilt); if (trail) trail.visible = false;
        burst(d.to, d.colour, 18, 0.5, 0.15, 1.6, 420, 0.012, true);
      }
    }
    // bed glows: flash as the dart lands, then settle to a soft fill while the darts stay in
    for (const g of glows) { const e = (t - g.at) / 1000; (g.m.material as THREE.MeshBasicMaterial).opacity = e < 0 ? 0 : e < 0.15 ? 0.85 : Math.max(0.5, 0.85 - (e - 0.15) * 0.8); }
    // sparks
    bursts = bursts.filter(b => {
      const e = (t - b.start) / b.dur;
      if (e >= 1) { removeBurst(b); return false; }
      const attr = b.pts.geometry.attributes.position as THREE.BufferAttribute, arr = attr.array as Float32Array;
      for (let i = 0; i < b.vel.length; i += 3) { b.vel[i + 1] -= b.gravity * dt; arr[i] += b.vel[i] * dt; arr[i + 1] += b.vel[i + 1] * dt; arr[i + 2] += b.vel[i + 2] * dt; }
      attr.needsUpdate = true; (b.pts.material as THREE.PointsMaterial).opacity = 1 - e * e;
      if (b.ring) { const r = 1 + e * 9; b.ring.scale.set(r, r, 1); (b.ring.material as THREE.MeshBasicMaterial).opacity = (1 - e) * 0.9; }
      return true;
    });
    // a flash of light on the big moments: ring light, beams and frame swell, then settle
    const f = Math.max(0, 1 - (t - flashAt) / 1400);
    ringMat.color.setRGB(1, 0.945, 0.85).multiplyScalar(1.5 + f * 2.5).lerp(flashColour.clone().multiplyScalar(4), f * 0.4);
    frameMat.color.set(GOLD).multiplyScalar(2.2 + f * 2.5);
    for (const b of beams) (b.material as THREE.MeshBasicMaterial).opacity = b.userData.base * (1 + f * 2.2);
    bloom.strength = (shot === "board" ? 0.35 : 0.7) + f * 0.45;
    // dust drifts slowly
    for (let i = 0; i < DUST; i++) { dustPos[i * 3 + 1] += dt * 0.03; dustPos[i * 3] += Math.sin(t / 3000 + i) * dt * 0.01; if (dustPos[i * 3 + 1] > 3.4) dustPos[i * 3 + 1] = 0; }
    dustGeo.attributes.position.needsUpdate = true;
    composer.render();
  }
  let raf = 0;
  const loop = () => { frame(); raf = requestAnimationFrame(loop); };
  if (!opts.manualClock) raf = requestAnimationFrame(loop);

  const clearDarts = () => { for (const d of darts) scene.remove(d.obj); darts = [];
    for (const g of glows) { scene.remove(g.m); g.m.geometry.dispose(); (g.m.material as THREE.Material).dispose(); } glows = []; };
  const wait = (ms: number) => new Promise<void>(res => {
    if (!opts.manualClock) { setTimeout(res, ms); return; }
    const until = virtualNow + ms; const check = () => (virtualNow >= until ? res() : setTimeout(check, 0)); check();
  });

  let cancelled = false;
  return {
    /** The names on the backs of the shirts. */
    setNames(names: [string, string]) { figures.forEach((f, i) => f.setName(names[i])); },
    setShot(next: OcheShot) { if (next !== shot) { shot = next; shotStart = now(); } },
    /** Put a player on the oche (the other steps back). */
    stepUp(player: 0 | 1, instant = false) {
      active = player; walkStart = instant ? -1e9 : now();
      figures.forEach((_, i) => { figFrom[i].copy(figPos[i]); figTo[i].copy(i === player ? SPOT_THROW : SPOT_WAIT[i]); if (instant) figPos[i].copy(figTo[i]); });
    },
    /** The big moments: a 180, a checkout, or the match won. Gold sparks and a swell of light. */
    celebrate(kind: "180" | "checkout" | "win", player: 0 | 1) {
      flashAt = now(); flashColour = new THREE.Color(kind === "checkout" ? PLAYER_COLORS[player] : GOLD);
      const top = new THREE.Vector3(0, BOARD_Y + 0.55, 0.15);
      burst(top, GOLD, kind === "win" ? 220 : 150, 0.9, 0.6, 1.2, 2200, 0.02);
      if (kind !== "180") burst(new THREE.Vector3(0, BOARD_Y, 0.1), PLAYER_COLORS[player], 90, 1.1, 0.4, 1.0, 1600, 0.016);
      if (kind === "win") burst(new THREE.Vector3(figPos[player].x, 2.2, figPos[player].z), GOLD, 160, 0.8, 0.9, 1.3, 2600, 0.022);
    },
    /** Throw one visit: three darts land in their recorded beds. Resolves when the last dart lands. */
    async throwVisit(v: OcheVisit, speed = 1, onDart?: (i: number) => void) {
      clearDarts(); throwing = true;
      // where the dart leaves the hand: the thrower's right hand at eye level, just in front of them
      const hand = new THREE.Vector3(SPOT_THROW.x + 0.2, 1.62, SPOT_THROW.z - 0.55);
      for (let i = 0; i < v.darts.length; i++) {
        if (cancelled) return;
        const land = landing(v.darts[i], dartSeed(v.matchId, v.leg, v.visit, i));
        const obj = makeDart(PLAYER_COLORS[v.player]); obj.scale.setScalar(1.2); obj.visible = false; scene.add(obj);
        const to = new THREE.Vector3(land.x, BOARD_Y + land.y, 0.02 + 0.002);
        const r = (dartSeed(v.matchId, v.leg, v.visit, i + 7) % 1000) / 1000;
        // darts sit angled slightly upwards and a little to the side
        const tilt = new THREE.Euler(-0.1 - r * 0.12, (r - 0.5) * 0.16, r * 6);
        armThrowAt = now();
        darts.push({ obj, from: hand.clone(), to, start: now() + 200 / speed, dur: 300 / speed, tilt, done: false, colour: PLAYER_COLORS[v.player] });
        const glow = bedGlow(v.darts[i], land.r, PLAYER_COLORS[v.player]);
        if (glow) glows.push({ m: glow, at: now() + 480 / speed });
        await wait(480 / speed);
        onDart?.(i);
        await wait(260 / speed);
      }
      throwing = false;
    },
    clearDarts,
    /** Recording only: advance the virtual clock and draw one frame. */
    step(ms: number) { virtualNow += ms; frame(); },
    dispose() {
      cancelled = true; cancelAnimationFrame(raf); ro.disconnect(); clearDarts(); bursts.forEach(removeBurst); bursts = [];
      scene.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach(x => { (x as THREE.MeshStandardMaterial).map?.dispose(); x.dispose(); }); });
      scene.environment?.dispose(); composer.dispose(); renderer.dispose(); renderer.domElement.remove();
    },
  };
}
export type Oche = ReturnType<typeof buildOche>;
