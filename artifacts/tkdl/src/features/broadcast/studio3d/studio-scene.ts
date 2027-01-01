/**
 * TKDL LIVE 2.0 — the studio in three.js.
 *
 * A real set the camera can move through: a curved presenter desk with LED trim and the show's
 * front panel, a glossy floor with a dartboard inlay, a curved LED video wall, light towers and an
 * overhead rig. The presenters are real 3D people (hosts3d.ts). Portrait cards stand in while they load,
 * in Lite mode, and if the models can't be fetched. Text and graphics are NOT drawn here: they stay as crisp HTML over the canvas.
 *
 * Built like the Clubhouse (components/clubhouse/scene.ts): plain three.js, half-res bloom,
 * everything disposed on unmount.
 */
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { loadHosts3D, type Hosts3D } from "./hosts3d";
import { isLite } from "@/lib/motion-mode";
import type { PresenterState } from "../presenters/presenter-config";
import { studioEnvironment } from "@/components/achievements-v2/model/trophies3d.js";

export type StudioLook = "main" | "breaking" | "champion";
export type StudioShot = "wide" | "two" | "left" | "right" | "wall" | "orbit";
export type StudioPresenter = "left" | "right";

const LOOKS: Record<StudioLook, { a: string; b: string; wallTop: string; wallBot: string; label: string }> = {
  main:     { a: "#ff1f6b", b: "#ffd24a", wallTop: "#1a0630", wallBot: "#05030c", label: "TKDL LIVE" },
  breaking: { a: "#ff2a2a", b: "#ffffff", wallTop: "#2a0306", wallBot: "#070103", label: "BREAKING" },
  champion: { a: "#ffcc3a", b: "#fff1c4", wallTop: "#2a1a02", wallBot: "#080502", label: "CHAMPIONS" },
};

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** The LED wall: a slowly turning dartboard of light, the wordmark, scan lines. Redrawn each frame it changes. */
function makeWall(look: StudioLook) {
  const c = document.createElement("canvas"); c.width = 1536; c.height = 640;
  const g = c.getContext("2d")!;
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  let L = LOOKS[look];
  const draw = (t: number) => {
    const W = c.width, H = c.height;
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, L.wallTop); bg.addColorStop(1, L.wallBot);
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // dartboard wedges, rotating slowly, centred
    const cx = W / 2, cy = H * 0.56, R = H * 0.62;
    g.save(); g.translate(cx, cy); g.rotate(t * 0.05);
    for (let i = 0; i < 20; i++) {
      const a0 = (i / 20) * Math.PI * 2, a1 = ((i + 1) / 20) * Math.PI * 2;
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, a0, a1); g.closePath();
      g.fillStyle = i % 2 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.18)"; g.fill();
    }
    for (const [r, w, col, al] of [[R * 0.98, 6, L.a, 0.9], [R * 0.9, 3, L.a, 0.55], [R * 0.6, 4, L.b, 0.7], [R * 0.54, 2, L.b, 0.45], [R * 0.12, 5, L.a, 0.9]] as const) {
      g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.lineWidth = w; g.strokeStyle = col; g.globalAlpha = al; g.stroke();
    }
    g.globalAlpha = 1; g.restore();
    // travelling light sweep
    const sx = ((t * 0.18) % 1.6 - 0.3) * W;
    const sw = g.createLinearGradient(sx - 220, 0, sx + 220, 0);
    sw.addColorStop(0, "rgba(255,255,255,0)"); sw.addColorStop(0.5, "rgba(255,255,255,0.07)"); sw.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = sw; g.fillRect(0, 0, W, H);
    // wordmark
    g.textAlign = "center"; g.textBaseline = "middle";
    // Ambient, not a headline: the story's own headline sits over this wall in HTML.
    g.font = "700 92px Oswald, Arial Narrow, Arial";
    g.fillStyle = "rgba(255,255,255,0.34)"; g.fillText(L.label, cx, H * 0.56);
    g.fillStyle = L.a; g.globalAlpha = 0.6; g.fillRect(cx - 170, H * 0.56 + 60, 340, 5); g.globalAlpha = 1;
    // LED scan lines + pixel grid
    g.fillStyle = "rgba(0,0,0,0.22)"; for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1);
    tex.needsUpdate = true;
  };
  draw(0);
  return { tex, draw, setLook: (l: StudioLook) => { L = LOOKS[l]; } };
}

function deskPanelTex(look: StudioLook) {
  const L = LOOKS[look];
  return canvasTex(1024, 256, g => {
    const bg = g.createLinearGradient(0, 0, 0, 256); bg.addColorStop(0, "#151020"); bg.addColorStop(1, "#07050c");
    g.fillStyle = bg; g.fillRect(0, 0, 1024, 256);
    g.textAlign = "center"; g.textBaseline = "middle";
    g.font = "700 120px Oswald, Arial Narrow, Arial";
    // Laid out from the measured widths, so the two words never touch whichever font has loaded.
    const a = g.measureText("TKDL").width, b = g.measureText("LIVE").width, x0 = 512 - (a + 22 + b) / 2;
    g.textAlign = "left"; g.fillStyle = "#f4f1ea"; g.fillText("TKDL", x0, 132);
    g.fillStyle = L.a; g.fillText("LIVE", x0 + a + 22, 132);
    g.fillStyle = L.b; g.fillRect(250, 210, 524, 5);
  });
}

/** A soft light beam: brightest at the lamp, fading along its length and towards its edges. Additive, never lit. */
function beam(color: string, h: number, r: number) {
  const geo = new THREE.ConeGeometry(r, h, 40, 1, true); geo.translate(0, -h / 2, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, strength: { value: 0.12 } },
    vertexShader: "varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }",
    fragmentShader: "uniform vec3 color; uniform float strength; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float along = pow(vUv.y, 2.2); float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6); gl_FragColor = vec4(color, along * edge * strength); }",
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  return new THREE.Mesh(geo, mat);
}

export type StudioOptions = {
  look?: StudioLook;
  /** Recording only: don't run in real time; the caller advances time with step(). */
  manualClock?: boolean;
  presenters: Record<StudioPresenter, string>;
  /** The channel home puts its title on the left: on a wide screen, frame the desk to the right of it. */
  titleOnLeft?: boolean;
  /** Called with the canvas once it's in the page; mostly for tests. */
  onReady?: () => void;
};

export function buildStudio(el: HTMLElement, opts: StudioOptions) {
  let look: StudioLook = opts.look ?? "main";
  let virtualNow = 0;
  const clock = () => (opts.manualClock ? virtualNow : performance.now());
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  const w0 = el.clientWidth || 1, h0 = el.clientHeight || 1;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(w0, h0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0; renderer.outputColorSpace = THREE.SRGBColorSpace;
  el.appendChild(renderer.domElement);
  renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";

  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x040309);
  scene.fog = new THREE.Fog(0x040309, 9, 22);
  scene.environment = studioEnvironment(renderer); scene.environmentIntensity = 0.35;
  const L = () => LOOKS[look];

  // ── Floor: glossy black with a dartboard inlay of light around the desk ──
  const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 96),
    new THREE.MeshPhysicalMaterial({ color: 0x07060b, roughness: 0.45, metalness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.3 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const accentMats: THREE.MeshBasicMaterial[] = [], goldMats: THREE.MeshBasicMaterial[] = [];
  const glow = (color: string, kind: "a" | "b", opacity = 1) => {
    const m = new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: opacity < 1, opacity });
    (kind === "a" ? accentMats : goldMats).push(m); return m;
  };
  const ring = (r0: number, r1: number, m: THREE.Material, y = 0.004) => {
    const o = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 160), m); o.rotation.x = -Math.PI / 2; o.position.set(0, y, -0.6); scene.add(o); return o;
  };
  ring(3.55, 3.62, glow(L().a, "a"));
  ring(3.95, 3.98, glow(L().b, "b", 0.8));
  ring(5.6, 5.66, glow(L().a, "a", 0.7));
  for (let i = 0; i < 20; i++) { // radial spokes between the rings, like the wires of a board
    const a = (i / 20) * Math.PI * 2;
    const s = new THREE.Mesh(new THREE.PlaneGeometry(0.025, 1.6), glow(L().b, "b", 0.35));
    s.rotation.x = -Math.PI / 2; s.rotation.z = a; s.position.set(Math.sin(a) * 4.8, 0.003, -0.6 + Math.cos(a) * 4.8); scene.add(s);
  }

  // ── The desk: a curved, glossy crescent with LED trim and the show's front panel ──
  const deskC = new THREE.Vector3(0, 0, -3.3), R_OUT = 3.5, R_IN = 2.75, SPAN = 0.62, DESK_H = 1.02;
  // Shape space: rotating by -90° about X sends shape +y to world -z and the extrusion to world +y,
  // so the arc is centred on shape angle -90° to bulge towards the camera (world +z).
  const crescent = (rOut: number, rIn: number, span: number) => {
    const s = new THREE.Shape(), c = -Math.PI / 2;
    s.absarc(0, 0, rOut, c - span, c + span, false);
    s.absarc(0, 0, rIn, c + span, c - span, true);
    return s;
  };
  const deskBody = new THREE.Mesh(new THREE.ExtrudeGeometry(crescent(R_OUT, R_IN, SPAN), { depth: DESK_H - 0.06, bevelEnabled: false, curveSegments: 64 }),
    new THREE.MeshPhysicalMaterial({ color: 0x0c0a12, roughness: 0.32, metalness: 0.5, clearcoat: 0.8 }));
  deskBody.rotation.x = -Math.PI / 2; deskBody.position.set(deskC.x, 0, deskC.z); scene.add(deskBody);
  const top = new THREE.Mesh(new THREE.ExtrudeGeometry(crescent(R_OUT + 0.08, R_IN - 0.05, SPAN + 0.03), { depth: 0.06, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2, curveSegments: 64 }),
    new THREE.MeshPhysicalMaterial({ color: 0x6f6b70, roughness: 0.55, metalness: 0.1, clearcoat: 0.3, clearcoatRoughness: 0.45 }));
  top.rotation.x = -Math.PI / 2; top.position.set(deskC.x, DESK_H - 0.06, deskC.z); scene.add(top);
  // front-face LED strips (top lip and kick)
  const arcStrip = (r: number, y: number, hgt: number, m: THREE.Material) => {
    const geo = new THREE.CylinderGeometry(r, r, hgt, 96, 1, true, -SPAN, SPAN * 2);
    const o = new THREE.Mesh(geo, m); o.position.set(deskC.x, y, deskC.z); scene.add(o); return o;
  };
  arcStrip(R_OUT + 0.005, DESK_H - 0.1, 0.03, glow(L().a, "a"));
  arcStrip(R_OUT + 0.005, 0.06, 0.04, glow(L().a, "a", 0.9));
  // the branded front panel
  const panelMat = new THREE.MeshBasicMaterial({ map: deskPanelTex(look), toneMapped: false });
  const panel = new THREE.Mesh(new THREE.CylinderGeometry(R_OUT + 0.01, R_OUT + 0.01, 0.5, 64, 1, true, -0.24, 0.48), panelMat);
  panel.position.set(deskC.x, 0.5, deskC.z); scene.add(panel);

  // ── LED video wall: a curved screen behind the desk ──
  const wall = makeWall(look);
  const WALL_R = 8.2, WALL_SPAN = 0.66;
  const wallMesh = new THREE.Mesh(new THREE.CylinderGeometry(WALL_R, WALL_R, 4.6, 96, 1, true, Math.PI - WALL_SPAN, WALL_SPAN * 2),
    new THREE.MeshBasicMaterial({ map: wall.tex, side: THREE.BackSide, toneMapped: false }));
  wallMesh.position.set(0, 3.05, 1.4); scene.add(wallMesh);
  wall.tex.wrapS = THREE.RepeatWrapping; wall.tex.repeat.x = -1; // BackSide mirrors; flip it back
  const bezel = new THREE.Mesh(new THREE.CylinderGeometry(WALL_R + 0.05, WALL_R + 0.05, 4.8, 96, 1, true, Math.PI - WALL_SPAN - 0.01, WALL_SPAN * 2 + 0.02),
    new THREE.MeshStandardMaterial({ color: 0x050409, roughness: 0.6, side: THREE.BackSide }));
  bezel.position.copy(wallMesh.position); scene.add(bezel);
  // LED under-glow strip along the bottom of the wall
  const wallLip = new THREE.Mesh(new THREE.CylinderGeometry(WALL_R - 0.02, WALL_R - 0.02, 0.05, 96, 1, true, Math.PI - WALL_SPAN, WALL_SPAN * 2), glow(L().a, "a"));
  wallLip.material.side = THREE.BackSide; wallLip.position.set(0, 0.72, 1.4); scene.add(wallLip);

  // ── Light towers either side ──
  const towerMat = new THREE.MeshStandardMaterial({ color: 0x0b0912, roughness: 0.4, metalness: 0.7 });
  for (const sx of [-1, 1]) for (const [x, z, hgt] of [[5.4, -4.2, 5.2], [6.6, -2.4, 4.4]] as const) {
    const tw = new THREE.Mesh(new THREE.BoxGeometry(0.5, hgt, 0.5), towerMat); tw.position.set(sx * x, hgt / 2, z); scene.add(tw);
    for (const off of [-0.18, 0.18]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.035, hgt - 0.3, 0.02), glow(off < 0 ? L().a : L().b, off < 0 ? "a" : "b"));
      strip.position.set(sx * x + off, hgt / 2, z + 0.26); scene.add(strip);
    }
  }

  // ── Overhead rig with beams ──
  const truss = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.07, 8, 96), new THREE.MeshStandardMaterial({ color: 0x1a1822, metalness: 0.9, roughness: 0.35 }));
  truss.rotation.x = Math.PI / 2; truss.position.set(0, 6.2, -1.2); scene.add(truss);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.025, 6, 160), glow(L().a, "a")); halo.rotation.x = Math.PI / 2; halo.position.set(0, 6.08, -1.2); scene.add(halo);
  const halo2 = new THREE.Mesh(new THREE.TorusGeometry(6.4, 0.02, 6, 160), glow(L().b, "b", 0.7)); halo2.rotation.x = Math.PI / 2; halo2.position.set(0, 6.6, -1.2); scene.add(halo2);
  const truss2 = new THREE.Mesh(new THREE.TorusGeometry(6.4, 0.06, 8, 120), truss.material); truss2.rotation.x = Math.PI / 2; truss2.position.set(0, 6.72, -1.2); scene.add(truss2);
  // a dark ceiling so the rig reads against something
  const ceil = new THREE.Mesh(new THREE.CircleGeometry(14, 64), new THREE.MeshStandardMaterial({ color: 0x07060c, roughness: 0.9 })); ceil.rotation.x = Math.PI / 2; ceil.position.y = 7.4; scene.add(ceil);
  const beams: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const x = Math.cos(a) * 4.2, z = -1.2 + Math.sin(a) * 4.2;
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.3, 16), new THREE.MeshStandardMaterial({ color: 0x111018, metalness: 0.8, roughness: 0.4 }));
    can.position.set(x, 6.0, z); scene.add(can);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.11, 20), glow(i % 2 ? L().b : "#ffffff", "b"));
    lens.rotation.x = Math.PI / 2; lens.position.set(x, 5.84, z); scene.add(lens);
    const b = beam(i % 3 === 0 ? L().a : "#fff3dc", 6.2, 1.15); b.position.set(x, 5.84, z);
    b.lookAt(new THREE.Vector3(x * 0.25, 0, -0.6 + (z + 1.2) * 0.25)); b.rotateX(Math.PI / 2);
    scene.add(b); beams.push(b);
  }

  // ── Lights ──
  scene.add(new THREE.HemisphereLight(0x8890ff, 0x100810, 0.25));
  const key = new THREE.SpotLight(0xfff2e4, 60, 16, 0.55, 0.6, 1.6); key.position.set(0, 5.2, 4.2); key.target.position.set(0, 1.3, -0.6); scene.add(key, key.target);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 5; key.shadow.camera.near = 1; key.shadow.camera.far = 12;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; top.receiveShadow = true;
  // Portrait lighting for the hosts: a soft warm key from the left, a cooler fill from the right, and a hair light each.
  const soft = new THREE.DirectionalLight(0xfff1e4, 0.95); soft.position.set(-3, 3.2, 5); scene.add(soft);
  const fill = new THREE.DirectionalLight(0xc9d8ff, 0.5); fill.position.set(4, 1.9, 4); scene.add(fill);
  for (const x of [-0.86, 0.86]) { const hair = new THREE.SpotLight(0xfff0dd, 9, 2.6, 0.2, 0.9, 1.6); hair.position.set(x * 1.35, 3.1, -2.5); hair.target.position.set(x, 1.72, -0.95); scene.add(hair, hair.target); }
  const rimL = new THREE.PointLight(L().a, 18, 9, 2); rimL.position.set(-3, 2.8, -3.6); scene.add(rimL);
  const rimR = new THREE.PointLight(L().b, 10, 9, 2); rimR.position.set(3, 2.8, -3.6); scene.add(rimR);
  const wallWash = new THREE.PointLight(L().a, 10, 12, 2); wallWash.position.set(0, 2.2, -5); scene.add(wallWash);

  // ── Presenters: the photographic cutouts, brought to life ──
  // Each host is a finely divided card whose vertex shader bends the photo: the head turns, tilts
  // and nods around the neck, the shoulders rise with breathing, the body sways and leans. Two pose
  // photos are blended so expressions and gestures crossfade instead of snapping. Measured from the
  // art (all poses share it): neck ~52% up the frame, head top ~80%, hands 10–30%.
  const loader = new THREE.TextureLoader();
  const PRES_H = 1.9, PRES_W = PRES_H * 0.75;
  const texCache = new Map<string, THREE.Texture>();
  const loadTex = (src: string, done: (t: THREE.Texture) => void) => {
    const hit = texCache.get(src); if (hit) { done(hit); return; }
    loader.load(src, t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; texCache.set(src, t); done(t); });
  };
  const presenterVert = `
    uniform float uHeadRoll, uHeadTurn, uHeadNod, uBreath, uBodyRoll, uLean;
    varying vec2 vUv;
    void main(){
      vUv = uv;
      vec3 p = position;
      float v = uv.y;
      float H = ${PRES_H.toFixed(3)}, W = ${PRES_W.toFixed(3)};
      float neckY = (0.515 - 0.5) * H;
      float head = smoothstep(0.47, 0.57, v);
      float torso = smoothstep(0.12, 0.5, v) * (1.0 - head);
      // breathing: shoulders widen and lift a touch
      p.x *= 1.0 + uBreath * 0.010 * torso;
      p.y += uBreath * 0.010 * torso * H * 0.5;
      // head: roll about the neck, turn (slide + slight squash), nod (dip + foreshorten)
      vec2 q = vec2(p.x, p.y - neckY);
      float c = cos(uHeadRoll * head), s = sin(uHeadRoll * head);
      q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
      q.x += uHeadTurn * head * W * 0.045;
      q.x *= 1.0 - abs(uHeadTurn) * head * 0.035;
      q.y *= 1.0 - uHeadNod * head * 0.06;
      q.y -= uHeadNod * head * H * 0.012;
      p.xy = vec2(q.x, q.y + neckY);
      // whole body: sway about the hips and lean towards camera
      float up = (p.y + H * 0.5) / H;
      p.x += sin(uBodyRoll) * up * H * 0.35;
      p.z += uLean * up * 0.10;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`;
  const presenterFrag = `
    uniform sampler2D uA, uB; uniform float uMix, uTint, uHasA, uHasB;
    varying vec2 vUv;
    void main(){
      vec4 a = texture2D(uA, vUv) * uHasA, b = texture2D(uB, vUv) * uHasB;
      // Blend premultiplied so the two photos dissolve cleanly, with soft cut-out edges.
      vec3 rgb = mix(a.rgb * a.a, b.rgb * b.a, uMix);
      float al = mix(a.a, b.a, uMix);
      if (al < 0.02) discard;
      gl_FragColor = vec4(rgb / max(al, 0.0001) * uTint, smoothstep(0.08, 0.6, al));
    }`;
  type Host = {
    mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    pose: string; fadeT0: number; fadeMs: number; seed: number;
    // eased 0..1 states, so nothing ever jumps
    talk: number; listen: number; nodStart: number; nodNext: number; nodAmp: number;
  };
  const hosts = {} as Record<StudioPresenter, Host>;
  const presenterX: Record<StudioPresenter, number> = { left: -0.82, right: 0.82 };
  const HANDS_V = 0.13; // where the hands meet the desk
  const baseY = DESK_H - 0.06 + PRES_H / 2 - HANDS_V * PRES_H;
  for (const id of ["left", "right"] as const) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uA: { value: null }, uB: { value: null }, uHasA: { value: 0 }, uHasB: { value: 0 }, uMix: { value: 0 }, uTint: { value: 1 },
        uHeadRoll: { value: 0 }, uHeadTurn: { value: 0 }, uHeadNod: { value: 0 }, uBreath: { value: 0 }, uBodyRoll: { value: 0 }, uLean: { value: 0 } },
      vertexShader: presenterVert, fragmentShader: presenterFrag, transparent: true, depthWrite: true,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(PRES_W, PRES_H, 30, 48), mat);
    m.position.set(presenterX[id], baseY, -0.5);
    m.rotation.y = id === "left" ? 0.12 : -0.12;
    scene.add(m);
    hosts[id] = { mesh: m, pose: "", fadeT0: 0, fadeMs: 300, seed: id === "left" ? 0.3 : 2.1, talk: 0, listen: 0, nodStart: -1e9, nodNext: 0, nodAmp: 0 };
  }
  /** Change a host's pose photo: instantly on a camera cut (the edit hides it), otherwise a slow dissolve. */
  const setPresenter = (id: StudioPresenter, src: string, o: { instant?: boolean } = {}) => {
    const h = hosts[id]; if (h.pose === src) return; h.pose = src;
    loadTex(src, t => {
      if (h.pose !== src) return;
      const u = h.mesh.material.uniforms;
      if (!u.uHasA.value || o.instant) { u.uA.value = t; u.uHasA.value = 1; u.uHasB.value = 0; u.uMix.value = 0; return; }
      if (u.uHasB.value && u.uMix.value > 0.5) u.uA.value = u.uB.value;
      u.uB.value = t; u.uHasB.value = 1; u.uMix.value = 0; h.fadeT0 = clock(); h.fadeMs = 700;
    });
  };
  setPresenter("left", opts.presenters.left); setPresenter("right", opts.presenters.right);
  let speaker: StudioPresenter | null = null;

  // ── The 3D hosts: seated at the desk, turned slightly towards each other ──
  let people: Hosts3D | null = null, line: { id: StudioPresenter; text: string; ms: number; at: number } | null = null;
  const states: Record<StudioPresenter, PresenterState> = { left: "listening", right: "listening" };
  if (!isLite()) {
    loadHosts3D(scene, { left: { x: -0.86, y: -0.385, z: -0.9, yaw: 0.2 }, right: { x: 0.86, y: -0.385, z: -0.9, yaw: -0.2 } }, clock).then(p => {
      if (disposed) { for (const o of p.objects) scene.remove(o); return; }
      people = p; for (const id of ["left", "right"] as const) { hosts[id].mesh.visible = false; p.setState(id, states[id]); }
      if (line) p.say(line.id, line.text, line.ms - (clock() - line.at), clock());
      el.dataset.hosts = "3d";
    }).catch(() => { el.dataset.hosts = "cards"; });
  }

  // ── Camera & shots ──
  const camera = new THREE.PerspectiveCamera(50, w0 / h0, 0.05, 60);
  const portrait = () => camera.aspect < 0.8;
  const frameFor = (W: number, H: number) => { if (opts.titleOnLeft && W / H > 1.3) camera.setViewOffset(W, H, -W * 0.2, 0, W, H); else camera.clearViewOffset(); };
  frameFor(w0, h0);
  const SHOTS: Record<StudioShot, () => { pos: THREE.Vector3; target: THREE.Vector3; fov: number }> = {
    wide:  () => portrait() ? { pos: new THREE.Vector3(0, 2.3, 8.6), target: new THREE.Vector3(0, 2.0, -1.5), fov: 62 } : { pos: new THREE.Vector3(0, 2.1, 7.2), target: new THREE.Vector3(0, 1.7, -1.5), fov: 46 },
    two:   () => portrait() ? { pos: new THREE.Vector3(0, 1.75, 4.5), target: new THREE.Vector3(0, 1.62, -0.9), fov: 59 } : { pos: new THREE.Vector3(0, 1.68, 3.7), target: new THREE.Vector3(0, 1.5, -0.9), fov: 38 },
    left:  () => portrait() ? { pos: new THREE.Vector3(-0.1, 1.62, 1.75), target: new THREE.Vector3(-0.86, 1.52, -0.9), fov: 40 } : { pos: new THREE.Vector3(0.05, 1.62, 1.6), target: new THREE.Vector3(-0.72, 1.43, -0.9), fov: 32 },
    right: () => portrait() ? { pos: new THREE.Vector3(0.1, 1.62, 1.75), target: new THREE.Vector3(0.86, 1.52, -0.9), fov: 40 } : { pos: new THREE.Vector3(-0.05, 1.62, 1.6), target: new THREE.Vector3(0.72, 1.43, -0.9), fov: 32 },
    wall:  () => portrait() ? { pos: new THREE.Vector3(0, 2.4, 3.4), target: new THREE.Vector3(0, 3.2, -6), fov: 60 } : { pos: new THREE.Vector3(0, 2.3, 3.2), target: new THREE.Vector3(0, 3.0, -6), fov: 48 },
    orbit: () => portrait() ? { pos: new THREE.Vector3(3.2, 2.1, 6.4), target: new THREE.Vector3(0, 1.8, -1.2), fov: 58 } : { pos: new THREE.Vector3(3.6, 2.0, 5.6), target: new THREE.Vector3(0, 1.6, -1.2), fov: 44 },
  };
  let shot: StudioShot = "wide";
  const cur = { pos: SHOTS.wide().pos.clone(), target: SHOTS.wide().target.clone(), fov: SHOTS.wide().fov };
  let move: { from: typeof cur; to: ReturnType<(typeof SHOTS)["wide"]>; t0: number; dur: number } | null = null;
  const setShot = (s: StudioShot, opts2: { cut?: boolean; duration?: number } = {}) => {
    shot = s; const to = SHOTS[s]();
    if (opts2.cut) { cur.pos.copy(to.pos); cur.target.copy(to.target); cur.fov = to.fov; move = null; return; }
    move = { from: { pos: cur.pos.clone(), target: cur.target.clone(), fov: cur.fov }, to, t0: clock(), dur: opts2.duration ?? 1600 };
  };

  // ── Post ──
  // The hosts are real geometry, so the picture needs proper edge smoothing (the cut-outs had soft edges of their own).
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(w0, h0, { type: THREE.HalfFloatType, samples: isLite() ? 0 : 4 }));
  composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w0, h0);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(w0 / 2, h0 / 2), 0.42, 0.5, 0.85); composer.addPass(bloom);
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null }, amount: { value: 0.5 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform sampler2D tDiffuse; uniform float amount; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - 0.5; float v = smoothstep(0.9, 0.25, length(d * vec2(1.0, 1.1))); c.rgb *= mix(1.0 - amount, 1.0, v); gl_FragColor = c; }",
  }));
  composer.addPass(new OutputPass());

  const setLook = (l: StudioLook) => {
    look = l; wall.setLook(l);
    for (const m of accentMats) m.color.set(LOOKS[l].a);
    for (const m of goldMats) m.color.set(LOOKS[l].b);
    rimL.color.set(LOOKS[l].a); rimR.color.set(LOOKS[l].b); wallWash.color.set(LOOKS[l].a);
    const old = panelMat.map; panelMat.map = deskPanelTex(l); panelMat.needsUpdate = true; old?.dispose();
  };

  // ── Host motion: idle life for both, talking body language for the speaker, attention for the listener ──
  const smooth = (x: number) => x * x * (3 - 2 * x);
  let lastHostT = -1;
  const animateHosts = (t: number, now: number) => {
    const dt = lastHostT < 0 ? 0.016 : Math.min(0.1, t - lastHostT); lastHostT = t;
    const ease = (cur: number, target: number, secs: number) => cur + (target - cur) * (1 - Math.exp(-dt / secs));
    for (const id of ["left", "right"] as const) {
      const h = hosts[id], u = h.mesh.material.uniforms, k = h.seed;
      const talking = speaker === id, listening = speaker !== null && !talking;
      h.talk = ease(h.talk, talking ? 1 : 0, 0.6);
      h.listen = ease(h.listen, listening ? 1 : 0, 0.8);
      if (u.uHasB.value && u.uMix.value < 1) u.uMix.value = Math.min(1, (now - h.fadeT0) / h.fadeMs);
      // Nods: slow and soft. The speaker every few seconds, the listener rarely.
      if (now > h.nodNext) {
        h.nodStart = now; h.nodAmp = talking ? 0.45 + Math.random() * 0.25 : listening ? 0.3 : 0;
        h.nodNext = now + (talking ? 2600 + Math.random() * 2200 : 5000 + Math.random() * 5000);
      }
      const nk = Math.min(1, Math.max(0, (now - h.nodStart) / 1100));
      const nod = h.nodAmp * (1 - Math.cos(nk * Math.PI * 2)) / 2; // down and back up, eased both ways
      const toward = id === "left" ? 1 : -1;
      // Gentle layered drift (incommensurate slow sines read as natural, never periodic).
      const drift = (a: number, b: number, c: number) => Math.sin(t * a + k) * 0.6 + Math.sin(t * b + k * 1.7) * 0.3 + Math.sin(t * c + k * 2.3) * 0.1;
      u.uHeadTurn.value = drift(0.21, 0.37, 0.61) * (0.18 + h.talk * 0.14) + h.listen * toward * 0.45;
      u.uHeadRoll.value = drift(0.17, 0.29, 0.53) * (0.008 + h.talk * 0.008) - h.listen * toward * 0.018;
      u.uHeadNod.value = nod + drift(0.13, 0.23, 0.41) * 0.05;
      u.uBreath.value = smooth(0.5 + 0.5 * Math.sin(t * (1.05 + h.talk * 0.35) + k)) * 2 - 1;
      u.uBodyRoll.value = drift(0.11, 0.19, 0.31) * 0.004;
      u.uLean.value = h.talk * (0.45 + drift(0.15, 0.27, 0.45) * 0.12);
      const tint = speaker === null || talking ? 1 : 0.82; u.uTint.value = ease(u.uTint.value, tint, 0.5);
    }
  };

  let frame = 0, disposed = false; const t0 = clock(); let lastWall = -1, lastFrame = clock();
  const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  const loop = () => {
    if (disposed) return;
    const now = clock(), t = (now - t0) / 1000;
    if (move) {
      const k = Math.min(1, (now - move.t0) / move.dur), e = ease(k);
      cur.pos.lerpVectors(move.from.pos, move.to.pos, e); cur.target.lerpVectors(move.from.target, move.to.target, e); cur.fov = move.from.fov + (move.to.fov - move.from.fov) * e;
      if (k >= 1) move = null;
    }
    // A slow handheld-ish drift so the set never looks like a still.
    camera.position.set(cur.pos.x + Math.sin(t * 0.21) * 0.12, cur.pos.y + Math.sin(t * 0.17) * 0.04, cur.pos.z + Math.sin(t * 0.13) * 0.08);
    camera.lookAt(cur.target); if (camera.fov !== cur.fov) { camera.fov = cur.fov; camera.updateProjectionMatrix(); }
    const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000)); lastFrame = now;
    if (people) people.update(dt, now, speaker, camera.position); else animateHosts(t, now);
    for (let i = 0; i < beams.length; i++) ((beams[i].material as THREE.ShaderMaterial).uniforms.strength.value = 0.09 + 0.05 * (0.5 + 0.5 * Math.sin(t * 0.7 + i * 1.3)));
    if (now - lastWall > 66) { wall.draw(t); lastWall = now; }
    composer.render(); if (!opts.manualClock) frame = requestAnimationFrame(loop);
  };
  setShot("wide", { cut: true });
  loop(); opts.onReady?.();

  const onResize = () => {
    const W2 = el.clientWidth || 1, H2 = el.clientHeight || 1;
    renderer.setSize(W2, H2); composer.setSize(W2, H2); bloom.resolution.set(W2 / 2, H2 / 2);
    camera.aspect = W2 / H2; frameFor(W2, H2); camera.updateProjectionMatrix(); setShot(shot, { cut: true });
  };
  const ro = new ResizeObserver(onResize); ro.observe(el);

  const dispose = () => {
    disposed = true; cancelAnimationFrame(frame); ro.disconnect();
    scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry?.dispose(); for (const mat of ([] as THREE.Material[]).concat(m.material)) { for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose(); mat.dispose(); } } });
    composer.dispose(); scene.environment?.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
  };
  return {
    dispose, setShot, setLook,
    setSpeaker: (s: StudioPresenter | null) => { speaker = s; },
    setPresenter,
    /** The pose the director wants, and the line being read (drives the lips). */
    setHostState: (id: StudioPresenter, state: PresenterState) => { states[id] = state; people?.setState(id, state); },
    say: (id: StudioPresenter, text: string, holdMs: number) => { line = { id, text, ms: holdMs, at: clock() }; people?.say(id, text, holdMs, clock()); },
    /** Recording only (manualClock): advance time and draw one frame. */
    step: (ms: number) => { virtualNow += ms; loop(); },
  };
}
export type Studio = ReturnType<typeof buildStudio>;
