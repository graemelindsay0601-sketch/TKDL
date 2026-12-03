/**
 * The Clubhouse: one player's darts room in three.js. Everything in it is drawn from data the app already has
 * (honours, achievement tracks, career stats, rival). Items carry userData.info so a tap can show a detail card.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import type { Font } from "three/addons/loaders/FontLoader.js";
import { award } from "@/components/achievements-v2/model/league3d.js";
import { studioEnvironment } from "@/components/achievements-v2/model/trophies3d.js";
import { themeFor, type RoomTheme } from "./themes";

export type ClubInfo = { title: string; lines: string[] };
export type ClubData = {
  name: string;
  honours: { competition: string; seasonName: string; position: 1 | 2 | 3; team?: string }[];
  trophies: { id: string; tier: string; title: string; detail: string }[];
  chalk: { label: string; value: string }[];
  rival: { name: string; record: string } | null;
  walkon: { nickname: string; a: string; b: string } | null;
  /** CLUBHOUSE_ROOM theme key; null = the default pub room. */
  theme?: string | null;
  /** Months they helped hit a League Target or a Gaffer challenge (newest first): bunting along the back wall. */
  pennants?: { kind: "target" | "gaffer" | "squad"; month: string }[];
};

const PENNANT = { target: { colour: "#19c3c8", label: "TARGET", what: "League Target hit" },
  gaffer: { colour: "#ffd24a", label: "GAFFER", what: "Gaffer — challenge hit" }, squad: { colour: "#22c55e", label: "SQUAD", what: "Gaffer's challenge hit" } } as const;

function pennantTex(colour: string, label: string, month: string) {
  return canvasTex(256, 360, g => {
    g.clearRect(0, 0, 256, 360);
    g.beginPath(); g.moveTo(8, 8); g.lineTo(248, 8); g.lineTo(128, 352); g.closePath();
    const grd = g.createLinearGradient(0, 0, 256, 360); grd.addColorStop(0, colour); grd.addColorStop(1, "#0c0a12");
    g.fillStyle = grd; g.fill();
    g.lineWidth = 10; g.strokeStyle = "#f3efe0"; g.stroke();
    g.fillStyle = "#0c0a12"; g.fillRect(8, 8, 240, 34);
    g.fillStyle = "#f3efe0"; g.textAlign = "center"; g.font = "bold 52px Oswald, Arial"; g.fillText(label, 128, 96, 150);
    g.font = "bold 46px Oswald, Arial"; g.fillText(month, 128, 148, 120);
  });
}

const W = 7.2, D = 7, H = 4.2; // room size

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function woodFloor(T: RoomTheme) {
  return canvasTex(1024, 1024, g => {
    for (let i = 0; i < 16; i++) {
      const y = i * 64, v = (i * 37) % 22;
      g.fillStyle = `rgb(${T.floor[0] + v + 30},${T.floor[1] + v + 12},${T.floor[2] + v - 10})`; g.fillRect(0, y, 1024, 64);
      for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(30,15,5,${0.05 + Math.random() * 0.08})`; g.fillRect(Math.random() * 1024, y + Math.random() * 64, 80 + Math.random() * 200, 1 + Math.random() * 2); }
      g.fillStyle = "rgba(0,0,0,.45)"; g.fillRect(0, y, 1024, 2);
      const off = (i % 2) * 256; for (let x = off; x < 1024; x += 512) g.fillRect(x, y, 2, 64);
    }
  });
}

/** Damask wallpaper: the theme's wall colour with a soft sheen motif. */
function wallpaperTex(T: RoomTheme) {
  return canvasTex(512, 512, g => {
    const grd = g.createLinearGradient(0, 0, 0, 512); grd.addColorStop(0, T.wallTop); grd.addColorStop(1, T.wallBottom);
    g.fillStyle = grd; g.fillRect(0, 0, 512, 512);
    const motif = (cx: number, cy: number) => {
      g.save(); g.translate(cx, cy);
      g.fillStyle = "rgba(255,230,190,.07)"; g.strokeStyle = "rgba(255,230,190,.10)"; g.lineWidth = 2;
      g.beginPath(); g.moveTo(0, -70); g.bezierCurveTo(38, -40, 38, 10, 0, 70); g.bezierCurveTo(-38, 10, -38, -40, 0, -70); g.fill(); g.stroke();
      for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(0, -10); g.bezierCurveTo(sx * 60, -60, sx * 80, 10, sx * 30, 40); g.stroke(); g.beginPath(); g.arc(sx * 34, -34, 7, 0, Math.PI * 2); g.fill(); }
      g.beginPath(); g.arc(0, 0, 10, 0, Math.PI * 2); g.fillStyle = "rgba(255,230,190,.12)"; g.fill();
      g.restore();
    };
    for (const [x, y] of [[128, 128], [384, 384], [384, -128], [-128, 384], [128, 640], [640, 128]]) motif(x, y);
    for (let k = 0; k < 2500; k++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; g.fillRect(Math.random() * 512, Math.random() * 512, 2, 2); }
  });
}

/** Raised wooden wall panels for below the dado rail. */
function panelTex(T: RoomTheme) {
  const c = new THREE.Color(T.wood), r = Math.round(c.r * 255), gg = Math.round(c.g * 255), b = Math.round(c.b * 255);
  return canvasTex(512, 256, g => {
    g.fillStyle = `rgb(${r},${gg},${b})`; g.fillRect(0, 0, 512, 256);
    for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(0,0,0,${0.04 + Math.random() * 0.06})`; g.fillRect(0, Math.random() * 256, 512, 1 + Math.random() * 2); }
    for (const x of [24, 280]) {
      g.fillStyle = "rgba(0,0,0,.28)"; g.fillRect(x, 28, 208, 200);
      g.fillStyle = `rgb(${Math.min(255, r + 14)},${Math.min(255, gg + 9)},${Math.min(255, b + 6)})`; g.fillRect(x + 12, 40, 184, 176);
      g.fillStyle = "rgba(255,230,190,.18)"; g.fillRect(x + 12, 40, 184, 3); g.fillRect(x + 12, 40, 3, 176);
      g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(x + 12, 213, 184, 3); g.fillRect(x + 193, 40, 3, 176);
    }
  });
}

function boardTex() {
  const order = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
  return canvasTex(1024, 1024, g => {
    const c = 512; g.fillStyle = "#0b0b0b"; g.beginPath(); g.arc(c, c, 510, 0, Math.PI * 2); g.fill();
    const rings: [number, number, boolean][] = [[400, 380, true], [380, 250, false], [250, 230, true], [230, 40, false]];
    for (let i = 0; i < 20; i++) {
      const a0 = (-90 - 9 + i * 18) * Math.PI / 180, a1 = a0 + 18 * Math.PI / 180;
      for (const [ro, ri, colour] of rings) {
        g.beginPath(); g.arc(c, c, ro, a0, a1); g.arc(c, c, ri, a1, a0, true); g.closePath();
        g.fillStyle = colour ? (i % 2 ? "#1f8a3c" : "#c8102e") : (i % 2 ? "#efe6cf" : "#151515"); g.fill();
        g.strokeStyle = "#b9b9b9"; g.lineWidth = 2; g.stroke();
      }
      const am = (a0 + a1) / 2; g.fillStyle = "#fff"; g.font = "bold 56px Oswald, Arial"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(String(order[i]), c + Math.cos(am) * 455, c + Math.sin(am) * 455);
    }
    g.beginPath(); g.arc(c, c, 40, 0, Math.PI * 2); g.fillStyle = "#1f8a3c"; g.fill();
    g.beginPath(); g.arc(c, c, 17, 0, Math.PI * 2); g.fillStyle = "#c8102e"; g.fill();
  });
}

function chalkTex(name: string, rows: { label: string; value: string }[]) {
  return canvasTex(1024, 640, g => {
    g.fillStyle = "#1b2a22"; g.fillRect(0, 0, 1024, 640);
    for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.03})`; g.fillRect(Math.random() * 1024, Math.random() * 640, 3, 3); }
    g.fillStyle = "#f3efe0"; g.font = "bold 64px Oswald, Arial"; g.textAlign = "center"; g.fillText(name.toUpperCase(), 512, 92);
    g.fillRect(212, 116, 600, 3);
    g.font = "44px Oswald, Arial";
    rows.slice(0, 6).forEach((r, i) => {
      const y = 196 + i * 72; g.textAlign = "left"; g.fillStyle = "rgba(243,239,224,.75)"; g.fillText(r.label, 90, y);
      g.textAlign = "right"; g.fillStyle = "#ffe27a"; g.fillText(r.value, 934, y);
    });
  });
}

function neonTex(text: string, colour: string) {
  return canvasTex(1024, 256, g => {
    g.clearRect(0, 0, 1024, 256);
    g.font = "bold 150px Oswald, Arial"; g.textAlign = "center"; g.textBaseline = "middle";
    g.shadowColor = colour; g.shadowBlur = 40; g.fillStyle = colour; g.fillText(text, 512, 128);
    g.shadowBlur = 0; g.fillText(text, 512, 128);
    g.globalAlpha = 0.45; g.fillStyle = "#ffffff"; g.fillText(text, 512, 128); g.globalAlpha = 1;
  });
}

const ord = (p: number) => (p === 1 ? "1st" : p === 2 ? "2nd" : "3rd");

export type ClubSpot = "board" | "trophies" | "honours" | "chalk" | "shirt" | "bar";
export function buildClubhouse(el: HTMLElement, data: ClubData, font: Font | null, onPick: (info: ClubInfo | null) => void) {
  const T = themeFor(data.theme);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  const w = el.clientWidth, h = el.clientHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(w, h);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.92; renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  el.appendChild(renderer.domElement); renderer.domElement.style.touchAction = "none";

  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x08060c);
  scene.environment = studioEnvironment(renderer); scene.environmentIntensity = 0.45;
  const pickables: THREE.Object3D[] = [];
  const tag = (o: THREE.Object3D, info: ClubInfo) => { o.userData.info = info; pickables.push(o); };

  // Room shell
  const floorTex = woodFloor(T); floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(2, 2);
  // Varnished boards: a clearcoat picks up the lamps and the neon.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshPhysicalMaterial({ map: floorTex, roughness: 0.42, metalness: 0.02, clearcoat: 0.7, clearcoatRoughness: 0.18 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const wt = wallpaperTex(T); wt.wrapS = wt.wrapT = THREE.RepeatWrapping; wt.repeat.set(5, 3);
  const wallMat = new THREE.MeshStandardMaterial({ map: wt, roughness: 0.7 });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wallMat); back.position.set(0, H / 2, -D / 2); back.receiveShadow = true; scene.add(back);
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMat); side.position.set(sx * W / 2, H / 2, 0); side.rotation.y = -sx * Math.PI / 2; side.receiveShadow = true; scene.add(side);
  }
  // Wainscot + skirting
  const wood = new THREE.MeshStandardMaterial({ color: T.wood, roughness: 0.55 });
  // Panelled wainscot, brass dado rail, skirting and crown moulding on every wall
  const pt = panelTex(T); pt.wrapS = THREE.RepeatWrapping;
  const railMat = new THREE.MeshStandardMaterial({ color: T.rail, metalness: 0.85, roughness: 0.25 });
  const darkWood = new THREE.MeshStandardMaterial({ color: new THREE.Color(T.wood).multiplyScalar(0.7), roughness: 0.5 });
  for (const [len, px, pz, ry] of [[W, 0, -D / 2, 0], [W, 0, D / 2, Math.PI], [D, -W / 2, 0, Math.PI / 2], [D, W / 2, 0, -Math.PI / 2]] as const) {
    const wrap = new THREE.Group(); wrap.position.set(px, 0, pz); wrap.rotation.y = ry; scene.add(wrap);
    const tex = pt.clone(); tex.repeat.set(len / 1.6, 1); tex.needsUpdate = true;
    const wainM = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.1), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 })); wainM.position.set(0, 0.55, 0.035); wainM.receiveShadow = true; wrap.add(wainM);
    const railM = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.08), railMat); railM.position.set(0, 1.12, 0.04); wrap.add(railM);
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, 0.05), darkWood); skirt.position.set(0, 0.07, 0.03); wrap.add(skirt);
    const crown = new THREE.Mesh(new THREE.BoxGeometry(len, 0.16, 0.14), darkWood); crown.position.set(0, H - 0.08, 0.07); wrap.add(crown);
    const crownLip = new THREE.Mesh(new THREE.BoxGeometry(len, 0.025, 0.17), railMat); crownLip.position.set(0, H - 0.17, 0.085); wrap.add(crownLip);
  }
  // Ceiling: dark boards with timber beams, so looking up isn't a black void.
  const ceilTex = canvasTex(512, 512, g => {
    g.fillStyle = "#1a120c"; g.fillRect(0, 0, 512, 512);
    for (let x = 0; x < 512; x += 64) { g.fillStyle = `rgba(255,220,180,${0.02 + ((x / 64) % 3) * 0.012})`; g.fillRect(x, 0, 62, 512); g.fillStyle = "rgba(0,0,0,.5)"; g.fillRect(x + 62, 0, 2, 512); }
  });
  ceilTex.wrapS = ceilTex.wrapT = THREE.RepeatWrapping; ceilTex.repeat.set(2, 2);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: ceilTex, roughness: 0.9 })); ceil.rotation.x = Math.PI / 2; ceil.position.y = H; scene.add(ceil);
  const beamMat = new THREE.MeshStandardMaterial({ color: T.wood, roughness: 0.7 });
  for (const bz of [-2.4, -0.6, 1.2, 3.0]) { const beam = new THREE.Mesh(new THREE.BoxGeometry(W, 0.22, 0.2), beamMat); beam.position.set(0, H - 0.11, bz); beam.castShadow = true; scene.add(beam); }
  // Front wall (behind the camera) so turning round never shows the void
  const front = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wallMat); front.position.set(0, H / 2, D / 2); front.rotation.y = Math.PI; scene.add(front);

  // Lights
  scene.fog = new THREE.FogExp2(0x0a0608, 0.035);
  scene.add(new THREE.AmbientLight(T.ambient, 0.16));
  const hemi = new THREE.HemisphereLight(0xffd9b0, 0x1a0a12, 0.26); scene.add(hemi);
  // Soft beams of light under the lamps (fake volumetrics: additive cones, no depth write)
  const beam = (x: number, y: number, z: number, h2: number, r: number, colour: number, o = 0.05) => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h2, 32, 1, true), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    cone.position.set(x, y - h2 / 2, z); scene.add(cone);
  };
  // Brass picture lamp over a frame, washing it with warm light.
  function pictureLight(x: number, y: number, z: number, width: number, drop: number, facing: "back" | "left" | "right" = "back") {
    const g = new THREE.Group();
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, width, 16), new THREE.MeshStandardMaterial({ color: T.rail, metalness: 0.9, roughness: 0.2 })); bar.rotation.z = Math.PI / 2; bar.position.set(0, 0, 0.16); g.add(bar);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 8), bar.material); arm.rotation.x = Math.PI / 2; arm.position.set(0, 0, 0.08); g.add(arm);
    const glowStrip = new THREE.Mesh(new THREE.BoxGeometry(width * 0.9, 0.01, 0.02), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffe2b0, emissiveIntensity: 3.5, toneMapped: false })); glowStrip.position.set(0, -0.035, 0.16); g.add(glowStrip);
    const sp = new THREE.SpotLight(0xffe2b0, 1.6, 2.2, 0.7, 0.7, 1.6); sp.position.set(0, -0.02, 0.3); g.add(sp);
    const tgt = new THREE.Object3D(); tgt.position.set(0, -drop - 0.5, 0); g.add(tgt); sp.target = tgt;
    g.position.set(x, y, z); g.rotation.y = facing === "left" ? Math.PI / 2 : facing === "right" ? -Math.PI / 2 : 0; scene.add(g);
  }
  const spot = new THREE.SpotLight(T.spot, 15, 12, 0.4, 0.6, 1.4); spot.position.set(0, 3.9, -0.8); spot.target.position.set(0, 1.73, -D / 2); spot.castShadow = true; spot.shadow.mapSize.set(1024, 1024); scene.add(spot, spot.target);
  const warmL = new THREE.PointLight(T.warm, 9, 9, 1.6); warmL.position.set(-3.2, 3, -1.2); scene.add(warmL);
  const warmR = new THREE.PointLight(T.warm, 9, 9, 1.6); warmR.position.set(3.2, 3, -1.2); scene.add(warmR);
  

  // Dartboard, cabinet surround and oche
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.25, 0.08), new THREE.MeshStandardMaterial({ color: 0x2a160b, roughness: 0.35 }));
  cab.position.set(0, 1.73, -D / 2 + 0.05); cab.castShadow = true; scene.add(cab);
  // Body is a plain black cylinder; the face is a flat disc facing the room, so the board art is upright
  // (20 at the top). Mapping it onto the cylinder's cap had turned it 90°.
  const board = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.05, 64), new THREE.MeshStandardMaterial({ color: 0x111111 }));
  board.rotation.x = Math.PI / 2; board.position.set(0, 1.73, -D / 2 + 0.12); board.castShadow = true; scene.add(board);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.455, 64), new THREE.MeshStandardMaterial({ map: boardTex(), roughness: 0.8 }));
  face.position.set(0, 1.73, -D / 2 + 0.12 + 0.026); scene.add(face);
  tag(face, { title: "The board", lines: [`${data.name}'s board, lit for match night.`] });
  tag(board, { title: "The board", lines: [`${data.name}'s board, lit for match night.`] });
  const oche = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.02, 0.05), new THREE.MeshStandardMaterial({ color: 0xffd24a, metalness: 0.8, roughness: 0.25 })); oche.position.set(0, 0.011, -D / 2 + 2.37); scene.add(oche);
  // Pro-style LED ring round the board
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.53, 0.018, 12, 96), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6e8, emissiveIntensity: 4, toneMapped: false }));
  ring.position.set(0, 1.73, -D / 2 + 0.16); scene.add(ring);
  const ringLight = new THREE.PointLight(0xfff4e0, 0.8, 1.2, 2); ringLight.position.set(0, 1.73, -D / 2 + 0.5); scene.add(ringLight);
  // Cabinet doors, swung open: a chalk scoreboard each side
  const doorTex = (title: string, rows: string[]) => canvasTex(256, 512, g => {
    g.fillStyle = "#17241d"; g.fillRect(0, 0, 256, 512);
    for (let k = 0; k < 220; k++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.035})`; g.fillRect(Math.random() * 256, Math.random() * 512, 3, 3); }
    g.fillStyle = "#f3efe0"; g.textAlign = "center"; g.font = "bold 40px Oswald, Arial"; g.fillText(title.toUpperCase().slice(0, 10), 128, 58);
    g.fillRect(40, 72, 176, 3);
    g.font = "38px Oswald, Arial"; rows.forEach((r, i) => { g.fillStyle = i === rows.length - 1 ? "#ffe27a" : "rgba(243,239,224,.8)"; g.fillText(r, 128, 132 + i * 62); });
  });
  const doorFrame = new THREE.MeshStandardMaterial({ color: 0x2a160b, roughness: 0.35 });
  const doorRows = (start: number) => { const out: string[] = []; let left = start; for (const v of [100, 140, 60, 81]) { left -= v; out.push(String(left)); } return [String(start), ...out]; };
  for (const [sx, title, rows] of [[-1, data.name, doorRows(501)], [1, data.rival?.name ?? "Guest", doorRows(501).map((r, i) => (i === 0 ? r : String(Number(r) + 19 * i)))]] as const) {
    const pivot = new THREE.Group(); pivot.position.set(sx * 0.625, 1.73, -D / 2 + 0.09);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.2, 0.04), [doorFrame, doorFrame, doorFrame, doorFrame, new THREE.MeshStandardMaterial({ map: doorTex(title, [...rows]), roughness: 0.95 }), doorFrame]);
    door.position.set(sx * 0.25, 0, 0); door.castShadow = true; pivot.add(door);
    pivot.rotation.y = sx * -0.3; scene.add(pivot);
    tag(door, { title: "Cabinet scoreboard", lines: [sx < 0 ? `${data.name} chalked up for the next leg.` : data.rival ? `${data.rival.name}, the rival, on the other door.` : "Waiting for a challenger."] });
  }
  // Oche mat with the throw line
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.9), new THREE.MeshStandardMaterial({ roughness: 0.95, map: canvasTex(256, 680, g => {
    g.fillStyle = "#16131b"; g.fillRect(0, 0, 256, 680); g.strokeStyle = "rgba(255,210,74,.55)"; g.lineWidth = 6; g.strokeRect(10, 10, 236, 660);
    g.fillStyle = "rgba(243,239,224,.5)"; g.font = "bold 30px Oswald, Arial"; g.textAlign = "center"; g.fillText("TKDL", 128, 610);
    g.font = "22px Oswald, Arial"; g.fillText("7' 9¼\"", 128, 640);
  }) }));
  mat.rotation.x = -Math.PI / 2; mat.position.set(0, 0.004, -D / 2 + 1.6); mat.receiveShadow = true; scene.add(mat);

  // Neon sign
  const neon = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshBasicMaterial({ map: neonTex("TKDL", T.neon), color: new THREE.Color(2.4, 2.4, 2.4), transparent: true, toneMapped: false, fog: false }));
  neon.position.set(0, 3.15, -D / 2 + 0.02); scene.add(neon);
  const neonGlow = new THREE.PointLight(T.neonGlow, 4, 4, 2); neonGlow.position.set(0, 3.1, -D / 2 + 0.5); scene.add(neonGlow);
  const sideNeon = (text: string, colour: string, x: number, y: number, z: number, ry: number, wdt: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(wdt, wdt / 4), new THREE.MeshBasicMaterial({ map: neonTex(text, colour), color: new THREE.Color(2.2, 2.2, 2.2), transparent: true, toneMapped: false, fog: false }));
    m.position.set(x, y, z); m.rotation.y = ry; scene.add(m); return m;
  };
  const neon180 = sideNeon("180!", "#19e3ff", W / 2 - 0.03, 3.05, -2.4, -Math.PI / 2, 1.5);
  const neonBar = sideNeon("THE OCHE BAR", "#ffb347", -W / 2 + 0.03, 3.1, 1.6, Math.PI / 2, 2.2);

  // Trophy cabinet (left of the board): dark wood case, velvet back, glass shelves lit by LED strips,
  // a glass front. The player's top achievement pieces stand inside in their metals.
  const shelfMat = new THREE.MeshStandardMaterial({ color: 0x4a2c16, roughness: 0.45 });
  const shelfY = 1.45, shelfX = -2.2;
  {
    const cz = -D / 2 + 0.24, cw = 1.95, ch = 1.85, cy = 1.98;
    const caseMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(T.wood).multiplyScalar(0.8), roughness: 0.35, metalness: 0.05 });
    const velvet = new THREE.MeshStandardMaterial({ color: new THREE.Color(T.wallBottom).lerp(new THREE.Color(0x000000), 0.25), roughness: 1 });
    const backP = new THREE.Mesh(new THREE.PlaneGeometry(cw - 0.1, ch - 0.1), velvet); backP.position.set(shelfX, cy, -D / 2 + 0.05); scene.add(backP);
    for (const [bw, bh, bx, by] of [[cw, 0.08, 0, ch / 2], [cw, 0.12, 0, -ch / 2], [0.08, ch, -cw / 2, 0], [0.08, ch, cw / 2, 0]] as const) {
      const part = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.42), caseMat); part.position.set(shelfX + bx, cy + by, cz); part.castShadow = true; scene.add(part);
    }
    const glassShelf = new THREE.MeshPhysicalMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0, clearcoat: 1 });
    const led = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1d6, emissiveIntensity: 4, toneMapped: false });
    for (const y of [shelfY, shelfY + 0.85]) {
      const gs = new THREE.Mesh(new THREE.BoxGeometry(cw - 0.12, 0.02, 0.36), glassShelf); gs.position.set(shelfX, y, cz); scene.add(gs);
    }
    for (const y of [cy + ch / 2 - 0.06, shelfY + 0.85 - 0.02]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(cw - 0.16, 0.012, 0.02), led); strip.position.set(shelfX, y, cz + 0.16); scene.add(strip);
    }
    const caseLight = new THREE.PointLight(0xfff1d6, 0.8, 1.6, 2); caseLight.position.set(shelfX, cy + 0.6, cz + 0.1); scene.add(caseLight);
    const caseLight2 = new THREE.PointLight(0xfff1d6, 0.6, 1.2, 2); caseLight2.position.set(shelfX, shelfY + 0.55, cz + 0.1); scene.add(caseLight2);
    const glassFront = new THREE.Mesh(new THREE.PlaneGeometry(cw - 0.12, ch - 0.16), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.035, roughness: 0.05, metalness: 0, depthWrite: false }));
    glassFront.position.set(shelfX, cy, cz + 0.2); scene.add(glassFront);
    const brassPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.09), new THREE.MeshStandardMaterial({ metalness: 0.9, roughness: 0.3, map: canvasTex(512, 64, g => {
      const gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, "#f3d27a"); gr.addColorStop(0.5, "#b8862a"); gr.addColorStop(1, "#e9c46a");
      g.fillStyle = gr; g.fillRect(0, 0, 512, 64); g.fillStyle = "#2a1a06"; g.font = "bold 34px Oswald, Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("TROPHY CABINET", 256, 34);
    }) }));
    brassPlate.position.set(shelfX, cy - ch / 2 - 0.01, cz + 0.212); scene.add(brassPlate);
  }
  data.trophies.slice(0, 6).forEach((t, i) => {
    try {
      const obj = award(t.id, t.tier, font);
      const fit = (obj.userData.fit as number | undefined) ?? 1;
      obj.scale.setScalar(0.2 * fit);
      const row = i < 3 ? 0 : 1, col = i % 3;
      obj.position.set(shelfX - 0.58 + col * 0.58, (row === 0 ? shelfY : shelfY + 0.85) + 0.03 + 0.135 * (1 - fit) * 0, -D / 2 + 0.24);
      obj.rotation.y = 0.15 * (col - 1);
      scene.add(obj); tag(obj, { title: t.title, lines: [t.detail, `${t.tier.charAt(0)}${t.tier.slice(1).toLowerCase()}`] });
    } catch { /* a piece that fails to build is just left off */ }
  });
  if (!data.trophies.length) {
    const empty = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.5), new THREE.MeshBasicMaterial({ map: canvasTex(880, 200, g => { g.fillStyle = "rgba(243,239,224,.55)"; g.font = "48px Oswald, Arial"; g.textAlign = "center"; g.fillText("Trophies land here", 440, 110); }), transparent: true }));
    empty.position.set(shelfX, shelfY + 0.35, -D / 2 + 0.02); scene.add(empty);
  }

  // Honours board (right of the board): a classic club board in dark mahogany with gold-leaf lettering.
  {
    const rows = data.honours.slice(0, 8);
    const tex = canvasTex(820, 640, g => {
      const bg = g.createLinearGradient(0, 0, 0, 640); bg.addColorStop(0, "#3a1a0c"); bg.addColorStop(1, "#1d0c05");
      g.fillStyle = bg; g.fillRect(0, 0, 820, 640);
      for (let k = 0; k < 90; k++) { g.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.08})`; g.fillRect(0, Math.random() * 640, 820, 1 + Math.random() * 2); }
      const gold = g.createLinearGradient(0, 0, 0, 120); gold.addColorStop(0, "#fff1b8"); gold.addColorStop(0.45, "#e0b045"); gold.addColorStop(0.55, "#a8731a"); gold.addColorStop(1, "#f6d77a");
      g.strokeStyle = "#c9a45a"; g.lineWidth = 6; g.strokeRect(22, 22, 776, 596); g.lineWidth = 2; g.strokeRect(36, 36, 748, 568);
      g.fillStyle = gold; g.textAlign = "center"; g.textBaseline = "middle"; g.font = "bold 70px Georgia, 'Times New Roman', serif"; g.fillText("HONOURS", 410, 96);
      g.fillStyle = "#c9a45a"; g.fillRect(250, 140, 320, 3); g.beginPath(); g.arc(410, 141, 7, 0, Math.PI * 2); g.fill();
      const goldRow = "#e8c56a";
      if (!rows.length) { g.fillStyle = "rgba(232,197,106,.45)"; g.font = "italic 34px Georgia, serif"; g.fillText("Your first top-three finish goes here", 410, 330); }
      rows.forEach((r, i) => {
        const y = 196 + i * 52;
        g.fillStyle = r.position === 1 ? "#ffe9a3" : goldRow; g.font = "bold 32px Georgia, serif"; g.textAlign = "left"; g.fillText(ord(r.position).toUpperCase(), 70, y);
        g.font = "30px Georgia, serif"; g.fillText(r.competition.toUpperCase().slice(0, 22), 180, y);
        g.textAlign = "right"; g.font = "italic 28px Georgia, serif"; g.fillStyle = "rgba(232,197,106,.85)"; g.fillText(r.seasonName, 750, y);
      });
    });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a1408, roughness: 0.35 });
    const hb = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.45, 0.06), [frameMat, frameMat, frameMat, frameMat, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, metalness: 0.15 }), frameMat]);
    hb.position.set(2.25, 2.2, -D / 2 + 0.05); hb.castShadow = true; scene.add(hb);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.92, 1.52, 0.04), railMat); trim.position.set(2.25, 2.2, -D / 2 + 0.03); scene.add(trim);
    tag(hb, { title: "Honours board", lines: rows.length ? rows.map(r => `${ord(r.position)} · ${r.competition} · ${r.seasonName}${r.team ? ` (${r.team})` : ""}`) : ["Top-three finishes are lettered here in gold."] });
    pictureLight(2.25, 3.05, -D / 2 + 0.05, 1.2, 0.4);
  }

  // Chalkboard on the left wall
  const chalk = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.38, 0.05), [wood, wood, wood, wood, new THREE.MeshStandardMaterial({ map: chalkTex(data.name, data.chalk), roughness: 0.95 }), wood]);
  chalk.rotation.y = Math.PI / 2; chalk.position.set(-W / 2 + 0.04, 2.0, -2.1); scene.add(chalk);
  tag(chalk, { title: "The chalkboard", lines: data.chalk.map(r => `${r.label}: ${r.value}`) });
  pictureLight(-W / 2 + 0.04, 2.85, -2.1, 1.6, 0.6, "left");

  // Rival frame on the right wall
  if (data.rival) {
    const rv = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.3, 0.05), [wood, wood, wood, wood, new THREE.MeshStandardMaterial({ map: canvasTex(440, 520, g => {
      g.fillStyle = "#16121c"; g.fillRect(0, 0, 440, 520); g.strokeStyle = "#ffd24a"; g.lineWidth = 12; g.strokeRect(14, 14, 412, 492);
      g.fillStyle = "#ff7aa8"; g.font = "bold 40px Oswald, Arial"; g.textAlign = "center"; g.fillText("RIVAL", 220, 90);
      g.fillStyle = "#2a2333"; g.beginPath(); g.arc(220, 220, 90, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#f3efe0"; g.font = "bold 110px Oswald, Arial"; g.fillText(data.rival!.name.charAt(0).toUpperCase(), 220, 258);
      g.font = "bold 50px Oswald, Arial"; g.fillText(data.rival!.name.toUpperCase(), 220, 390);
      g.fillStyle = "#ffd24a"; g.font = "44px Oswald, Arial"; g.fillText(data.rival!.record, 220, 456);
    }), roughness: 0.6 }), wood]);
    rv.rotation.y = -Math.PI / 2; rv.position.set(W / 2 - 0.04, 2.05, -2.6); scene.add(rv);
    tag(rv, { title: `Rival: ${data.rival.name}`, lines: [`Head to head: ${data.rival.record}`] });
  }

  // Framed shirt on the right wall: the player's walk-on nickname and colours
  {
    const wk = data.walkon;
    // A proper framed walk-on shirt (back view): collar, sleeves, side panels in the second colour,
    // name across the shoulders, monogram, TKDL crest, then a box frame with a cream mount and glass sheen.
    const tex = canvasTex(640, 760, g => {
      const a = wk?.a ?? "#3a3644", b2 = wk?.b ?? "#6d6a7c";
      // frame + mount
      const fr = g.createLinearGradient(0, 0, 640, 760); fr.addColorStop(0, "#3b2412"); fr.addColorStop(0.5, "#5c3a1c"); fr.addColorStop(1, "#2a190c");
      g.fillStyle = fr; g.fillRect(0, 0, 640, 760);
      g.fillStyle = "#e9e1cc"; g.fillRect(34, 34, 572, 692);
      g.fillStyle = "#14111a"; g.fillRect(66, 66, 508, 628);
      g.strokeStyle = "#c9a45a"; g.lineWidth = 3; g.strokeRect(62, 62, 516, 636);
      // shirt body
      g.save(); g.translate(320, 120);
      const body = new Path2D("M-78 0 Q0 34 78 0 L190 52 L250 168 L180 214 L150 168 L150 520 Q0 540 -150 520 L-150 168 L-180 214 L-250 168 L-190 52 Z");
      const sh = g.createLinearGradient(-250, 0, 250, 0);
      sh.addColorStop(0, b2); sh.addColorStop(0.16, a); sh.addColorStop(0.5, a); sh.addColorStop(0.84, a); sh.addColorStop(1, b2);
      g.fillStyle = sh; g.fill(body);
      // folds / shading
      const shade = g.createLinearGradient(0, 0, 0, 540); shade.addColorStop(0, "rgba(255,255,255,.18)"); shade.addColorStop(0.35, "rgba(255,255,255,0)"); shade.addColorStop(1, "rgba(0,0,0,.35)");
      g.fillStyle = shade; g.fill(body);
      g.strokeStyle = "rgba(0,0,0,.35)"; g.lineWidth = 3; g.stroke(body);
      // side panels + sleeve cuffs in colour B
      g.fillStyle = b2;
      g.fillRect(-150, 168, 22, 352); g.fillRect(128, 168, 22, 352);
      g.beginPath(); g.moveTo(-250, 168); g.lineTo(-180, 214); g.lineTo(-170, 198); g.lineTo(-238, 152); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(250, 168); g.lineTo(180, 214); g.lineTo(170, 198); g.lineTo(238, 152); g.closePath(); g.fill();
      // collar
      g.fillStyle = b2; g.beginPath(); g.moveTo(-78, 0); g.quadraticCurveTo(0, 34, 78, 0); g.lineTo(70, -10); g.quadraticCurveTo(0, 20, -70, -10); g.closePath(); g.fill();
      // name across the shoulders, monogram below, crest at the hem
      const nick = (wk?.nickname || data.name).toUpperCase().slice(0, 14);
      g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
      g.font = `bold ${nick.length > 10 ? 40 : 50}px Oswald, Arial`; g.shadowColor = "rgba(0,0,0,.5)"; g.shadowBlur = 6;
      g.fillText(nick, 0, 110);
      g.font = "bold 170px Oswald, Arial"; g.fillStyle = b2; g.strokeStyle = "#fff"; g.lineWidth = 6;
      g.strokeText(data.name.charAt(0).toUpperCase(), 0, 280); g.fillText(data.name.charAt(0).toUpperCase(), 0, 280);
      g.shadowBlur = 0;
      g.fillStyle = "rgba(255,255,255,.9)"; g.beginPath(); g.arc(0, 440, 34, 0, Math.PI * 2); g.fill();
      g.fillStyle = a; g.font = "bold 24px Oswald, Arial"; g.fillText("TKDL", 0, 442);
      g.restore();
      // glass sheen
      const gl = g.createLinearGradient(66, 66, 574, 694); gl.addColorStop(0, "rgba(255,255,255,.10)"); gl.addColorStop(0.35, "rgba(255,255,255,0)"); gl.addColorStop(0.55, "rgba(255,255,255,.06)"); gl.addColorStop(0.62, "rgba(255,255,255,0)");
      g.fillStyle = gl; g.fillRect(66, 66, 508, 628);
    });
    const shirt = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.37, 0.08), [wood, wood, wood, wood, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 }), wood]);
    shirt.rotation.y = -Math.PI / 2; shirt.position.set(W / 2 - 0.06, 2.05, -1.05); shirt.castShadow = true; scene.add(shirt);
    pictureLight(W / 2 - 0.06, 2.95, -1.05, 0.95, 0.5, "right");
    tag(shirt, wk ? { title: `“${wk.nickname || data.name}”`, lines: ["Walk-on shirt, in their walk-on colours."] } : { title: "The shirt", lines: ["Set up a walk-on to put your nickname and colours on it."] });
  }

  // A high table and stools for the room's feel
  const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.05, 40), wood); tableTop.position.set(2.6, 1.05, -1.95); tableTop.castShadow = true; scene.add(tableTop);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.05, 12), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.8, roughness: 0.3 })); leg.position.set(2.6, 0.52, -1.95); scene.add(leg);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 30), leg.material); foot.position.set(2.6, 0.015, -1.95); scene.add(foot);

  // The bar: counter along the left wall, a back shelf of bottles, two stools
  {
    const bx = -W / 2 + 0.45, bz = 1.6;
    const counter = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.05, 2.6), wood); counter.position.set(bx + 0.35, 0.525, bz); counter.castShadow = true; counter.receiveShadow = true; scene.add(counter);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.06, 2.75), new THREE.MeshStandardMaterial({ color: 0x1b0f08, roughness: 0.25, metalness: 0.1 })); top.position.set(bx + 0.35, 1.08, bz); scene.add(top);
    const brass = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.6, 10), new THREE.MeshStandardMaterial({ color: T.rail, metalness: 0.9, roughness: 0.25 })); brass.rotation.x = Math.PI / 2; brass.position.set(bx + 0.72, 0.2, bz); scene.add(brass);
    const backShelf = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 2.4), shelfMat); backShelf.position.set(-W / 2 + 0.12, 1.75, bz); scene.add(backShelf);
    const backShelf2 = backShelf.clone(); backShelf2.position.y = 2.3; scene.add(backShelf2);
    const glassCols = [0x2f7d3a, 0x8a4b12, 0x6a1020, 0xd9c48a, 0x1f4f7a, 0x3a2a1a];
    for (let i = 0; i < 14; i++) {
      const row = i < 7 ? 0 : 1, k = i % 7, hgt = 0.26 + ((i * 13) % 5) * 0.03;
      const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, hgt, 14), new THREE.MeshStandardMaterial({ color: glassCols[(i * 5) % glassCols.length], roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85, emissive: glassCols[(i * 5) % glassCols.length], emissiveIntensity: 0.12 }));
      bottle.position.set(-W / 2 + 0.12, (row ? 2.32 : 1.77) + hgt / 2, bz - 1.0 + k * 0.32); scene.add(bottle);
    }
    const barGlow = new THREE.PointLight(T.warm, 5, 3, 2); barGlow.position.set(-W / 2 + 0.6, 2.7, bz); scene.add(barGlow);
    // Backlit mirror behind the bottles, and a warm LED strip under the counter lip
    const backlit = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.05), new THREE.MeshBasicMaterial({ toneMapped: false, color: new THREE.Color(1.4, 1.4, 1.4), map: canvasTex(512, 220, g => {
      const gr = g.createLinearGradient(0, 0, 0, 220); gr.addColorStop(0, "rgba(255,170,80,.15)"); gr.addColorStop(0.5, "rgba(255,190,110,.75)"); gr.addColorStop(1, "rgba(255,170,80,.15)");
      g.fillStyle = "#1a0d06"; g.fillRect(0, 0, 512, 220); g.fillStyle = gr; g.fillRect(0, 0, 512, 220);
    }) }));
    backlit.rotation.y = Math.PI / 2; backlit.position.set(-W / 2 + 0.02, 2.02, bz); scene.add(backlit);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.015, 2.6), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffb060, emissiveIntensity: 4, toneMapped: false })); lip.position.set(bx + 0.73, 1.02, bz); scene.add(lip);
    const stoolMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, metalness: 0.8, roughness: 0.3 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x5a1020, roughness: 0.55 });
    for (const sz of [bz - 0.6, bz + 0.6]) {
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 24), seatMat); seat.position.set(bx + 1.05, 0.78, sz); seat.castShadow = true; scene.add(seat);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.74, 10), stoolMat); pole.position.set(bx + 1.05, 0.38, sz); scene.add(pole);
      const ringS = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.012, 8, 24), stoolMat); ringS.rotation.x = Math.PI / 2; ringS.position.set(bx + 1.05, 0.3, sz); scene.add(ringS);
    }
    tag(counter, { title: "The bar", lines: [`${data.name}'s round. Last orders at the oche.`] });
  }
  // Pendant lamps
  const pendant = (x: number, z: number, light: boolean) => {
    const cordP = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.9, 6), new THREE.MeshStandardMaterial({ color: 0x111111 })); cordP.position.set(x, H - 0.45, z); scene.add(cordP);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.2, 28, 1, true), new THREE.MeshStandardMaterial({ color: 0x1d1d1d, metalness: 0.7, roughness: 0.35, side: THREE.DoubleSide })); shade.position.set(x, H - 0.98, z); scene.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffd9a0, emissiveIntensity: 6, toneMapped: false })); bulb.position.set(x, H - 1.06, z); scene.add(bulb);
    if (light) { const pl = new THREE.PointLight(0xffc98a, 6, 3.6, 1.8); pl.position.set(x, H - 1.15, z); scene.add(pl); }
  };
  pendant(2.6, -1.95, true); pendant(-W / 2 + 0.8, 1.0, false); pendant(-W / 2 + 0.8, 2.2, false); pendant(0, 1.2, true);
  beam(2.6, H - 1.06, -1.95, 2.9, 0.75, 0xffc98a, 0.014); beam(0, H - 1.06, 1.2, 3.0, 0.75, 0xffc98a, 0.012);
  beam(-W / 2 + 0.8, H - 1.06, 1.0, 2.0, 0.5, 0xffc98a, 0.012); beam(-W / 2 + 0.8, H - 1.06, 2.2, 2.0, 0.5, 0xffc98a, 0.012);
  // Rug under the high table, and a set of darts on it
  const rug = new THREE.Mesh(new THREE.CircleGeometry(0.95, 48), new THREE.MeshStandardMaterial({ roughness: 1, map: canvasTex(512, 512, g => {
    const grd = g.createRadialGradient(256, 256, 40, 256, 256, 256); grd.addColorStop(0, T.wallTop); grd.addColorStop(0.8, T.wallBottom); grd.addColorStop(0.82, "#c9a45a"); grd.addColorStop(0.86, T.wallBottom);
    g.fillStyle = grd; g.fillRect(0, 0, 512, 512);
  }) }));
  rug.rotation.x = -Math.PI / 2; rug.position.set(2.6, 0.003, -1.95); rug.receiveShadow = true; scene.add(rug);
  const dartCol = data.walkon?.a ?? "#ff2d55";
  for (let i = 0; i < 3; i++) {
    const dart = new THREE.Group();
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.09, 12), new THREE.MeshStandardMaterial({ color: 0xb8bcc8, metalness: 0.95, roughness: 0.25 })); barrel.rotation.z = Math.PI / 2; dart.add(barrel);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.005, 0.05, 8), barrel.material); tip.rotation.z = Math.PI / 2; tip.position.x = 0.07; dart.add(tip);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.06, 8), new THREE.MeshStandardMaterial({ color: 0x111111 })); shaft.rotation.z = Math.PI / 2; shaft.position.x = -0.075; dart.add(shaft);
    const flight = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.05), new THREE.MeshStandardMaterial({ color: dartCol, side: THREE.DoubleSide, roughness: 0.6 })); flight.position.x = -0.12; flight.rotation.x = Math.PI / 2; dart.add(flight);
    dart.position.set(2.5 + i * 0.07, 1.09, -2.0 + i * 0.05); dart.rotation.y = 0.4 + i * 0.12; scene.add(dart);
  }

  // Challenge pennants: one per month they helped hit a League Target or a Gaffer challenge (earned only, never sold)
  const pennants = (data.pennants ?? []).slice(0, 12).reverse();
  if (pennants.length) {
    const lineY = 3.98, z = -D / 2 + 0.08, step = 0.56, span = pennants.length * step;
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, span + 0.4, 6), new THREE.MeshStandardMaterial({ color: 0xd8c8a0, roughness: 0.8 }));
    cord.rotation.z = Math.PI / 2; cord.position.set(0, lineY, z); scene.add(cord);
    pennants.forEach((p, i) => {
      const k = PENNANT[p.kind];
      const mLabel = new Date(`${p.month}-01T12:00:00Z`).toLocaleString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).toUpperCase();
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.67), new THREE.MeshStandardMaterial({ map: pennantTex(k.colour, k.label, mLabel), transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 }));
      flag.position.set(-span / 2 + step / 2 + i * step, lineY - 0.34, z + 0.01); flag.rotation.z = ((i * 37) % 7 - 3) * 0.012; scene.add(flag);
      tag(flag, { title: `${k.label === "GAFFER" ? "👑 " : ""}${new Date(`${p.month}-01T12:00:00Z`).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}`, lines: [k.what, "Earned, never bought."] });
    });
  }

  // Exclusive rooms get their own props
  if (data.theme === "shopfloor") {
    const sign = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.42, 0.04), [wood, wood, wood, wood, new THREE.MeshStandardMaterial({ roughness: 0.4, map: canvasTex(1024, 205, g => {
      g.fillStyle = "#0b3a8a"; g.fillRect(0, 0, 1024, 205); g.fillStyle = "#e11d2e"; g.fillRect(0, 0, 150, 205);
      g.fillStyle = "#fff"; g.font = "bold 110px Oswald, Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("180", 75, 108);
      g.textAlign = "left"; g.font = "bold 84px Oswald, Arial"; g.fillText("AISLE · DARTS & FLIGHTS", 190, 108);
    }) }), wood]);
    sign.position.set(0, 3.55, -1.3); scene.add(sign);
    for (const sx of [-0.9, 0.9]) { const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.65, 6), new THREE.MeshStandardMaterial({ color: 0xcfd6e0, metalness: 0.8 })); wire.position.set(sx, 4.0, -1.3); scene.add(wire); }
    tag(sign, { title: "The Shop Floor", lines: ["Unlocked by helping hit 9 League Targets.", "Never in the Store."] });
  }
  if (data.theme === "gaffer") {
    const easel = new THREE.Group();
    const boardMesh = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.9, 0.04), [wood, wood, wood, wood, new THREE.MeshStandardMaterial({ roughness: 0.6, map: canvasTex(640, 460, g => {
      g.fillStyle = "#f4f6f2"; g.fillRect(0, 0, 640, 460);
      g.strokeStyle = "#1f8a3c"; g.lineWidth = 6; g.strokeRect(24, 24, 592, 412); g.beginPath(); g.moveTo(320, 24); g.lineTo(320, 436); g.stroke();
      g.beginPath(); g.arc(320, 230, 70, 0, Math.PI * 2); g.stroke();
      g.fillStyle = "#c8102e"; g.font = "bold 56px Oswald, Arial"; for (const [x, y] of [[150, 140], [150, 330], [230, 235]]) g.fillText("X", x, y);
      g.fillStyle = "#0b3a8a"; for (const [x, y] of [[450, 140], [450, 330], [400, 235]]) { g.beginPath(); g.arc(x, y - 18, 22, 0, Math.PI * 2); g.lineWidth = 7; g.strokeStyle = "#0b3a8a"; g.stroke(); }
      g.strokeStyle = "#c8102e"; g.lineWidth = 5; g.setLineDash([14, 10]); g.beginPath(); g.moveTo(250, 215); g.quadraticCurveTo(330, 120, 420, 205); g.stroke(); g.setLineDash([]);
      g.fillStyle = "#151515"; g.font = "bold 40px Oswald, Arial"; g.fillText("THE PLAN: T20, T20, D16", 120, 418);
    }) }), wood]);
    boardMesh.position.set(0, 1.35, 0); easel.add(boardMesh);
    const legMat = new THREE.MeshStandardMaterial({ color: 0x2a1a0c, roughness: 0.6 });
    for (const [lx, lz, rz] of [[-0.5, 0.06, 0.1], [0.5, 0.06, -0.1], [0, -0.35, 0]] as const) {
      const legM = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.9, 8), legMat); legM.position.set(lx, 0.92, lz); legM.rotation.z = rz; if (lz < 0) legM.rotation.x = -0.2; easel.add(legM);
    }
    easel.position.set(1.25, 0, -2.3); easel.rotation.y = -0.25; scene.add(easel);
    tag(boardMesh, { title: "The Gaffer's Office", lines: ["Unlocked by being the Gaffer for 3 challenges that were hit.", "Never in the Store."] });
  }

  // Camera: stand at the oche-ish spot and look round the room
  const camera = new THREE.PerspectiveCamera(w / h < 0.8 ? 66 : 52, w / h, 0.05, 50);
  camera.position.set(0, 1.8, 1.0);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.72, -1.6); controls.enablePan = false; controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.minDistance = 1.2; controls.maxDistance = 4.8;
  controls.minPolarAngle = 1.2; controls.maxPolarAngle = 1.72;
  controls.minAzimuthAngle = -0.9; controls.maxAzimuthAngle = 0.9;
  controls.update();

  // Post: bloom on the neon, bulbs and LEDs, then a soft vignette. Half-res bloom keeps phones smooth.
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.32, 0.3, 2.2); composer.addPass(bloom);
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null }, amount: { value: 0.55 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform sampler2D tDiffuse; uniform float amount; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - 0.5; float v = smoothstep(0.85, 0.2, length(d * vec2(1.0, 1.15))); c.rgb *= mix(1.0 - amount, 1.0, v); gl_FragColor = c; }",
  }));
  composer.addPass(new OutputPass());

  // "Look at" spots: glide the camera round the room to each wall (the drag limits follow, so you can
  // still look about from there without leaving the room).
  const SPOTS: Record<ClubSpot, { target: [number, number, number]; pos: [number, number, number] }> = {
    board:    { target: [0, 1.72, -1.6], pos: [0, 1.8, 1.0] },
    trophies: { target: [-2.2, 1.95, -D / 2 + 0.2], pos: [-1.9, 1.9, -0.4] },
    honours:  { target: [2.25, 2.15, -D / 2 + 0.1], pos: [2.1, 1.95, -0.2] },
    chalk:    { target: [-W / 2 + 0.1, 2.0, -2.1], pos: [0.6, 1.9, -1.9] },
    shirt:    { target: [W / 2 - 0.1, 2.05, -1.05], pos: [-0.4, 1.9, -1.0] },
    bar:      { target: [-W / 2 + 0.6, 1.5, 1.6], pos: [1.2, 1.75, 1.0] },
  };
  let anim: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t0: number } | null = null;
  const look = (k: ClubSpot) => {
    const sp = SPOTS[k];
    const to = new THREE.Vector3(...sp.pos), tTo = new THREE.Vector3(...sp.target);
    const az = Math.atan2(to.x - tTo.x, to.z - tTo.z);
    controls.minAzimuthAngle = -Infinity; controls.maxAzimuthAngle = Infinity;
    anim = { from: camera.position.clone(), to, tFrom: controls.target.clone(), tTo, t0: performance.now() };
    pendingLimits = [az - 0.6, az + 0.6];
  };
  let pendingLimits: [number, number] | null = null;

  // Walk: tap the floor and glide there, still facing the same way. A ring marks the spot.
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.2, 40), new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0, toneMapped: false }));
  marker.rotation.x = -Math.PI / 2; marker.position.y = 0.01; scene.add(marker);
  let markerT = -1;
  // No closer to the board than the oche.
  const ROOM = { x: W / 2 - 0.45, zMin: -D / 2 + 2.3, zMax: D / 2 - 0.4 };
  const walkTo = (p: THREE.Vector3) => {
    const x = THREE.MathUtils.clamp(p.x, -ROOM.x, ROOM.x), z = THREE.MathUtils.clamp(p.z, ROOM.zMin, ROOM.zMax);
    const dir = controls.target.clone().sub(camera.position); dir.y = 0; dir.normalize();
    const to = new THREE.Vector3(x, camera.position.y, z);
    const tTo = to.clone().add(dir.multiplyScalar(1.6)); tTo.y = controls.target.y;
    tTo.x = THREE.MathUtils.clamp(tTo.x, -W / 2 + 0.1, W / 2 - 0.1); tTo.z = THREE.MathUtils.clamp(tTo.z, -D / 2 + 0.1, D / 2 - 0.1);
    controls.minAzimuthAngle = -Infinity; controls.maxAzimuthAngle = Infinity;
    anim = { from: camera.position.clone(), to, tFrom: controls.target.clone(), tTo, t0: performance.now() };
    pendingLimits = null;
    marker.position.x = x; marker.position.z = z; markerT = performance.now();
  };

  // Tap to inspect
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let downAt = 0, downX = 0, downY = 0;
  const onDown = (e: PointerEvent) => { downAt = performance.now(); downX = e.clientX; downY = e.clientY; };
  const onUp = (e: PointerEvent) => {
    if (performance.now() - downAt > 350 || Math.hypot(e.clientX - downX, e.clientY - downY) > 8) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickables, true)[0];
    const fl = ray.intersectObject(floor)[0];
    if (fl && (!hit || fl.distance < hit.distance)) { walkTo(fl.point); onPick(null); return; }
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && !o.userData.info) o = o.parent;
    onPick(o ? o.userData.info as ClubInfo : null);
  };
  renderer.domElement.addEventListener("pointerdown", onDown);
  renderer.domElement.addEventListener("pointerup", onUp);

  let frame = 0, disposed = false, t0 = performance.now();
  const loop = () => {
    if (disposed) return;
    const t = (performance.now() - t0) / 1000;
    neonGlow.intensity = 3.6 + Math.sin(t * 3.1) * 0.25 + (Math.random() < 0.01 ? -1.5 : 0);
    if (anim) {
      const k = Math.min(1, (performance.now() - anim.t0) / 900), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      camera.position.lerpVectors(anim.from, anim.to, e); controls.target.lerpVectors(anim.tFrom, anim.tTo, e);
      if (k >= 1) { anim = null; if (pendingLimits) { controls.minAzimuthAngle = pendingLimits[0]; controls.maxAzimuthAngle = pendingLimits[1]; pendingLimits = null; } }
    }
    controls.update();
    // Never look out through a wall
    camera.position.x = THREE.MathUtils.clamp(camera.position.x, -W / 2 + 0.25, W / 2 - 0.25);
    camera.position.z = THREE.MathUtils.clamp(camera.position.z, -D / 2 + 0.6, D / 2 - 0.25);
    if (markerT > 0) { const m = (performance.now() - markerT) / 900; (marker.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - m); marker.scale.setScalar(1 + m * 0.6); if (m > 1) markerT = -1; }
    neon180.material.opacity = 0.9 + Math.sin(t * 2.3) * 0.08; neonBar.material.opacity = Math.random() < 0.006 ? 0.35 : 1;
    composer.render(); frame = requestAnimationFrame(loop);
  };
  loop();
  const onResize = () => { const W2 = el.clientWidth, H2 = el.clientHeight; renderer.setSize(W2, H2); composer.setSize(W2, H2); bloom.resolution.set(W2 / 2, H2 / 2); camera.aspect = W2 / H2; camera.updateProjectionMatrix(); };
  window.addEventListener("resize", onResize);

  const dispose = () => {
    disposed = true; cancelAnimationFrame(frame); window.removeEventListener("resize", onResize); controls.dispose();
    renderer.domElement.removeEventListener("pointerdown", onDown); renderer.domElement.removeEventListener("pointerup", onUp);
    scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry?.dispose(); for (const mat of ([] as THREE.Material[]).concat(m.material)) { for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose(); mat.dispose(); } } });
    composer.dispose(); scene.environment?.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
  };
  return { dispose, look };
}
