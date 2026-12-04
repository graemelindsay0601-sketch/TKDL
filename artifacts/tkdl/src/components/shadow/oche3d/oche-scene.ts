// The Shadow replay's 3D oche: a lit regulation board on a dark wall, a raised oche, and two
// "shadow" figures (dark bodies with a glow in each player's colour) taking turns to throw. Darts fly
// in an arc and land in their recorded bed (see landing.ts). Camera cuts like TV: a wide shot from
// behind the thrower, and a board close-up for the big moments. Everything is built in code.
import * as THREE from "three";
import { BOARD, SEGMENTS, dartSeed, landing, segmentAngle, type ReplayDart } from "./landing";

export type OcheShot = "wide" | "board";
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
    const dark = "#141414", light = "#efe3c4", red = "#c8202a", green = "#14824a";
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

/** A dark wall with a soft brick texture and a vignette. */
function wallTexture() {
  return canvasTex(1024, (g, s) => {
    g.fillStyle = "#121016"; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 32) for (let x = (y / 32) % 2 ? -32 : 0; x < s; x += 64) {
      g.fillStyle = `hsl(260 8% ${7 + Math.random() * 3}%)`; g.fillRect(x + 2, y + 2, 60, 28);
    }
  });
}

/**
 * A "shadow" player: a properly proportioned person (about 1.78m) in a dark, softly lit material with
 * a glow in the player's colour. Stands side-on like a right-handed thrower: right foot forward,
 * right shoulder towards the board. The throwing arm has a shoulder and an elbow joint; setArm()
 * poses it (fold 0 = arm straight at the board, ~2.3 = elbow cocked with the dart by the eye).
 */
function makeFigure(colour: number) {
  const g = new THREE.Group();
  // One dark, slightly glossy material for the whole body, lit at its edges by a rim light in the
  // player's colour (a fresnel term added to the emissive), so the figure reads as one silhouette.
  const rim = { value: 0.9 };
  const body = new THREE.MeshStandardMaterial({ color: 0x0a0a0e, roughness: 0.42, metalness: 0.25 });
  body.onBeforeCompile = sh => {
    sh.uniforms.uRim = { value: new THREE.Color(colour) }; sh.uniforms.uRimStrength = rim;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uRim;\nuniform float uRimStrength;")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        float fres = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.4);
        totalEmissiveRadiance += uRim * (fres * 1.25 + 0.012) * uRimStrength;`);
  };
  const add = (geo: THREE.BufferGeometry, parent: THREE.Object3D, at: [number, number, number] = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, body); m.position.set(...at); parent.add(m);
    return m;
  };
  const joint = (r: number, parent: THREE.Object3D, at: [number, number, number]) => add(new THREE.SphereGeometry(r, 16, 12), parent, at);
  /** A tapered limb hanging down (-y) from its parent's origin. */
  const down = (r0: number, r1: number, len: number) => new THREE.CylinderGeometry(r0, r1, len, 16).translate(0, -len / 2, 0);
  /** A tapered limb reaching forward (-z) from its parent's origin. */
  const fwd = (r0: number, r1: number, len: number) => new THREE.CylinderGeometry(r1, r0, len, 16).rotateX(-Math.PI / 2).translate(0, 0, -len / 2);

  const turn = 0.55; // side-on: right shoulder towards the board
  const torso = new THREE.Group(); torso.position.y = 0.98; torso.rotation.y = turn; g.add(torso);
  const lean = new THREE.Group(); lean.rotation.x = -0.1; torso.add(lean);
  // pelvis + torso (a lathe profile: hips, waist, chest, shoulders), flattened front to back
  add(new THREE.SphereGeometry(0.15, 20, 14).scale(1, 0.7, 0.68), lean, [0, 0.02, 0]);
  const profile = [[0.13, 0], [0.125, 0.1], [0.135, 0.2], [0.16, 0.32], [0.175, 0.42], [0.17, 0.48], [0.12, 0.535], [0.05, 0.56]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  add(new THREE.LatheGeometry(profile, 28).scale(1, 1, 0.62), lean, [0, 0.02, 0]);
  add(new THREE.CylinderGeometry(0.045, 0.055, 0.1, 14), lean, [0, 0.6, 0]);              // neck
  add(new THREE.SphereGeometry(0.1, 22, 16).scale(0.86, 1.08, 0.98), lean, [0, 0.74, -0.01]); // head
  // legs (hip -> knee -> ankle) and feet; right foot forward at the oche
  const leg = (x: number, forward: number) => {
    const hip = new THREE.Group(); hip.position.set(x, 0, 0); hip.rotation.x = forward; torso.add(hip);
    add(down(0.085, 0.062, 0.46), hip); joint(0.056, hip, [0, -0.46, 0]);
    const knee = new THREE.Group(); knee.position.y = -0.46; knee.rotation.x = -forward * 0.4; hip.add(knee);
    add(down(0.055, 0.04, 0.45), knee);
    add(new THREE.CapsuleGeometry(0.04, 0.16, 4, 10).rotateX(Math.PI / 2), knee, [0, -0.47, -0.06]);
  };
  leg(0.095, 0.12); leg(-0.095, -0.16);
  // resting (left) arm, hanging
  const lShoulder = new THREE.Group(); lShoulder.position.set(-0.19, 0.47, 0); lShoulder.rotation.z = -0.12; lean.add(lShoulder);
  joint(0.055, lShoulder, [0, 0, 0]); add(down(0.05, 0.04, 0.29), lShoulder); joint(0.04, lShoulder, [0, -0.29, 0]);
  add(down(0.04, 0.032, 0.26), lShoulder, [0, -0.29, 0]); joint(0.036, lShoulder, [0, -0.56, 0]);
  // throwing (right) arm: the shoulder group faces the board whatever the stance
  const shoulder = new THREE.Group(); shoulder.position.set(0.19, 0.47, 0); shoulder.rotation.y = -turn; lean.add(shoulder);
  const aim = new THREE.Group(); shoulder.add(aim);
  joint(0.056, aim, [0, 0, 0]); add(fwd(0.05, 0.042, 0.29), aim);
  const elbow = new THREE.Group(); elbow.position.z = -0.29; aim.add(elbow);
  joint(0.042, elbow, [0, 0, 0]); add(fwd(0.04, 0.032, 0.26), elbow);
  const hand = new THREE.Group(); hand.position.z = -0.27; elbow.add(hand);
  add(new THREE.SphereGeometry(0.038, 14, 10).scale(0.9, 1.1, 1.2), hand);
  const held = makeDart(colour); held.scale.setScalar(1.1); held.position.set(0, 0.02, -0.02); hand.add(held);
  // soft contact shadow
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.45, 28), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.5, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.003; g.add(blob);

  /** lift: upper arm angle above level (radians); fold: elbow bend; holding: dart in hand. */
  const setArm = (lift: number, fold: number, holding: boolean) => {
    aim.rotation.x = lift; elbow.rotation.x = fold;
    held.visible = holding; held.rotation.x = -(lift + fold); // the dart keeps pointing at the board
  };
  setArm(-1.4, 0.2, false);
  // Darts shirt: the player's name across the back, in their colour, like the pros.
  const nameTex = { tex: null as THREE.CanvasTexture | null };
  const back = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.075), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
  back.position.set(0, 0.4, 0.108); lean.add(back); // just off the back of the shirt (the back faces +z)
  const setName = (name: string) => {
    nameTex.tex?.dispose();
    const t = canvasTex(512, (c, n) => {
      c.clearRect(0, 0, n, n); c.textAlign = "center"; c.textBaseline = "middle";
      c.font = `700 ${n * 0.2}px "Oswald", "Arial Narrow", sans-serif`; c.fillStyle = "#" + new THREE.Color(colour).getHexString();
      c.shadowColor = c.fillStyle; c.shadowBlur = n * 0.03;
      const word = name.toUpperCase().slice(0, 12); let size = n * 0.2;
      while (c.measureText(word).width > n * 0.94 && size > 20) { size -= 4; c.font = `700 ${size}px "Oswald", "Arial Narrow", sans-serif`; }
      c.fillText(word, n / 2, n / 2);
    });
    t.repeat.set(1, 0.25); t.offset.set(0, 0.375); nameTex.tex = t;
    (back.material as THREE.MeshBasicMaterial).map = t; (back.material as THREE.MeshBasicMaterial).needsUpdate = true;
  };
  // Shadow smoke: soft wisps rising off the body, stronger on the player at the oche.
  const N = 46, pos = new Float32Array(N * 3), life = new Float32Array(N), speed = new Float32Array(N);
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const smoke = new THREE.Points(geo, new THREE.PointsMaterial({ color: colour, size: 0.2, map: puffTexture(), transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
  smoke.frustumCulled = false; g.add(smoke);
  const spawn = (i: number) => {
    const part = Math.random(); // head, shoulders or back
    const y = part < 0.25 ? 1.72 + Math.random() * 0.08 : part < 0.6 ? 1.42 + Math.random() * 0.06 : 1.0 + Math.random() * 0.4;
    const w = part < 0.25 ? 0.08 : 0.2;
    pos.set([(Math.random() - 0.5) * w * 2, y, (Math.random() - 0.5) * 0.18], i * 3); life[i] = Math.random(); speed[i] = 0.18 + Math.random() * 0.22;
  };
  for (let i = 0; i < N; i++) spawn(i);
  const tickSmoke = (dt: number, strength: number) => {
    for (let i = 0; i < N; i++) {
      life[i] += dt * speed[i] * 0.9;
      if (life[i] > 1) { spawn(i); life[i] = 0; }
      pos[i * 3 + 1] += dt * speed[i] * 0.55; pos[i * 3] += Math.sin(life[i] * 6 + i) * dt * 0.04;
    }
    geo.attributes.position.needsUpdate = true;
    (smoke.material as THREE.PointsMaterial).opacity = 0.16 * strength * (0.6 + 0.4 * Math.sin(performance.now() / 700));
  };
  return { group: g, setArm, setName, tickSmoke, rim };
}

/** A steel-tip dart pointing along -z, tip at the origin. */
function makeDart(colour: number) {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xd8dce3, metalness: 1, roughness: 0.25 });
  const tungsten = new THREE.MeshStandardMaterial({ color: 0x6d727c, metalness: 0.9, roughness: 0.35 });
  const shaftM = new THREE.MeshStandardMaterial({ color: 0x15151a, metalness: 0.3, roughness: 0.4 });
  const flightM = new THREE.MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: 0.35, side: THREE.DoubleSide, roughness: 0.5 });
  const along = (m: THREE.Mesh, z: number) => { m.rotation.x = Math.PI / 2; m.position.z = z; g.add(m); return m; };
  along(new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0002, 0.032, 8), steel), 0.016);
  along(new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0036, 0.05, 14), tungsten), 0.057);
  along(new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0028, 0.038, 10), shaftM), 0.101);
  const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.lineTo(0.017, 0.012); shape.lineTo(0.017, 0.036); shape.lineTo(0, 0.036);
  for (let i = 0; i < 4; i++) {
    // Each flight is a fin standing out from the shaft: stand the shape up along the dart's axis
    // (shape y -> +z), then turn it round the axis. Order ZXY applies X first, then Z.
    const f = new THREE.Mesh(new THREE.ShapeGeometry(shape), flightM);
    f.rotation.order = "ZXY"; f.rotation.set(Math.PI / 2, 0, (i * Math.PI) / 2); f.position.z = 0.108; g.add(f);
  }
  return g;
}

export function buildOche(el: HTMLElement, opts: { manualClock?: boolean } = {}) {
  let virtualNow = 0;
  const now = () => (opts.manualClock ? virtualNow : performance.now());
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(el.clientWidth || 1, el.clientHeight || 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  el.appendChild(renderer.domElement);

  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x07060b); scene.fog = new THREE.Fog(0x07060b, 6, 14);
  scene.add(new THREE.HemisphereLight(0x8c88a8, 0x0a0a0f, 0.35));

  // wall + floor + oche
  const wallTex = wallTexture(); wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping; wallTex.repeat.set(3, 2);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(9, 5), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 }));
  wall.position.set(0, 2.5, -0.02); scene.add(wall);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 10), new THREE.MeshStandardMaterial({ color: 0x0d0c11, roughness: 0.35, metalness: 0.4 }));
  floor.rotation.x = -Math.PI / 2; floor.position.z = 4; scene.add(floor);
  const oche = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.038, 0.05), new THREE.MeshStandardMaterial({ color: 0xd6b25b, metalness: 0.7, roughness: 0.3, emissive: 0x3a2a08 }));
  oche.position.set(0, 0.019, OCHE_Z); scene.add(oche);
  // a mat between the oche and the board
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(0.9, OCHE_Z + 0.6), new THREE.MeshStandardMaterial({ color: 0x16131d, roughness: 0.9 }));
  mat.rotation.x = -Math.PI / 2; mat.position.set(0, 0.003, (OCHE_Z + 0.6) / 2); scene.add(mat);

  // the board, its surround and a ring light
  const board = new THREE.Mesh(new THREE.CircleGeometry(BOARD.surround, 96), new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 1, metalness: 0 }));
  board.position.set(0, BOARD_Y, 0.02); scene.add(board);
  const cabinet = new THREE.Mesh(new THREE.CylinderGeometry(BOARD.surround + 0.03, BOARD.surround + 0.03, 0.04, 96, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x1a1a1f, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide }));
  cabinet.rotation.x = Math.PI / 2; cabinet.position.set(0, BOARD_Y, 0.02); scene.add(cabinet);
  const ringLight = new THREE.Mesh(new THREE.TorusGeometry(BOARD.surround + 0.05, 0.012, 12, 96), new THREE.MeshBasicMaterial({ color: 0xfff3d6 }));
  ringLight.position.set(0, BOARD_Y, 0.05); scene.add(ringLight);
  const boardLight = new THREE.SpotLight(0xfff4e4, 7, 4, 0.5, 0.6, 1.4); boardLight.position.set(0, BOARD_Y + 0.25, 0.9);
  boardLight.target = board; scene.add(boardLight, boardLight.target);
  const ocheLight = new THREE.SpotLight(0xb9b4ff, 14, 7, 0.55, 0.8, 1.2); ocheLight.position.set(0, 3.6, OCHE_Z + 0.6);
  const ocheTarget = new THREE.Object3D(); ocheTarget.position.set(0, 0, OCHE_Z + 0.2); scene.add(ocheTarget); ocheLight.target = ocheTarget; scene.add(ocheLight);
  const rim = [0, 1].map(p => { const l = new THREE.PointLight(PLAYER_COLORS[p], 0, 3.5, 1.6); scene.add(l); return l; });

  // stage dressing: LED strips each side of the board, a lit sign above it, light beams from the rig
  const ledMat = new THREE.MeshBasicMaterial({ color: 0x8b5cf6 });
  for (const x of [-0.75, -0.62, 0.62, 0.75]) { const strip = new THREE.Mesh(new THREE.BoxGeometry(0.035, 2.2, 0.02), ledMat); strip.position.set(x, 1.75, 0.0); scene.add(strip); }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.28), new THREE.MeshBasicMaterial({ transparent: true, map: canvasTex(512, (g2, n) => {
    g2.clearRect(0, 0, n, n); g2.fillStyle = "#f4f1ea"; g2.textAlign = "center"; g2.textBaseline = "middle";
    g2.font = `700 ${n * 0.26}px "Oswald", "Arial Narrow", sans-serif`; g2.shadowColor = "#a78bfa"; g2.shadowBlur = n * 0.05;
    g2.fillText("TKDL", n / 2, n / 2); }) }));
  sign.scale.set(1, 4, 1); sign.geometry = new THREE.PlaneGeometry(0.9, 0.9 / 4 * 1); sign.position.set(0, BOARD_Y + 0.55, 0.01); scene.add(sign);
  const beamTex = canvasTex(256, (g2, n) => { const gr = g2.createLinearGradient(0, 0, 0, n); gr.addColorStop(0, "rgba(255,255,255,0.55)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g2.fillStyle = gr; g2.fillRect(0, 0, n, n); });
  for (const [x, z, c] of [[-1.6, 1.2, 0x7c5cff], [1.6, 1.2, 0x7c5cff], [-0.9, 3.2, 0x38e1ff], [0.9, 3.2, 0xff4fa3]] as const) {
    const beamGeo = new THREE.ConeGeometry(0.55, 4, 24, 1, true).translate(0, -2, 0);
    const beamM = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: c, map: beamTex, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    beamM.position.set(x, 4.2, z); beamM.rotation.z = x > 0 ? 0.12 : -0.12; scene.add(beamM);
  }

  // players
  const figures = [makeFigure(PLAYER_COLORS[0]), makeFigure(PLAYER_COLORS[1])];
  figures.forEach(f => scene.add(f.group));
  const SPOT_THROW = new THREE.Vector3(-0.3, 0, OCHE_Z + 0.3), SPOT_WAIT = [new THREE.Vector3(-1.25, 0, OCHE_Z + 1.5), new THREE.Vector3(1.15, 0, OCHE_Z + 1.25)];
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
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0, depthWrite: false }));
    m.position.set(0, BOARD_Y, 0.021); scene.add(m);
    return m;
  };
  let glows: { m: THREE.Mesh; at: number }[] = [];

  // darts currently in the board
  type Flying = { obj: THREE.Group; from: THREE.Vector3; to: THREE.Vector3; start: number; dur: number; tilt: THREE.Euler; done: boolean };
  let darts: Flying[] = [];
  let armThrowAt = -1e9;
  let throwing = false; // still has darts to throw this visit

  // cameras
  const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 40);
  let shot: OcheShot = "wide"; let shotStart = now();
  const SHOTS: Record<OcheShot, { pos: THREE.Vector3; look: THREE.Vector3; fov: number; drift: THREE.Vector3 }> = {
    wide: { pos: new THREE.Vector3(1.05, 2.05, OCHE_Z + 4.3), look: new THREE.Vector3(-0.32, 1.35, 1.3), fov: 34, drift: new THREE.Vector3(-0.12, 0, -0.35) },
    board: { pos: new THREE.Vector3(0.035, BOARD_Y + 0.07, 0.8), look: new THREE.Vector3(0, BOARD_Y, 0), fov: 34, drift: new THREE.Vector3(-0.02, 0, -0.06) },
  };

  const resize = () => { const w = el.clientWidth || 1, h = el.clientHeight || 1; renderer.setSize(w, h); camera.aspect = w / h;
    // Portrait phones: widen the view so the board and the thrower both fit.
    camera.userData.portrait = h > w; camera.updateProjectionMatrix(); };
  resize();
  const ro = new ResizeObserver(resize); ro.observe(el);

  let lastT = now();
  const ease = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
  function frame() {
    const t = now();
    // camera with a slow push-in
    const s = SHOTS[shot], k = Math.min(1, (t - shotStart) / 6000);
    camera.position.copy(s.pos).addScaledVector(s.drift, k);
    // Portrait phones: pull the board close-up back so the whole board fits the narrow screen.
    if (camera.userData.portrait && shot === "board") camera.position.sub(s.look).multiplyScalar(1.55).add(s.look);
    camera.fov = s.fov * (camera.userData.portrait ? (shot === "wide" ? 1.35 : 1.3) : 1); camera.updateProjectionMatrix();
    camera.lookAt(s.look);
    // walking
    const w = ease((t - walkStart) / WALK_MS);
    figures.forEach((f, i) => { figPos[i].lerpVectors(figFrom[i], figTo[i], w); f.group.position.copy(figPos[i]);
      f.group.position.y = Math.abs(Math.sin(w * Math.PI * 3)) * 0.02 * (w < 1 ? 1 : 0);
      // idle sway
      f.group.rotation.z = Math.sin(t / 900 + i) * 0.01;
      f.rim.value = i === active ? 1 + Math.sin(t / 380) * 0.08 : 0.45;
      f.tickSmoke(Math.min(0.05, (t - lastT) / 1000), i === active ? 1 : 0.35); });
    lastT = t;
    // throwing arm: cocked by the eye, snaps forward on release, recovers
    // Throw: from the set position (elbow cocked, dart by the eye) the forearm snaps forward to
    // release, the arm follows through towards the board, then comes back up for the next dart.
    const act = figures[active], a = (t - armThrowAt) / 1000;
    if (a < 0 || a > 0.7) act.setArm(0.12, 2.25, throwing);
    else if (a < 0.12) act.setArm(0.12, 2.25 + ease(a / 0.12) * 0.25, true);            // draw back
    else if (a < 0.24) act.setArm(0.12 - ease((a - 0.12) / 0.12) * 0.2, 2.5 * (1 - ease((a - 0.12) / 0.12)), a < 0.2); // release
    else if (a < 0.45) act.setArm(-0.08 - ease((a - 0.24) / 0.21) * 0.12, 0, false);   // follow-through
    else act.setArm(-0.2 + ease((a - 0.45) / 0.25) * 0.32, ease((a - 0.45) / 0.25) * 2.25, throwing); // back to set
    figures[1 - active].setArm(-1.4, 0.2, false);
    rim.forEach((l, i) => { l.intensity = i === active ? 3 : 0; l.position.set(figPos[i].x, 1.6, figPos[i].z + 0.6); });
    // darts in flight
    for (const d of darts) {
      const p = Math.min(1, (t - d.start) / d.dur);
      if (p <= 0) { d.obj.visible = false; continue; }
      d.obj.visible = true;
      const pos = new THREE.Vector3().lerpVectors(d.from, d.to, p); pos.y += Math.sin(p * Math.PI) * 0.16;
      if (p < 1) {
        const ahead = new THREE.Vector3().lerpVectors(d.from, d.to, Math.min(1, p + 0.02)); ahead.y += Math.sin(Math.min(1, p + 0.02) * Math.PI) * 0.16;
        d.obj.position.copy(pos); d.obj.lookAt(ahead); d.obj.rotateY(Math.PI); d.obj.rotation.z += p * 6; // lookAt points +z; dart points -z
      } else if (!d.done) {
        d.done = true; d.obj.position.copy(d.to); d.obj.rotation.copy(d.tilt);
      }
    }
    // bed glows: flash as the dart lands, then settle to a soft fill while the darts stay in
    for (const g of glows) { const e = (t - g.at) / 1000; (g.m.material as THREE.MeshBasicMaterial).opacity = e < 0 ? 0 : e < 0.15 ? 0.8 : Math.max(0.5, 0.8 - (e - 0.15) * 0.8); }
    renderer.render(scene, camera);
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
        darts.push({ obj, from: hand.clone(), to, start: now() + 200 / speed, dur: 300 / speed, tilt, done: false });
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
      cancelled = true; cancelAnimationFrame(raf); ro.disconnect(); clearDarts();
      scene.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach(x => { (x as THREE.MeshStandardMaterial).map?.dispose(); x.dispose(); }); });
      renderer.dispose(); renderer.domElement.remove();
    },
  };
}
export type Oche = ReturnType<typeof buildOche>;
