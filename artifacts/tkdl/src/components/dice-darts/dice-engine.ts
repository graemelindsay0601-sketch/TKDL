/**
 * The 3D dice (Graeme, 30 Dec 2026: "something is missing"). One small three.js scene, kept for as long as Dice Darts is
 * open and moved between its screens, so a roll starts at once. A dice tumbles in, bounces and always lands on the side it
 * was told to: the rules decide the side, this only shows it. Loaded on demand (DiceStage.tsx), with flat dice as the fallback.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { studioEnvironment } from "../achievements-v2/model/trophies3d.js";
import { sidesOf, type Colour, type Side } from "@/lib/dice-darts";

export type Shown = { die: Colour; side: Side | null; dim?: boolean };
const HEX: Record<Colour, string> = { noob: "#46d472", casual: "#4aa3ff", corrupt: "#ff453a", normal: "#f1eefa" };
const R = .13, HALF = Math.PI / 2;
const quat = (x: number, y: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, 0));
/** The six faces, in the order of sidesOf(): how a picture facing you is turned to sit on each. */
const FACES = [quat(-HALF, 0), quat(0, 0), quat(0, HALF), quat(0, Math.PI), quat(0, -HALF), quat(HALF, 0)];

function facePicture(colour: string, words: string[]): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.strokeStyle = colour; g.lineWidth = 30; g.shadowColor = colour; g.shadowBlur = 26;
  g.beginPath(); g.arc(256, 256, 214, 0, Math.PI * 2); g.stroke(); g.shadowBlur = 0;
  g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
  const lines = words.map(w => w.toUpperCase()), size = Math.min(118, ...lines.map(l => { g.font = "700 100px Oswald, sans-serif"; return (lines.length > 1 ? 345 : 370) / g.measureText(l).width * 100; }));
  g.font = `700 ${size}px Oswald, sans-serif`;
  lines.forEach((l, i) => g.fillText(l, 256, 264 + (i - (lines.length - 1) / 2) * size * 1.12));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

type Die = {
  root: THREE.Group; body: THREE.Group; ring: THREE.Mesh; glow: THREE.PointLight; colour: Colour; side: Side | null; x: number;
  /** Tumbling since; null when it's settled or waiting. */
  from: number | null; long: boolean; quick: THREE.Quaternion | null; axis: THREE.Vector3; end: THREE.Quaternion; turns: number; phase: number; faces: THREE.MeshBasicMaterial[]; dim: boolean;
};
/** A long throw: bounces from, to, how high. */
const HOPS = [[-.24, .24, 1.6], [.24, .46, 1.05], [.46, .64, .6], [.64, .78, .3], [.78, .88, .13]];
const TUMBLE = 1150, TURN = 340;
/** How a dice gets to its side: thrown across the table, or just turned to it (while a roll is being tapped in). */
export type How = "tumble" | "turn" | "throw"; // "throw": the app is rolling, so take longer over it
export const THROW_MS = 2150;

export class DiceEngine {
  readonly canvas: HTMLCanvasElement;
  private gl: THREE.WebGLRenderer; private scene = new THREE.Scene(); private camera = new THREE.PerspectiveCamera(26, 1, .1, 60);
  private box = new RoundedBoxGeometry(1, 1, 1, 6, R); private plane = new THREE.PlaneGeometry(.86, .86); private ringShape = new THREE.RingGeometry(.86, .94, 64);
  private dice: Die[] = []; private host: HTMLElement | null = null; private raf = 0; private bounce = 1; private last = 0; private watch: ResizeObserver;
  private pictures = new Map<string, THREE.CanvasTexture>(); private gone = false;
  onLand: (() => void) | null = null;

  constructor(private still: () => boolean) {
    this.gl = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    this.canvas = this.gl.domElement; this.canvas.setAttribute("aria-hidden", "true"); this.canvas.style.display = "block";
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); this.gl.setClearColor(0, 0);
    this.gl.toneMapping = THREE.ACESFilmicToneMapping; this.gl.toneMappingExposure = 1.15;
    this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.environment = studioEnvironment(this.gl); this.scene.environmentIntensity = .55;
    const key = new THREE.DirectionalLight(0xfff2e0, 2.1); key.position.set(-2.5, 7, 3.2); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 7; key.shadow.normalBias = .02;
    Object.assign(key.shadow.camera, { left: -4.5, right: 4.5, top: 3.5, bottom: -3.5, near: 1, far: 16 });
    const rim = new THREE.DirectionalLight(0xbfd4ff, 1.1); rim.position.set(4, 3, -5);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: .6 })); floor.rotation.x = -HALF; floor.receiveShadow = true;
    this.scene.add(key, rim, floor);
    this.watch = new ResizeObserver(() => this.fit());
  }

  attach(el: HTMLElement) { this.host = el; el.appendChild(this.canvas); this.watch.disconnect(); this.watch.observe(el); this.fit(); this.wake(); }
  detach(el: HTMLElement) { if (this.host !== el) return; this.host = null; this.watch.disconnect(); this.canvas.remove(); cancelAnimationFrame(this.raf); this.raf = 0; }

  /** What's on the table. A dice whose side has just been named tumbles to it; one with no side waits, turning slowly. */
  show(want: Shown[], how: How = "tumble", again = false) {
    if (want.length !== this.dice.length || want.some((w, i) => w.die !== this.dice[i].colour)) {
      this.dice.forEach(d => this.drop(d));
      this.dice = want.map((w, i) => this.make(w.die, i, want.length));
      this.fit();
    }
    want.forEach((w, i) => {
      const d = this.dice[i];
      if (d.dim !== !!w.dim) { d.dim = !!w.dim; d.faces.forEach(f => { f.opacity = w.dim ? .22 : 1; }); }
      if (w.side === d.side && !(again && w.side)) return;
      const was = d.side ? d.body.quaternion.clone() : null;
      d.side = w.side; d.from = null;
      if (!w.side || w.die === "normal") return;
      const face = FACES[sidesOf(w.die).findIndex(s => s.key === w.side)];
      d.end = quat(0, (Math.random() - .5) * .3).multiply(quat(-HALF, 0)).multiply(face.clone().invert());
      d.axis.set(-1 - Math.random(), (Math.random() - .5) * .8, (Math.random() - .2) * 1.6).normalize(); d.turns = Math.PI * (4.4 + Math.random());
      d.long = how === "throw"; if (d.long) d.turns = Math.PI * (9 + Math.random() * 2);
      d.quick = how === "turn" ? was ?? d.body.quaternion.clone() : null;
      if (this.still()) this.settle(d); else d.from = performance.now() + (how === "tumble" ? i * 130 : how === "throw" ? i * 260 : 0);
    });
    this.wake();
  }

  private make(colour: Colour, i: number, n: number): Die {
    const root = new THREE.Group(), body = new THREE.Group(), faces: THREE.MeshBasicMaterial[] = [];
    const shell = new THREE.Mesh(this.box, new THREE.MeshPhysicalMaterial({ color: colour === "normal" ? 0xe9e5f3 : 0x08070b, roughness: .36, metalness: .05, clearcoat: 1, clearcoatRoughness: .12 }));
    shell.castShadow = true; body.add(shell);
    const words = colour === "normal" ? [["Just"], ["Darts"], ["501"], ["Just"], ["Darts"], ["501"]] : sidesOf(colour).map(s => s.face.filter(Boolean) as string[]);
    words.forEach((w, f) => {
      const key = `${colour}|${w.join("|")}`, map = this.pictures.get(key) ?? facePicture(HEX[colour], w); this.pictures.set(key, map);
      const m = new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }); faces.push(m); // true to the colour, whatever the light
      const p = new THREE.Mesh(this.plane, m); p.quaternion.copy(FACES[f]); p.position.set(0, 0, .5015).applyQuaternion(FACES[f]); body.add(p);
      if (colour === "normal") m.color.set(0x15131c);
    });
    const ring = new THREE.Mesh(this.ringShape, new THREE.MeshBasicMaterial({ color: HEX[colour], transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); ring.rotation.x = -HALF; ring.position.y = .01;
    const glow = new THREE.PointLight(HEX[colour], 5, 4.5, 1.6); glow.position.set(.1, .5, 1.15);
    const x = (i - (n - 1) / 2) * 1.62; root.position.x = x; root.add(body, ring, glow); this.scene.add(root);
    return { root, body, ring, glow, colour, side: null, x, from: null, long: false, quick: null, axis: new THREE.Vector3(1, 0, 0), end: new THREE.Quaternion(), turns: 0, phase: i * 1.7, faces, dim: false };
  }
  private drop(d: Die) { this.scene.remove(d.root); d.body.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) (m.material as THREE.Material).dispose(); }); (d.ring.material as THREE.Material).dispose(); d.glow.dispose(); }
  private settle(d: Die) { d.from = null; d.body.visible = true; d.body.quaternion.copy(d.end); d.body.position.set(0, .5, 0); (d.ring.material as THREE.MeshBasicMaterial).opacity = 0; d.glow.intensity = 6; }

  private fit() {
    const w = this.host?.clientWidth ?? 0, h = this.host?.clientHeight ?? 0;
    if (!w || !h) return;
    this.gl.setSize(w, h); this.camera.aspect = w / h;
    // Far enough back for the row of dice, or for one dice's height with room to bounce.
    const wide = Math.max(1, this.dice.length) * 1.62 + .45, t = Math.tan(THREE.MathUtils.degToRad(13)), far = Math.max(wide / (2 * t * this.camera.aspect), 2.15 / (2 * t)) + .6;
    const up = THREE.MathUtils.degToRad(57); this.camera.position.set(0, .45 + Math.sin(up) * far, Math.cos(up) * far); this.camera.lookAt(0, .42, 0); this.camera.updateProjectionMatrix();
    // Only bounce as high as the picture has room for. And a resize wipes the picture, so draw again now, not next frame.
    this.bounce = Math.min(1, Math.max(.22, (t * far - .72) / 1.25)); this.gl.render(this.scene, this.camera); this.wake();
  }
  private wake() { if (!this.raf && this.host && !this.gone) { this.last = 0; this.raf = requestAnimationFrame(this.tick); } }

  private tick = (now: number) => {
    this.raf = 0; if (!this.host || this.gone) return;
    let busy = false, waiting = false, landed = false;
    for (const d of this.dice) {
      if (d.from !== null && d.quick) {
        busy = true; const t = Math.min(1, (now - d.from) / TURN), e = 1 - (1 - t) ** 3;
        d.body.quaternion.copy(d.quick).slerp(d.end, e); d.body.position.set(0, .5 + Math.sin(Math.PI * e) * .35, 0);
        if (t >= 1) this.settle(d);
      } else if (d.from !== null) {
        const t = Math.max(0, Math.min(1, (now - d.from) / (d.long ? THROW_MS : TUMBLE))), out = 1 - (1 - t) ** (d.long ? 2.1 : 2.6); busy = true;
        // Three hops, each lower than the last; it's flat on the table by the end.
        const hop = d.long ? HOPS.reduce((h, [a, b, top]) => (t >= a && t < b ? top * (1 - ((t - (a + b) / 2) / ((b - a) / 2)) ** 2) : h), 0) : t < .42 ? 1.55 * (1 - (t / .42) ** 2) : t < .72 ? .55 * (1 - ((t - .57) / .15) ** 2) : t < .9 ? .16 * (1 - ((t - .81) / .09) ** 2) : 0;
        const spin = new THREE.Quaternion().setFromAxisAngle(d.axis, d.turns * (1 - out)), tilt = 1 - out;
        d.body.quaternion.copy(spin).multiply(d.end); d.body.visible = now >= d.from; d.body.position.set((d.long ? 4.2 : 2.3) * (1 - out) ** 1.5, .5 + (Math.max(0, hop) + .2 * Math.abs(Math.sin(d.turns * tilt * 2)) * (1 - t)) * this.bounce, -.5 * (1 - out));
        d.glow.intensity = 5 + 16 * Math.max(0, 1 - Math.abs(t - .92) * 7);
        const m = d.ring.material as THREE.MeshBasicMaterial, k = Math.max(0, (t - .72) / .28); m.opacity = k > 0 ? .85 * (1 - k) : 0; d.ring.scale.setScalar(.7 + k * 1.1);
        if (t >= 1) { this.settle(d); landed = true; }
      } else if (!d.side) {
        if (this.still()) { d.body.position.set(0, .56, 0); d.body.rotation.set(.35, d.phase + .5, 0); }
        else { waiting = true; const s = now / 1000 + d.phase; d.body.position.set(0, .74 + Math.sin(s * 1.5) * .07, 0); d.body.rotation.set(.42 + Math.sin(s * .5) * .3, s * .7, Math.sin(s * .37) * .22); }
        d.glow.intensity = d.dim ? 1 : 5;
      }
    }
    // Waiting dice only turn slowly: half the frames will do.
    if (busy || !waiting || now - this.last > 30) { this.gl.render(this.scene, this.camera); this.last = now; }
    if (landed && !this.dice.some(d => d.from !== null)) this.onLand?.();
    if (busy || waiting) this.raf = requestAnimationFrame(this.tick);
  };

  dispose() {
    this.gone = true; cancelAnimationFrame(this.raf); this.watch.disconnect(); this.dice.forEach(d => this.drop(d)); this.dice = [];
    this.pictures.forEach(p => p.dispose()); this.box.dispose(); this.plane.dispose(); this.ringShape.dispose(); this.scene.environment?.dispose(); this.gl.dispose(); this.gl.forceContextLoss(); this.canvas.remove();
  }
}
