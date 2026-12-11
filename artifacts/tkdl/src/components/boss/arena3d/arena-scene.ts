// Boss Battle's 3D arena (part 4, behind boss_extras). A round stage in a dark bowl, staged like a
// big fight night: a glowing rim in the world's colour, sweeping light beams, a crowd of phone lights
// in the stands, pyro columns and haze. The boss is a giant hologram of its portrait framed by a ring
// of light. Three short sequences, all built in code (no downloads):
//   entrance – camera sweeps in, lights strike, pyro, the boss rises and its name slams in
//   win      – the hologram glitches and shatters into sparks, gold shower, "DEFEATED"
//   loss     – the boss looms closer, red light floods the arena, its victory line
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

export type ArenaMode = "entrance" | "win" | "loss";
export type ArenaOpts = {
  mode: ArenaMode;
  /** The boss portrait as an SVG string (copied from the rendered BossPortrait). */
  portraitSvg: string;
  name: string; kicker: string; line: string;
  /** World colour (rim, beams, crowd tint) and the boss's own colour (sparks). */
  colour: string; bossColour: string;
  manualClock?: boolean;
};

export const ARENA_MS: Record<ArenaMode, number> = { entrance: 5200, win: 4400, loss: 3800 };

const GOLD = 0xffc24a;
const glowMat = (c: THREE.ColorRepresentation, k: number, extra: THREE.MeshBasicMaterialParameters = {}) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false, ...extra });
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(1 - t, 3));
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const span = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** A soft round dot for particles and crowd lights. */
function dotTex() {
  return canvasTex(64, 64, g => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.35, "rgba(255,255,255,.55)"); r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  });
}

/** The name plate: chrome-and-gold name over a kicker, and the boss's line underneath. */
function plateTex(name: string, kicker: string, line: string, accent: string) {
  return canvasTex(2048, 640, g => {
    g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `600 60px "Oswald", "Arial Narrow", sans-serif`; g.fillStyle = accent;
    g.shadowColor = accent; g.shadowBlur = 24;
    g.fillText(kicker.toUpperCase().split("").join(" "), 1024, 90);
    let size = 250; g.font = `700 ${size}px "Oswald", "Arial Narrow", sans-serif`;
    while (g.measureText(name.toUpperCase()).width > 1900 && size > 120) { size -= 10; g.font = `700 ${size}px "Oswald", "Arial Narrow", sans-serif`; }
    const gr = g.createLinearGradient(0, 200, 0, 420); gr.addColorStop(0, "#ffffff"); gr.addColorStop(0.5, "#ffe7a0"); gr.addColorStop(0.52, "#d9a440"); gr.addColorStop(1, "#fff3c8");
    g.shadowColor = "rgba(255,190,60,.85)"; g.shadowBlur = 40; g.fillStyle = gr;
    g.fillText(name.toUpperCase(), 1024, 310);
    g.shadowBlur = 10; g.shadowColor = "rgba(0,0,0,.8)"; g.font = `italic 500 66px "Oswald", "Arial Narrow", sans-serif`; g.fillStyle = "#f4efff";
    g.fillText(line ? `“${line}”` : "", 1024, 530);
  });
}

async function svgTexture(svg: string): Promise<THREE.Texture> {
  // The copied SVG already has a size and maybe no namespace: set both once, or the image won't load.
  const fixed = svg.replace(/<svg\b([^>]*)>/, (_m, attrs: string) => `<svg${attrs.replace(/\s(width|height|xmlns)="[^"]*"/g, "")} xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">`);
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(fixed)}`;
  const img = new Image(); img.decoding = "async"; img.src = src;
  await img.decode().catch(() => undefined);
  return canvasTex(1024, 1024, g => { try { g.drawImage(img, 0, 0, 1024, 1024); } catch { /* blank hologram is fine */ } });
}

type Burst = { pts: THREE.Points; vel: Float32Array; start: number; life: number; gravity: number };

export async function buildArena(el: HTMLElement, o: ArenaOpts) {
  let virtualNow = 0;
  const now = () => (o.manualClock ? virtualNow : performance.now());
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(el.clientWidth || 1, el.clientHeight || 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95; renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  el.appendChild(renderer.domElement);

  const world = new THREE.Color(o.colour), bossC = new THREE.Color(o.bossColour);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x040309);
  scene.fog = new THREE.FogExp2(new THREE.Color(0x05040a).lerp(world, 0.06), 0.045);
  scene.add(new THREE.HemisphereLight(0x8a86a8, 0x050409, 0.35));
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
  const dot = dotTex();

  // the stage: a glossy disc with a glowing rim in the world colour and a gold inner ring
  const stage = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.5, 0.5, 96), new THREE.MeshStandardMaterial({ color: 0x07060c, metalness: 0.7, roughness: 0.28 }));
  stage.position.y = -0.25; scene.add(stage);
  const rimMat = glowMat(world, 0.2);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(4.22, 0.04, 10, 160), rimMat); rim.rotation.x = Math.PI / 2; rim.position.y = 0.01; scene.add(rim);
  const innerMat = glowMat(GOLD, 0.15);
  const inner = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.022, 8, 128), innerMat); inner.rotation.x = Math.PI / 2; inner.position.y = 0.012; scene.add(inner);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 64), new THREE.MeshStandardMaterial({ color: 0x030207, roughness: 0.4, metalness: 0.5 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.5; scene.add(floor);

  // the stands: a bowl of crowd phone lights behind and around the stage
  const CROWD = 1400;
  const crowdPos = new Float32Array(CROWD * 3), crowdCol = new Float32Array(CROWD * 3), crowdPhase = new Float32Array(CROWD);
  for (let i = 0; i < CROWD; i++) {
    const a = Math.PI * (0.05 + Math.random() * 0.9) + Math.PI; // behind the boss, wrapping round
    const tier = Math.random(); const r = 11 + tier * 9;
    crowdPos.set([Math.cos(a) * r, 0.6 + tier * 7 + Math.random() * 0.4, Math.sin(a) * r], i * 3);
    const c = Math.random() < 0.7 ? new THREE.Color(0xfff2d8) : world.clone();
    crowdCol.set([c.r, c.g, c.b], i * 3); crowdPhase[i] = Math.random() * Math.PI * 2;
  }
  const crowdGeo = new THREE.BufferGeometry();
  crowdGeo.setAttribute("position", new THREE.BufferAttribute(crowdPos, 3));
  crowdGeo.setAttribute("color", new THREE.BufferAttribute(crowdCol, 3));
  const crowdMat = new THREE.PointsMaterial({ size: 0.16, map: dot, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.2 });
  const crowd = new THREE.Points(crowdGeo, crowdMat); scene.add(crowd);

  // light beams: tall additive cones from rigs above, sweeping in the world colour
  const beams: { m: THREE.Mesh; phase: number; x: number }[] = [];
  const beamGeo = new THREE.ConeGeometry(1.1, 14, 24, 1, true); beamGeo.translate(0, -7, 0);
  for (let i = 0; i < 8; i++) {
    const x = (i - 3.5) * 2.1;
    const m = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? new THREE.Color(GOLD) : world.clone(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
    m.position.set(x, 12, -6 + Math.abs(x) * 0.25); scene.add(m); beams.push({ m, phase: i * 0.7, x });
  }

  // the hologram: the portrait on a plane, a ring of light behind it, a shaft of light from above
  const holoTex = await svgTexture(o.portraitSvg);
  const holoMat = new THREE.MeshBasicMaterial({ map: holoTex, transparent: true, toneMapped: false, depthWrite: false, color: new THREE.Color(1.5, 1.5, 1.5) });
  const holo = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), holoMat);
  const holoGroup = new THREE.Group(); holoGroup.add(holo); scene.add(holoGroup);
  const haloMat = glowMat(world, 1.6, { transparent: true, opacity: 0 });
  const halo = new THREE.Mesh(new THREE.TorusGeometry(2.45, 0.03, 10, 160), haloMat); halo.position.z = -0.1; holoGroup.add(halo);
  const halo2Mat = glowMat(GOLD, 1.3, { transparent: true, opacity: 0 });
  const halo2 = new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.012, 8, 160), halo2Mat); halo2.position.z = -0.15; holoGroup.add(halo2);
  const shaftMat = new THREE.MeshBasicMaterial({ color: world.clone().lerp(new THREE.Color(0xffffff), 0.4), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
  const shaftGeo = new THREE.CylinderGeometry(1.6, 2.6, 16, 32, 1, true); shaftGeo.translate(0, 8, 0);
  const shaft = new THREE.Mesh(shaftGeo, shaftMat); scene.add(shaft);
  const HOLO_Y = 3.55, HOLO_Z = -0.6;
  holoGroup.position.set(0, o.mode === "entrance" ? -2.6 : HOLO_Y, HOLO_Z);

  // name plate in front of the stage
  const plateMat = new THREE.MeshBasicMaterial({ map: plateTex(o.name, o.kicker, o.line, `#${world.getHexString()}`), transparent: true, opacity: 0, toneMapped: false, depthWrite: false, depthTest: false });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 2.0), plateMat); plate.position.set(0, 0.95, 1.6); plate.renderOrder = 10; scene.add(plate);

  // a key light that swings colour with the mood
  const key = new THREE.PointLight(world, 0, 30, 1.4); key.position.set(0, 6, 4); scene.add(key);

  // particles: pyro columns, sparks and showers
  let bursts: Burst[] = [];
  const burst = (at: THREE.Vector3, colour: THREE.ColorRepresentation, n: number, speed: number, up: number, spread: number, life: number, size: number, gravity = 4) => {
    const pos = new Float32Array(n * 3), vel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos.set([at.x + (Math.random() - 0.5) * spread * 0.3, at.y + (Math.random() - 0.5) * spread * 0.3, at.z + (Math.random() - 0.5) * spread * 0.3], i * 3);
      const a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random() * 0.8);
      vel.set([Math.cos(a) * s * spread, up * (0.5 + Math.random()) + Math.random() * speed, Math.sin(a) * s * spread * 0.6], i * 3);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: new THREE.Color(colour).multiplyScalar(2.2), size, map: dot, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    scene.add(pts); bursts.push({ pts, vel, start: now(), life, gravity });
  };
  const removeBurst = (b: Burst) => { scene.remove(b.pts); b.pts.geometry.dispose(); (b.pts.material as THREE.Material).dispose(); };
  const pyro = (x: number) => burst(new THREE.Vector3(x, 0.2, -1.2), GOLD, 260, 1.2, 9, 0.35, 1400, 0.12, 6);

  // post: bloom, then a soft vignette
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.9, 0.55, 0.82); composer.addPass(bloom);
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null }, amount: { value: 0.5 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform sampler2D tDiffuse; uniform float amount; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - 0.5; float v = smoothstep(0.85, 0.2, length(d * vec2(1.0, 0.9))); c.rgb *= mix(1.0 - amount, 1.0, v); gl_FragColor = c; }",
  }));
  composer.addPass(new OutputPass());
  let portrait = false;
  const resize = () => {
    const w = el.clientWidth || 1, h = el.clientHeight || 1; renderer.setSize(w, h); composer.setSize(w, h);
    bloom.resolution.set(w / 2, h / 2); camera.aspect = w / h; portrait = h > w;
    camera.fov = portrait ? 58 : 42; camera.updateProjectionMatrix();
  };
  resize();
  const ro = new ResizeObserver(resize); ro.observe(el);

  // the timeline
  const t0 = now();
  const fired = new Set<string>();
  const once = (k: string, t: number, at: number, fn: () => void) => { if (t >= at && !fired.has(k)) { fired.add(k); fn(); } };
  const red = new THREE.Color(0xff2d3a);
  let shattered = false;
  let lastT = t0;
  const look = new THREE.Vector3();

  const frame = () => {
    const t = now() - t0, s = t / 1000;
    // the plate is sized for landscape: shrink it to fit a phone held upright
    const plateFit = portrait ? (o.mode === "entrance" ? 0.82 : 0.66) : 1;
    // crowd twinkle (cheap: one opacity, plus a slow drift of the whole bowl)
    crowd.rotation.y = Math.sin(s * 0.08) * 0.03;

    if (o.mode === "entrance") {
      const strike = span(t, 1500, 1900), rise = ease(span(t, 2100, 3300)), plateIn = ease(span(t, 3300, 3700));
      // camera: a low sweep round the stage, then a slow push towards the boss
      const a = -0.9 + ease(span(t, 0, 2600)) * 0.9;
      const dist = 13 - ease(span(t, 0, 5200)) * 3.6 - (portrait ? -2.5 : 0);
      camera.position.set(Math.sin(a) * dist, 1.2 + ease(span(t, 0, 3000)) * 1.5, Math.cos(a) * dist);
      look.set(0, 1.4 + rise * 1.6, HOLO_Z); camera.lookAt(look);
      rimMat.color.copy(world).multiplyScalar(0.25 + strike * 2.4);
      innerMat.color.set(GOLD).multiplyScalar(0.15 + strike * 1.6);
      crowdMat.opacity = 0.2 + strike * 0.7;
      key.intensity = strike * 60;
      for (const b of beams) { (b.m.material as THREE.MeshBasicMaterial).opacity = strike * 0.075; b.m.rotation.z = Math.sin(s * 0.9 + b.phase) * 0.35; b.m.rotation.x = 0.25 + Math.cos(s * 0.7 + b.phase) * 0.15; }
      once("pyro", t, 1600, () => { pyro(-3.4); pyro(3.4); });
      once("pyro2", t, 3300, () => { pyro(-2.2); pyro(2.2); burst(new THREE.Vector3(0, HOLO_Y, HOLO_Z), world, 180, 1.6, 1, 1.4, 1500, 0.09, 1); });
      holoGroup.position.y = -2.6 + rise * (HOLO_Y + 2.6);
      holoMat.opacity = 0.2 + rise * 0.8;
      haloMat.opacity = rise; halo2Mat.opacity = rise * 0.8; halo.rotation.z = s * 0.4; halo2.rotation.z = -s * 0.25;
      shaftMat.opacity = rise * 0.022;
      plateMat.opacity = plateIn; plate.scale.setScalar((1.25 - plateIn * 0.25) * plateFit);
    } else {
      // finish: start on the boss, already up
      const dist = (portrait ? 12.5 : 10) - ease(span(t, 0, 4000)) * 1.6;
      const a = Math.sin(s * 0.3) * 0.18;
      camera.position.set(Math.sin(a) * dist, 2.4, Math.cos(a) * dist); look.set(0, HOLO_Y - 0.4, HOLO_Z); camera.lookAt(look);
      crowdMat.opacity = 0.85; haloMat.opacity = shattered ? 0 : 1; halo2Mat.opacity = shattered ? 0 : 0.8;
      halo.rotation.z = s * 0.4; halo2.rotation.z = -s * 0.25;
      for (const b of beams) { (b.m.material as THREE.MeshBasicMaterial).opacity = 0.07; b.m.rotation.z = Math.sin(s * 1.4 + b.phase) * 0.4; }
      if (o.mode === "win") {
        const glitch = span(t, 300, 1500);
        holo.position.x = glitch > 0 && glitch < 1 ? (Math.random() - 0.5) * 0.25 * glitch : 0;
        holoMat.color.setScalar(1.5 + glitch * 1.5 * (Math.random() < 0.3 ? 1 : 0.2));
        rimMat.color.copy(world).lerp(new THREE.Color(GOLD), span(t, 1500, 1800)).multiplyScalar(1.5);
        innerMat.color.set(GOLD).multiplyScalar(1.1);
        key.color.copy(world).lerp(new THREE.Color(GOLD), span(t, 1500, 1800)); key.intensity = 40 + span(t, 1500, 1700) * 60 - span(t, 1700, 2600) * 50;
        once("shatter", t, 1500, () => {
          shattered = true; holoMat.opacity = 0;
          const c = new THREE.Vector3(0, HOLO_Y, HOLO_Z);
          burst(c, bossC, 420, 2.2, 1.5, 2.2, 2200, 0.1, 2); burst(c, GOLD, 260, 2.6, 2, 1.8, 2600, 0.08, 3);
          pyro(-3.4); pyro(3.4);
        });
        once("shower", t, 2000, () => { for (const x of [-2.4, 0, 2.4]) burst(new THREE.Vector3(x, 9, -0.5), GOLD, 160, 0.4, -0.5, 1.6, 2400, 0.07, 3); });
        const pIn = ease(span(t, 2100, 2500)); plateMat.opacity = pIn; plate.scale.setScalar((1.25 - pIn * 0.25) * plateFit);
        shaftMat.opacity = shattered ? 0.01 : 0.022;
      } else {
        const loom = ease(span(t, 200, 2200));
        holoGroup.position.set(0, HOLO_Y + loom * 0.35, HOLO_Z + loom * 1.1); holoGroup.scale.setScalar(1 + loom * 0.2);
        holoMat.opacity = 1; holoMat.color.setScalar(1.5 + Math.sin(s * 9) * 0.08);
        rimMat.color.copy(world).lerp(red, loom).multiplyScalar(2.4); innerMat.color.copy(red).multiplyScalar(0.4 + loom);
        key.color.copy(world).lerp(red, loom); key.intensity = 40 + loom * 90;
        for (const b of beams) (b.m.material as THREE.MeshBasicMaterial).color.copy(red);
        shaftMat.color.copy(red); shaftMat.opacity = 0.015 + loom * 0.02;
        once("embers", t, 900, () => burst(new THREE.Vector3(0, 0.3, -0.5), red, 300, 0.8, 3, 3, 2600, 0.08, -0.6));
        const pIn = ease(span(t, 1900, 2300)); plateMat.opacity = pIn; plate.scale.setScalar((1.2 - pIn * 0.2) * plateFit);
      }
    }

    // particles (real elapsed time, so slow phones don't slow the sparks)
    const tn = now(); const dt = Math.min(0.05, Math.max(0, (tn - lastT) / 1000)); lastT = tn;
    for (const b of bursts) {
      const age = (tn - b.start) / 1000, k = clamp01(age / (b.life / 1000));
      const arr = (b.pts.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        b.vel[i + 1] -= b.gravity * dt;
        arr[i] += b.vel[i] * dt; arr[i + 1] += b.vel[i + 1] * dt; arr[i + 2] += b.vel[i + 2] * dt;
      }
      b.pts.geometry.attributes.position.needsUpdate = true;
      (b.pts.material as THREE.PointsMaterial).opacity = 1 - k * k;
    }
    const dead = bursts.filter(b => tn - b.start > b.life); dead.forEach(removeBurst); bursts = bursts.filter(b => !dead.includes(b));
    composer.render();
  };

  let raf = 0;
  const loop = () => { frame(); raf = requestAnimationFrame(loop); };
  if (!o.manualClock) raf = requestAnimationFrame(loop);

  return {
    /** Recording only: advance the virtual clock and draw one frame. */
    step(ms: number) { virtualNow += ms; frame(); },
    dispose() {
      cancelAnimationFrame(raf); ro.disconnect(); bursts.forEach(removeBurst); bursts = [];
      scene.traverse(x => { const m = x as THREE.Mesh; m.geometry?.dispose?.(); const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach(y => { (y as THREE.MeshBasicMaterial).map?.dispose(); y.dispose(); }); });
      dot.dispose(); composer.dispose(); renderer.dispose(); renderer.domElement.remove();
    },
  };
}
export type Arena = Awaited<ReturnType<typeof buildArena>>;
