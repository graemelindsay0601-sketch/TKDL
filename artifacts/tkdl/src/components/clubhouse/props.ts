/**
 * Clubhouse props built properly in 3D: the framed walk-on shirt (a shaped, fabric-textured shirt in a
 * shadow-box frame behind glass) and the bar (panelled counter, back bar with mirror and bottles,
 * beer taps, pints, stools). Both return a group plus the meshes a tap can inspect.
 */
import * as THREE from "three";

function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const shade = (hex: string, k: number) => { const c = new THREE.Color(hex); c.offsetHSL(0, 0, k); return `#${c.getHexString()}`; };

// ── Framed shirt ─────────────────────────────────────────────────────────────

/** Back view of a darts shirt, ~0.78m across the sleeves, in metres (origin at the centre). */
function shirtShape() {
  const s = new THREE.Shape();
  s.moveTo(-0.085, 0.34);                       // collar left
  s.quadraticCurveTo(0, 0.315, 0.085, 0.34);    // back neckline
  s.lineTo(0.2, 0.3);                           // shoulder
  s.quadraticCurveTo(0.31, 0.25, 0.39, 0.11);   // sleeve top
  s.lineTo(0.3, 0.04);                          // sleeve hem
  s.lineTo(0.215, 0.13);                        // underarm
  s.quadraticCurveTo(0.2, -0.1, 0.205, -0.36);  // side seam
  s.quadraticCurveTo(0, -0.385, -0.205, -0.36); // hem
  s.quadraticCurveTo(-0.2, -0.1, -0.215, 0.13);
  s.lineTo(-0.3, 0.04);
  s.lineTo(-0.39, 0.11);
  s.quadraticCurveTo(-0.31, 0.25, -0.2, 0.3);
  s.closePath();
  return s;
}

/** Sublimated darts-shirt print (back view): tonal gradient, angular shards and streaks in the second
 *  colour, piped side panels and cuffs, the nickname arched across the shoulders, a tonal board motif. */
function shirtPrint(a: string, b: string, nick: string, initial: string) {
  const W = 1024, H = 1024; // maps x -0.4..0.4, y -0.4..0.4 (canvas y is flipped: top of the shirt at small y)
  return tex(W, H, g => {
    const base = g.createLinearGradient(0, 0, 0, H); base.addColorStop(0, shade(a, 0.08)); base.addColorStop(0.55, a); base.addColorStop(1, shade(a, -0.12));
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    // fine tonal pinstripe
    g.save(); g.globalAlpha = 0.07; g.strokeStyle = "#fff"; g.lineWidth = 2;
    for (let x = -H; x < W; x += 18) { g.beginPath(); g.moveTo(x, H); g.lineTo(x + H, 0); g.stroke(); }
    g.restore();
    // tonal dartboard motif in the middle of the back
    g.save(); g.globalAlpha = 0.1; g.strokeStyle = "#fff"; g.lineWidth = 6;
    for (const r of [60, 120, 190, 250]) { g.beginPath(); g.arc(512, 560, r, 0, Math.PI * 2); g.stroke(); }
    for (let k = 0; k < 20; k++) { const an = (k / 20) * Math.PI * 2; g.beginPath(); g.moveTo(512 + Math.cos(an) * 60, 560 + Math.sin(an) * 60); g.lineTo(512 + Math.cos(an) * 250, 560 + Math.sin(an) * 250); g.stroke(); }
    g.restore();
    // angular shards rising from the hem and the sides in the second colour
    const shard = (pts: [number, number][], col: string, alpha: number) => { g.globalAlpha = alpha; g.fillStyle = col; g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const [x, y] of pts.slice(1)) g.lineTo(x, y); g.closePath(); g.fill(); };
    shard([[180, H], [330, 640], [420, 700], [360, H]], b, 0.95);
    shard([[300, H], [470, 760], [520, 790], [440, H]], b, 0.75);
    shard([[844, H], [690, 620], [600, 690], [660, H]], b, 0.95);
    shard([[720, H], [560, 770], [510, 800], [590, H]], b, 0.7);
    shard([[0, 560], [260, 470], [250, 520], [0, 640]], b, 0.85);
    shard([[W, 560], [764, 470], [774, 520], [W, 640]], b, 0.85);
    // white streaks along the shards
    g.globalAlpha = 0.55; g.strokeStyle = "#ffffff"; g.lineWidth = 5;
    for (const [x0, y0, x1, y1] of [[330, 640, 210, H], [690, 620, 814, H], [260, 470, 0, 565], [764, 470, W, 565]]) { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
    g.globalAlpha = 1;
    // piped side panels and sleeve cuffs
    for (const x of [246, 752]) { g.fillStyle = b; g.fillRect(x, 330, 26, 700); g.fillStyle = "rgba(255,255,255,.85)"; g.fillRect(x - 3, 330, 3, 700); g.fillRect(x + 26, 330, 3, 700); }
    g.fillStyle = b; g.fillRect(0, 300, 175, 44); g.fillRect(849, 300, 175, 44);
    g.fillStyle = "rgba(255,255,255,.85)"; g.fillRect(0, 296, 175, 4); g.fillRect(849, 296, 175, 4);
    // collar band and nape label
    g.fillStyle = b; g.beginPath(); g.ellipse(512, 42, 112, 36, 0, 0, Math.PI); g.fill();
    g.fillStyle = "rgba(255,255,255,.9)"; g.font = "bold 22px Oswald, Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("TKDL", 512, 100);
    // nickname, arched across the shoulders
    const name = nick.toUpperCase().slice(0, 14);
    const size = name.length > 10 ? 64 : 80;
    g.font = `bold ${size}px Oswald, Arial`;
    const total = g.measureText(name).width, R = 900, cy = 220 + R;
    let ang = -total / 2 / R;
    for (const ch of name) {
      const cw = g.measureText(ch).width;
      g.save(); g.translate(512 + Math.sin(ang + cw / 2 / R) * R, cy - Math.cos(ang + cw / 2 / R) * R); g.rotate(ang + cw / 2 / R);
      g.shadowColor = "rgba(0,0,0,.45)"; g.shadowBlur = 8; g.shadowOffsetY = 4;
      g.lineWidth = 10; g.strokeStyle = shade(b, -0.2); g.strokeText(ch, 0, 0);
      g.shadowBlur = 0; g.shadowOffsetY = 0; g.fillStyle = "#ffffff"; g.fillText(ch, 0, 0);
      g.restore(); ang += cw / R;
    }
    // initial in a shield under the name
    g.save(); g.translate(512, 420);
    g.fillStyle = shade(b, -0.1); g.strokeStyle = "#fff"; g.lineWidth = 6;
    g.beginPath(); g.moveTo(-70, -80); g.lineTo(70, -80); g.lineTo(70, 20); g.quadraticCurveTo(70, 70, 0, 100); g.quadraticCurveTo(-70, 70, -70, 20); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "#fff"; g.font = "bold 120px Oswald, Arial"; g.fillText(initial, 0, 8);
    g.restore();
  });
}

/** Bump map: soft folds and creases where the shirt is pinned into the frame. */
function shirtBump() {
  return tex(512, 512, g => {
    g.fillStyle = "#808080"; g.fillRect(0, 0, 512, 512);
    const fold = (x0: number, y0: number, x1: number, y1: number, w: number, a: number) => {
      const gr = g.createLinearGradient(x0 - w, y0, x0 + w, y0); gr.addColorStop(0, "rgba(128,128,128,0)"); gr.addColorStop(0.5, `rgba(${a > 0 ? 255 : 0},${a > 0 ? 255 : 0},${a > 0 ? 255 : 0},${Math.abs(a)})`); gr.addColorStop(1, "rgba(128,128,128,0)");
      g.strokeStyle = gr; g.lineWidth = w; g.lineCap = "round"; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + 20, (y0 + y1) / 2, x1, y1); g.stroke();
    };
    fold(150, 120, 120, 420, 26, 0.35); fold(360, 130, 400, 430, 30, 0.3); fold(256, 300, 230, 500, 22, -0.25); fold(60, 160, 140, 190, 16, 0.3); fold(450, 160, 370, 190, 16, 0.3);
    g.globalAlpha = 0.12; for (let k = 0; k < 9000; k++) { g.fillStyle = Math.random() < 0.5 ? "#fff" : "#000"; g.fillRect(Math.random() * 512, Math.random() * 512, 1, 1); }
  }, false);
}

export function buildShirtFrame(opts: { a: string; b: string; nick: string; initial: string; rail: number }) {
  const group = new THREE.Group();
  const FW = 1.12, FH = 1.3, DEPTH = 0.11;
  // Shadow-box moulding: black lacquer with a gold inner lip
  const moulding = new THREE.MeshStandardMaterial({ color: 0x0d0b0a, roughness: 0.28, metalness: 0.2 });
  const gold = new THREE.MeshStandardMaterial({ color: opts.rail, metalness: 0.9, roughness: 0.22 });
  const t = 0.075;
  for (const [w, h, x, y] of [[FW, t, 0, FH / 2 - t / 2], [FW, t, 0, -FH / 2 + t / 2], [t, FH, -FW / 2 + t / 2, 0], [t, FH, FW / 2 - t / 2, 0]] as const) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, DEPTH), moulding); m.position.set(x, y, DEPTH / 2); m.castShadow = true; group.add(m);
  }
  const lipW = FW - 2 * t, lipH = FH - 2 * t;
  for (const [w, h, x, y] of [[lipW, 0.012, 0, lipH / 2], [lipW, 0.012, 0, -lipH / 2], [0.012, lipH, -lipW / 2, 0], [0.012, lipH, lipW / 2, 0]] as const) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.02), gold); m.position.set(x, y, DEPTH - 0.005); group.add(m);
  }
  // Backing: dark suede, with a cream mount border and a V-groove
  const back = new THREE.Mesh(new THREE.PlaneGeometry(lipW, lipH), new THREE.MeshStandardMaterial({ roughness: 1, map: tex(512, 600, g => {
    g.fillStyle = "#ece4cf"; g.fillRect(0, 0, 512, 600);
    g.fillStyle = "#c9b98f"; g.fillRect(20, 20, 472, 560);
    g.fillStyle = "#ece4cf"; g.fillRect(25, 25, 462, 550);
    g.fillStyle = "#15121a"; g.fillRect(40, 40, 432, 520);
    for (let k = 0; k < 3000; k++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.025})`; g.fillRect(40 + Math.random() * 432, 40 + Math.random() * 520, 2, 2); }
  }) }));
  back.position.z = 0.002; back.receiveShadow = true; group.add(back);
  // The shirt: an extruded, bevelled shape with the print on the front and folds in the bump map
  const geo = new THREE.ExtrudeGeometry(shirtShape(), { depth: 0.015, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 3, curveSegments: 24 });
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + 0.4) / 0.8, (pos.getY(i) + 0.4) / 0.8);
  uv.needsUpdate = true;
  // A gentle bow, as if the shirt were stuffed and pinned rather than flat
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i); pos.setZ(i, pos.getZ(i) + 0.03 * Math.cos(x * 3.2) * Math.cos(y * 2.4)); }
  geo.computeVertexNormals();
  const bump = shirtBump();
  const fabric = new THREE.MeshStandardMaterial({ map: shirtPrint(opts.a, opts.b, opts.nick, opts.initial), bumpMap: bump, bumpScale: 0.8, roughness: 0.72, metalness: 0, sheenColor: undefined } as THREE.MeshStandardMaterialParameters);
  const shirt = new THREE.Mesh(geo, fabric); shirt.scale.setScalar(1.12); shirt.position.set(0, 0.04, 0.012); shirt.castShadow = true; shirt.receiveShadow = true; group.add(shirt);
  // Glass with a faint reflection
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(lipW, lipH), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.06, roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, depthWrite: false }));
  glass.position.z = DEPTH - 0.012; group.add(glass);
  // Brass nameplate on the mount
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.055, 0.006), [gold, gold, gold, gold, new THREE.MeshStandardMaterial({ metalness: 0.85, roughness: 0.3, map: tex(512, 88, g => {
    const gr = g.createLinearGradient(0, 0, 0, 88); gr.addColorStop(0, "#f6dc8c"); gr.addColorStop(0.5, "#b9892c"); gr.addColorStop(1, "#ecc96e");
    g.fillStyle = gr; g.fillRect(0, 0, 512, 88); g.strokeStyle = "#7a5512"; g.lineWidth = 4; g.strokeRect(8, 8, 496, 72);
    g.fillStyle = "#2a1a06"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = "bold 42px Georgia, serif"; g.fillText(`“${opts.nick.toUpperCase().slice(0, 16)}”`, 256, 46);
  }) }), gold]);
  plate.position.set(0, -lipH / 2 + 0.045, 0.01); group.add(plate);
  return { group, pick: [shirt, back, glass] as THREE.Object3D[] };
}

// ── The bar ──────────────────────────────────────────────────────────────────

/** A bottle turned on a lathe: body, shoulder, neck, cap. */
function bottleGeo(kind: "wine" | "whisky" | "gin" | "rum" | "liqueur") {
  const P = (pts: [number, number][]) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 28);
  switch (kind) {
    case "wine": return P([[0, 0], [0.036, 0], [0.037, 0.01], [0.037, 0.2], [0.03, 0.24], [0.014, 0.27], [0.013, 0.33], [0.015, 0.335], [0, 0.335]]);
    case "whisky": return P([[0, 0], [0.042, 0], [0.044, 0.01], [0.044, 0.17], [0.036, 0.2], [0.016, 0.22], [0.015, 0.26], [0.018, 0.262], [0.018, 0.285], [0, 0.285]]);
    case "gin": return P([[0, 0], [0.04, 0], [0.041, 0.01], [0.041, 0.18], [0.03, 0.205], [0.017, 0.215], [0.016, 0.245], [0.02, 0.247], [0.02, 0.265], [0, 0.265]]);
    case "rum": return P([[0, 0], [0.038, 0], [0.038, 0.16], [0.02, 0.2], [0.013, 0.25], [0.013, 0.29], [0.016, 0.292], [0, 0.292]]);
    default: return P([[0, 0], [0.032, 0], [0.034, 0.02], [0.03, 0.14], [0.038, 0.18], [0.012, 0.23], [0.011, 0.27], [0.014, 0.272], [0, 0.272]]);
  }
}
const BOTTLES: { kind: "wine" | "whisky" | "gin" | "rum" | "liqueur"; glass: number; liquid: number; label: string; labelBg: string; labelInk: string }[] = [
  { kind: "whisky", glass: 0xd8c6a0, liquid: 0x9a5a12, label: "SINGLE MALT", labelBg: "#efe4c6", labelInk: "#3a2410" },
  { kind: "gin", glass: 0xc9e6e0, liquid: 0xe8f4f0, label: "OCHE GIN", labelBg: "#1d3b44", labelInk: "#e7d7a0" },
  { kind: "wine", glass: 0x1f3a1a, liquid: 0x3a0a12, label: "RED", labelBg: "#efe9dc", labelInk: "#5a1020" },
  { kind: "rum", glass: 0x5a3010, liquid: 0x6a3008, label: "DARK RUM", labelBg: "#111", labelInk: "#d4a640" },
  { kind: "liqueur", glass: 0xd8eee0, liquid: 0x2f8a3a, label: "MINT", labelBg: "#0d3b1c", labelInk: "#f0f0e0" },
  { kind: "whisky", glass: 0xe0d0b0, liquid: 0xb87420, label: "BLENDED", labelBg: "#20140a", labelInk: "#e8c56a" },
  { kind: "gin", glass: 0xe6f0ff, liquid: 0xffffff, label: "VODKA", labelBg: "#e8eef6", labelInk: "#1a2a4a" },
];

function bottle(i: number) {
  const b = BOTTLES[i % BOTTLES.length];
  const g = new THREE.Group();
  const glass = new THREE.Mesh(bottleGeo(b.kind), new THREE.MeshPhysicalMaterial({ color: b.glass, transparent: true, opacity: 0.55, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05 }));
  g.add(glass);
  const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.15, 20), new THREE.MeshStandardMaterial({ color: b.liquid, roughness: 0.2, transparent: true, opacity: 0.9 }));
  liquid.position.y = 0.085; liquid.scale.set(b.kind === "whisky" ? 1.3 : 1.1, 1, b.kind === "whisky" ? 1.3 : 1.1); g.add(liquid);
  const label = new THREE.Mesh(new THREE.CylinderGeometry(0.0425, 0.0425, 0.075, 28, 1, true, -1.2, 2.4), new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide, map: tex(256, 128, x => {
    x.fillStyle = b.labelBg; x.fillRect(0, 0, 256, 128); x.strokeStyle = b.labelInk; x.lineWidth = 4; x.strokeRect(8, 8, 240, 112);
    x.fillStyle = b.labelInk; x.textAlign = "center"; x.textBaseline = "middle"; x.font = "bold 30px Georgia, serif"; x.fillText(b.label, 128, 56, 220);
    x.font = "16px Georgia, serif"; x.fillText("TKDL · EST. 2026", 128, 92);
  }) }));
  label.position.y = 0.1; label.rotation.y = Math.PI / 2; label.scale.set(b.kind === "whisky" ? 1.05 : 0.97, 1, b.kind === "whisky" ? 1.05 : 0.97); g.add(label);
  return g;
}

function pint(full = true) {
  const g = new THREE.Group();
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.034, 0.15, 24, 1, true), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, roughness: 0.05, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }));
  glass.position.y = 0.075; g.add(glass);
  if (full) {
    const beer = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.032, 0.12, 24), new THREE.MeshStandardMaterial({ color: 0xc8811c, roughness: 0.15, transparent: true, opacity: 0.88, emissive: 0x3a1c00, emissiveIntensity: 0.4 }));
    beer.position.y = 0.062; g.add(beer);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.0415, 0.04, 0.022, 24), new THREE.MeshStandardMaterial({ color: 0xf6efdc, roughness: 0.9 }));
    head.position.y = 0.133; g.add(head);
  }
  const mat = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.003, 24), new THREE.MeshStandardMaterial({ roughness: 0.9, map: tex(128, 128, x => {
    x.fillStyle = "#f2ead6"; x.fillRect(0, 0, 128, 128); x.fillStyle = "#b8102e"; x.beginPath(); x.arc(64, 64, 52, 0, Math.PI * 2); x.fill();
    x.fillStyle = "#f2ead6"; x.font = "bold 30px Oswald, Arial"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("TKDL", 64, 66);
  }) }));
  mat.position.y = -0.001; g.add(mat);
  return g;
}

/** The bar, built against a wall: local x runs out into the room from the wall at x = 0; the counter runs along z. */
export function buildBar(opts: { wood: number; rail: number; panel: THREE.Texture; length: number }) {
  const group = new THREE.Group();
  const L = opts.length;
  const woodTop = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(opts.wood).multiplyScalar(0.85), roughness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.12 });
  const woodBody = new THREE.MeshStandardMaterial({ color: opts.wood, roughness: 0.45 });
  const brass = new THREE.MeshStandardMaterial({ color: opts.rail, metalness: 0.92, roughness: 0.22 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x0c0a09, roughness: 0.4 });

  // Counter: panelled front, thick glossy top with a rounded nosing, brass foot rail on brackets
  const cx = 1.15; // counter front, out from the wall
  const front = opts.panel.clone(); front.repeat.set(L / 1.6, 1); front.needsUpdate = true;
  // Box faces: +x (the panelled front, facing the room), -x, +y, -y, +z, -z
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.02, L), [new THREE.MeshStandardMaterial({ map: front, roughness: 0.5 }), woodBody, woodBody, woodBody, woodBody, woodBody]);
  body.position.set(cx - 0.275, 0.51, 0); body.castShadow = true; body.receiveShadow = true; group.add(body);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.06, L + 0.1), woodTop); top.position.set(cx - 0.3, 1.05, 0); top.castShadow = true; top.receiveShadow = true; group.add(top);
  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, L + 0.1, 20), woodTop); nose.rotation.x = Math.PI / 2; nose.position.set(cx + 0.06, 1.045, 0); group.add(nose);
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, L, 16), brass); rail.rotation.x = Math.PI / 2; rail.position.set(cx + 0.16, 0.2, 0); group.add(rail);
  for (let z = -L / 2 + 0.3; z <= L / 2 - 0.3; z += (L - 0.6) / 3) {
    const br = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.02, 0.02), brass); br.position.set(cx + 0.08, 0.2, z); group.add(br);
  }
  const kick = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, L), dark); kick.position.set(cx - 0.02, 0.06, 0); group.add(kick);
  // Warm LED under the bar top's overhang
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.01, L - 0.1), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffa850, emissiveIntensity: 4, toneMapped: false }));
  led.position.set(cx + 0.02, 1.005, 0); group.add(led);

  // Beer taps: a brass tower with three handles and a drip tray
  const tap = new THREE.Group();
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.32, 20), brass); tower.position.y = 0.16; tap.add(tower);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.42, 16), brass); arm.rotation.x = Math.PI / 2; arm.position.y = 0.32; tap.add(arm);
  const handleCols = ["#b8102e", "#1f5fa8", "#1f8a3c"];
  [-0.15, 0, 0.15].forEach((z, i) => {
    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.08, 10), brass); spout.position.set(0.02, 0.28, z); tap.add(spout);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.17, 12), new THREE.MeshStandardMaterial({ color: handleCols[i], roughness: 0.35 })); handle.position.set(-0.005, 0.42, z); handle.rotation.z = -0.12; tap.add(handle);
    const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.008, 18), brass); badge.rotation.z = Math.PI / 2; badge.position.set(0.012, 0.45, z); tap.add(badge);
  });
  const tray = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.015, 0.5), new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.9, roughness: 0.35 })); tray.position.set(0.07, 0.008, 0); tap.add(tray);
  tap.position.set(cx - 0.45, 1.08, -0.35); group.add(tap);
  // Pints on mats
  const p1 = pint(true); p1.position.set(cx - 0.12, 1.08, 0.45); group.add(p1);
  const p2 = pint(true); p2.position.set(cx - 0.2, 1.08, 0.75); group.add(p2);
  const p3 = pint(false); p3.position.set(cx - 0.1, 1.08, -0.95); group.add(p3);

  // Back bar: wooden unit with a mirror, three glass shelves of bottles, brass edges and backlight
  const bw = 0.32;
  const unit = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.95, L - 0.2), woodBody); unit.position.set(bw / 2, 0.475, 0); unit.castShadow = true; group.add(unit);
  const unitTop = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.04, 0.04, L - 0.15), woodTop); unitTop.position.set(bw / 2, 0.97, 0); group.add(unitTop);
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(L - 0.5, 1.15), new THREE.MeshStandardMaterial({ color: 0x8a7a68, metalness: 1, roughness: 0.08 }));
  mirror.rotation.y = Math.PI / 2; mirror.position.set(0.012, 1.68, 0); group.add(mirror);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(L - 0.5, 1.15), new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, map: tex(256, 128, g => {
    const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, "rgba(255,160,70,0)"); gr.addColorStop(0.75, "rgba(255,170,80,.35)"); gr.addColorStop(1, "rgba(255,170,80,.05)");
    g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
  }) }));
  glow.rotation.y = Math.PI / 2; glow.position.set(0.016, 1.68, 0); group.add(glow);
  // Frame round the mirror
  for (const [h2, y, d] of [[0.06, 2.28, L - 0.38], [0.06, 1.08, L - 0.38]] as const) { const fr = new THREE.Mesh(new THREE.BoxGeometry(0.05, h2, d), woodBody); fr.position.set(0.025, y, 0); group.add(fr); }
  for (const z of [-(L - 0.44) / 2, (L - 0.44) / 2]) { const fr = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.26, 0.06), woodBody); fr.position.set(0.025, 1.68, z); group.add(fr); }
  const shelfGlass = new THREE.MeshPhysicalMaterial({ color: 0xd6f0ff, transparent: true, opacity: 0.3, roughness: 0.05, clearcoat: 1 });
  const shelfLed = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffc070, emissiveIntensity: 3.5, toneMapped: false });
  let n = 0;
  for (const y of [1.32, 1.72, 2.1]) {
    const sh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.015, L - 0.6), shelfGlass); sh.position.set(0.12, y, 0); group.add(sh);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.02, L - 0.6), brass); edge.position.set(0.22, y, 0); group.add(edge);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.006, L - 0.62), shelfLed); strip.position.set(0.21, y - 0.012, 0); group.add(strip);
    const count = 9;
    for (let k = 0; k < count; k++) {
      const b = bottle(n++); b.position.set(0.11, y + 0.008, -((L - 0.8) / 2) + k * ((L - 0.8) / (count - 1)) + ((n * 7) % 5) * 0.006); b.rotation.y = (k % 3) * 0.4 - 0.4; b.scale.setScalar(y > 2 ? 0.85 : 1); group.add(b);
    }
  }
  // Glasses hanging upside down over the counter
  const rackBar = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 1.2), woodBody); rackBar.position.set(cx - 0.35, 2.55, 0.4); group.add(rackBar);
  for (let k = 0; k < 6; k++) {
    const wg = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.006, 0], [0.006, 0.08], [0.004, 0.09], [0.04, 0.13], [0.045, 0.19], [0.04, 0.2]].map(([x, y]) => new THREE.Vector2(x, y)), 20),
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, roughness: 0.04, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }));
    wg.rotation.x = Math.PI; wg.position.set(cx - 0.35 + ((k % 2) ? 0.07 : -0.07), 2.53, -0.1 + Math.floor(k / 2) * 0.35); group.add(wg);
  }
  // Stools: turned wood legs with rungs and a buttoned leather seat
  const leather = new THREE.MeshStandardMaterial({ color: 0x4a1010, roughness: 0.5, metalness: 0.05 });
  for (const z of [-0.7, 0.05, 0.8]) {
    const st = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.19, 0.07, 32), leather); seat.position.y = 0.76; seat.castShadow = true; st.add(seat);
    const cushion = new THREE.Mesh(new THREE.SphereGeometry(0.2, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), leather); cushion.scale.y = 0.22; cushion.position.y = 0.795; st.add(cushion);
    const button = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), brass); button.position.y = 0.84; st.add(button);
    const studs = new THREE.Mesh(new THREE.TorusGeometry(0.195, 0.006, 6, 48), brass); studs.rotation.x = Math.PI / 2; studs.position.y = 0.76; st.add(studs);
    for (let k = 0; k < 4; k++) {
      const a2 = k * Math.PI / 2 + Math.PI / 4;
      const legM = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.74, 10), woodBody);
      legM.position.set(Math.cos(a2) * 0.13, 0.37, Math.sin(a2) * 0.13); legM.rotation.set(Math.sin(a2) * 0.09, 0, -Math.cos(a2) * 0.09); st.add(legM);
    }
    const rung = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.011, 8, 32), brass); rung.rotation.x = Math.PI / 2; rung.position.y = 0.26; st.add(rung);
    st.position.set(cx + 0.45, 0, z); st.rotation.y = z; group.add(st);
  }
  // Gilded pub sign over the back bar
  const sign = new THREE.Mesh(new THREE.BoxGeometry(L - 0.4, 0.42, 0.05), [woodBody, woodBody, woodBody, woodBody, new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.15, map: tex(1024, 160, g => {
    g.fillStyle = "#0f2a1e"; g.fillRect(0, 0, 1024, 160);
    g.strokeStyle = "#c9a45a"; g.lineWidth = 6; g.strokeRect(10, 10, 1004, 140); g.lineWidth = 2; g.strokeRect(22, 22, 980, 116);
    const gold = g.createLinearGradient(0, 30, 0, 130); gold.addColorStop(0, "#fff1b8"); gold.addColorStop(0.45, "#e0b045"); gold.addColorStop(0.55, "#a8731a"); gold.addColorStop(1, "#f6d77a");
    g.fillStyle = gold; g.textAlign = "center"; g.textBaseline = "middle"; g.font = "bold 84px Georgia, serif"; g.fillText("THE OCHE BAR", 512, 86);
    g.fillStyle = "#c9a45a"; for (const x of [70, 954]) { g.beginPath(); g.arc(x, 80, 10, 0, Math.PI * 2); g.fill(); }
  }) }), woodBody]);
  sign.rotation.y = Math.PI / 2; sign.position.set(0.03, 2.82, 0); group.add(sign);

  return { group, pick: [body, top] as THREE.Object3D[] };
}
