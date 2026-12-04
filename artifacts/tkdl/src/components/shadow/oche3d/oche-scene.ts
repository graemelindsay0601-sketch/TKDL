// The Shadow replay's 3D oche: a lit regulation board on a dark wall, a raised oche, and two
// "shadow" figures (dark bodies with a glow in each player's colour) taking turns to throw. Darts fly
// in an arc and land in their recorded bed (see landing.ts). Camera cuts like TV: a wide shot from
// behind the thrower, and a board close-up for the big moments. Everything is built in code.
import * as THREE from "three";
import { BOARD, SEGMENTS, dartSeed, landing, type ReplayDart } from "./landing";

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

/** A dark wall with a soft brick texture and a vignette. */
function wallTexture() {
  return canvasTex(1024, (g, s) => {
    g.fillStyle = "#121016"; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 32) for (let x = (y / 32) % 2 ? -32 : 0; x < s; x += 64) {
      g.fillStyle = `hsl(260 8% ${7 + Math.random() * 3}%)`; g.fillRect(x + 2, y + 2, 60, 28);
    }
  });
}

/** A "shadow" player: a dark figure with a glowing rim, built from simple shapes. */
function makeFigure(colour: number) {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: 0x07070a, roughness: 0.6, metalness: 0.1, emissive: colour, emissiveIntensity: 0.05 });
  const glow = new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.32, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending });
  const part = (geo: THREE.BufferGeometry, x: number, y: number, z: number, parent: THREE.Object3D = g) => {
    const m = new THREE.Mesh(geo, body); m.position.set(x, y, z); parent.add(m);
    const o = new THREE.Mesh(geo, glow); o.scale.setScalar(1.09); m.add(o);
    return m;
  };
  part(new THREE.CapsuleGeometry(0.075, 0.72, 4, 10), -0.1, 0.46, 0);  // legs
  part(new THREE.CapsuleGeometry(0.075, 0.72, 4, 10), 0.1, 0.46, 0);
  part(new THREE.CapsuleGeometry(0.16, 0.44, 6, 14), 0, 1.2, 0);       // torso
  const shoulders = part(new THREE.CapsuleGeometry(0.075, 0.36, 4, 10), 0, 1.43, 0); shoulders.rotation.z = Math.PI / 2;
  part(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 10), 0, 1.54, 0);   // neck
  part(new THREE.SphereGeometry(0.105, 18, 14), 0, 1.67, -0.02);        // head
  part(new THREE.CapsuleGeometry(0.05, 0.5, 4, 8), -0.26, 1.16, 0.02);  // resting arm
  // throwing arm: pivots at the shoulder; upper arm forward, forearm up, hand by the eye
  const shoulder = new THREE.Group(); shoulder.position.set(0.25, 1.42, 0); g.add(shoulder);
  const upper = part(new THREE.CapsuleGeometry(0.048, 0.26, 4, 8), 0, 0, -0.16, shoulder); upper.rotation.x = Math.PI / 2;
  const elbow = new THREE.Group(); elbow.position.set(0, 0, -0.3); shoulder.add(elbow);
  const fore = part(new THREE.CapsuleGeometry(0.042, 0.24, 4, 8), 0, 0.14, 0, elbow); void fore;
  // contact shadow on the floor
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.002; g.add(blob);
  return { group: g, shoulder, elbow, glow };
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
    const f = new THREE.Mesh(new THREE.ShapeGeometry(shape), flightM);
    f.rotation.set(Math.PI / 2, 0, (i * Math.PI) / 2); f.position.z = 0.108; g.add(f);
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

  // players
  const figures = [makeFigure(PLAYER_COLORS[0]), makeFigure(PLAYER_COLORS[1])];
  figures.forEach(f => scene.add(f.group));
  const SPOT_THROW = new THREE.Vector3(-0.3, 0, OCHE_Z + 0.3), SPOT_WAIT = [new THREE.Vector3(-1.25, 0, OCHE_Z + 1.5), new THREE.Vector3(1.15, 0, OCHE_Z + 1.25)];
  let active: 0 | 1 = 0;
  const figPos = [SPOT_THROW.clone(), SPOT_WAIT[1].clone()];
  const figFrom = figPos.map(p => p.clone()), figTo = figPos.map(p => p.clone());
  let walkStart = -1e9; const WALK_MS = 520;

  // darts currently in the board
  type Flying = { obj: THREE.Group; from: THREE.Vector3; to: THREE.Vector3; start: number; dur: number; tilt: THREE.Euler; done: boolean };
  let darts: Flying[] = [];
  let armThrowAt = -1e9;

  // cameras
  const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 40);
  let shot: OcheShot = "wide"; let shotStart = now();
  const SHOTS: Record<OcheShot, { pos: THREE.Vector3; look: THREE.Vector3; fov: number; drift: THREE.Vector3 }> = {
    wide: { pos: new THREE.Vector3(0.95, 2.0, OCHE_Z + 3.7), look: new THREE.Vector3(-0.16, 1.4, 1.2), fov: 34, drift: new THREE.Vector3(-0.12, 0, -0.35) },
    board: { pos: new THREE.Vector3(0.16, BOARD_Y + 0.05, 0.78), look: new THREE.Vector3(0, BOARD_Y, 0), fov: 34, drift: new THREE.Vector3(-0.05, 0, -0.08) },
  };

  const resize = () => { const w = el.clientWidth || 1, h = el.clientHeight || 1; renderer.setSize(w, h); camera.aspect = w / h;
    // Portrait phones: widen the view so the board and the thrower both fit.
    camera.userData.portrait = h > w; camera.updateProjectionMatrix(); };
  resize();
  const ro = new ResizeObserver(resize); ro.observe(el);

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
      f.glow.opacity = i === active ? 0.42 + Math.sin(t / 260) * 0.05 : 0.18; });
    // throwing arm: cocked by the eye, snaps forward on release, recovers
    const a = (t - armThrowAt) / 340, act = figures[active];
    const swing = a < 0 || a > 1 ? 0 : Math.sin(a * Math.PI);
    act.shoulder.rotation.x = 0.15 - swing * 0.35; act.elbow.rotation.x = -1.25 + swing * 1.15;
    figures[1 - active].shoulder.rotation.x = 0.9; figures[1 - active].elbow.rotation.x = -0.3;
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
    renderer.render(scene, camera);
  }
  let raf = 0;
  const loop = () => { frame(); raf = requestAnimationFrame(loop); };
  if (!opts.manualClock) raf = requestAnimationFrame(loop);

  const clearDarts = () => { for (const d of darts) scene.remove(d.obj); darts = []; };
  const wait = (ms: number) => new Promise<void>(res => {
    if (!opts.manualClock) { setTimeout(res, ms); return; }
    const until = virtualNow + ms; const check = () => (virtualNow >= until ? res() : setTimeout(check, 0)); check();
  });

  let cancelled = false;
  return {
    setShot(next: OcheShot) { if (next !== shot) { shot = next; shotStart = now(); } },
    /** Put a player on the oche (the other steps back). */
    stepUp(player: 0 | 1, instant = false) {
      active = player; walkStart = instant ? -1e9 : now();
      figures.forEach((_, i) => { figFrom[i].copy(figPos[i]); figTo[i].copy(i === player ? SPOT_THROW : SPOT_WAIT[i]); if (instant) figPos[i].copy(figTo[i]); });
    },
    /** Throw one visit: three darts land in their recorded beds. Resolves when the last dart lands. */
    async throwVisit(v: OcheVisit, speed = 1, onDart?: (i: number) => void) {
      clearDarts();
      const hand = new THREE.Vector3(SPOT_THROW.x + 0.24, 1.7, SPOT_THROW.z - 0.32);
      for (let i = 0; i < v.darts.length; i++) {
        if (cancelled) return;
        const land = landing(v.darts[i], dartSeed(v.matchId, v.leg, v.visit, i));
        const obj = makeDart(PLAYER_COLORS[v.player]); obj.scale.setScalar(1.35); obj.visible = false; scene.add(obj);
        const to = new THREE.Vector3(land.x, BOARD_Y + land.y, 0.02 + 0.002);
        const r = (dartSeed(v.matchId, v.leg, v.visit, i + 7) % 1000) / 1000;
        // darts sit angled slightly upwards and a little to the side
        const tilt = new THREE.Euler(-0.1 - r * 0.12, (r - 0.5) * 0.16, r * 6);
        armThrowAt = now();
        darts.push({ obj, from: hand.clone(), to, start: now() + 150 / speed, dur: 330 / speed, tilt, done: false });
        await wait(480 / speed);
        onDart?.(i);
        await wait(260 / speed);
      }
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
