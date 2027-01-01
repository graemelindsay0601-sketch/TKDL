/**
 * TKDL LIVE — Chalky and Ton as real 3D people (Graeme, 1 Jan 2027: "the hosts look almost 2d and stationary").
 *
 * Two rigged models sit at the desk. Their body movement is motion capture of real people talking and listening
 * (moves.glb, shared: both have the same skeleton); on top of it this file adds what makes them look present:
 * lips that follow the line, blinking, eyes that settle on the camera or each other, nods and expressions.
 * Models, textures and movement are from Microsoft Rocketbox (MIT licence, see public/broadcast/hosts3d/LICENSE.txt).
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import type { PresenterState } from "../presenters/presenter-config";
import { mouthBeats, MOUTHS, type Beat } from "./lip-sync";

export type HostSide = "left" | "right";
const DIR = "/broadcast/hosts3d/";
const FILES: Record<HostSide, string> = { left: "chalky.glb", right: "ton.glb" };
const SCALE = 1.27;
const REST = ["sit_a", "sit_b"], TALK = ["talk_1", "talk_2", "talk_3", "talk_4", "talk_5", "talk_6", "talk_7"];

/** How each pose the director asks for reads on a face. Left and right differ a little, as real faces do. */
const FACES: Record<PresenterState, Record<string, number>> = {
  neutral:    { MouthSmileLeft: 0.5, MouthSmileRight: 0.42 },
  speaking:   { MouthSmileLeft: 0.45, MouthSmileRight: 0.38, BrowInnerUp: 0.1 },
  explaining: { BrowInnerUp: 0.22, BrowOuterUpLeft: 0.12, MouthSmileLeft: 0.3, MouthSmileRight: 0.25 },
  thinking:   { BrowDownLeft: 0.35, BrowDownRight: 0.22, MouthFrownLeft: 0.12, MouthFrownRight: 0.1 },
  amused:     { Grin: 0.62, MouthSmileLeft: 0.4, MouthSmileRight: 0.35, CheekSquintLeft: 0.6, CheekSquintRight: 0.55, BrowOuterUpRight: 0.15 },
  surprised:  { BrowInnerUp: 0.7, BrowOuterUpLeft: 0.6, BrowOuterUpRight: 0.55, EyeWideLeft: 0.5, EyeWideRight: 0.5 },
  listening:  { MouthSmileLeft: 0.55, MouthSmileRight: 0.45, BrowInnerUp: 0.08, CheekSquintLeft: 0.1, CheekSquintRight: 0.1 },
  confident:  { Grin: 0.22, MouthSmileLeft: 0.6, MouthSmileRight: 0.4, BrowOuterUpLeft: 0.18, CheekSquintLeft: 0.2, CheekSquintRight: 0.15 },
};
/** Who they are, whatever the pose: Ton's resting face is stern, and he's the fun one. */
const MANNER: Record<HostSide, Record<string, number>> = {
  left: { BrowInnerUp: 0.05 },
  right: { BrowInnerUp: 0.32, BrowOuterUpLeft: 0.28, BrowOuterUpRight: 0.24, Grin: 0.14, MouthSmileLeft: 0.3, MouthSmileRight: 0.25, CheekSquintLeft: 0.12, CheekSquintRight: 0.12 },
};
const FACE_KEYS = [...new Set([...Object.values(FACES), ...Object.values(MANNER)].flatMap(f => Object.keys(f)))];

type Person = {
  root: THREE.Group; mixer: THREE.AnimationMixer; actions: Map<string, THREE.AnimationAction>; playing: string; until: number;
  face: THREE.Mesh; idx: Record<string, number>; neck: THREE.Object3D; head: THREE.Object3D; eyes: THREE.Object3D[];
  gaze: THREE.Vector3; yaw: number; pitch: number; seed: number;
  beats: Beat[]; lineT0: number; lineEnd: number; state: PresenterState;
  blinkAt: number; nodT0: number; nodAt: number; nodAmp: number; dartAt: number; dart: THREE.Vector2; glanceUntil: number; glanceAt: number;
};
export type Hosts3D = {
  say: (side: HostSide, text: string, holdMs: number, now: number) => void;
  setState: (side: HostSide, state: PresenterState) => void;
  update: (dt: number, now: number, speaker: HostSide | null, camera: THREE.Vector3) => void;
  objects: THREE.Object3D[];
};

const Y = new THREE.Vector3(0, 1, 0);
const qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), qC = new THREE.Quaternion(), vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3();
/** Turn a bone by a world-space rotation, whatever its parents are doing. */
function turnWorld(o: THREE.Object3D, world: THREE.Quaternion) {
  o.parent!.getWorldQuaternion(qB); qC.copy(qB).invert();
  o.quaternion.premultiply(qC.multiply(world).multiply(qB)); o.updateWorldMatrix(false, true);
}

/** Loads both hosts and puts them at the desk. Rejects if anything is missing, so the caller can keep the photo cards. */
export async function loadHosts3D(scene: THREE.Scene, place: Record<HostSide, { x: number; y: number; z: number; yaw: number }>, clock: () => number): Promise<Hosts3D> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [left, right, moves] = await Promise.all([FILES.left, FILES.right, "moves.glb"].map(f => loader.loadAsync(`${DIR}${f}?v=1`)));
  const now0 = clock(), people = {} as Record<HostSide, Person>;
  for (const [side, gltf] of [["left", left], ["right", right]] as const) {
    const root = new THREE.Group(), p = place[side];
    root.add(gltf.scene); root.scale.setScalar(SCALE); root.position.set(p.x, p.y, p.z); root.rotation.y = p.yaw;
    let face: THREE.Mesh | null = null; const bones: Record<string, THREE.Object3D> = {};
    gltf.scene.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) { bones[o.name] = o; return; }
      m.frustumCulled = false; m.castShadow = m.receiveShadow = true;
      if (m.morphTargetDictionary && (!face || Object.keys(m.morphTargetDictionary).length)) face ??= m;
      const mat = m.material as THREE.MeshStandardMaterial; mat.envMapIntensity = 0.7;
      if (mat.name.endsWith("opacity")) { mat.transparent = false; mat.alphaTest = 0.42; mat.alphaToCoverage = true; mat.side = THREE.DoubleSide; mat.depthWrite = true; }
      if (mat.name.endsWith("head")) { mat.normalScale.set(0.75, 0.75); mat.color.setRGB(1.1, 0.97, 0.91); } // studio make-up: a touch warmer
    });
    if (!face || !bones.Head || !bones.Neck) throw new Error("host model incomplete");
    // Hair strands and skin are separate pieces of the same face; move them together.
    gltf.scene.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m !== face && m.morphTargetInfluences && face) m.morphTargetInfluences = (face as THREE.Mesh).morphTargetInfluences; });
    const mixer = new THREE.AnimationMixer(gltf.scene), actions = new Map<string, THREE.AnimationAction>();
    for (const clip of moves.animations) actions.set(clip.name, mixer.clipAction(clip));
    const first = side === "left" ? REST[0] : REST[1], a = actions.get(first)!; a.play(); a.time = side === "left" ? 2 : 7;
    scene.add(root);
    people[side] = {
      root, mixer, actions, playing: first, until: now0 + a.getClip().duration * 800, face, idx: (face as THREE.Mesh).morphTargetDictionary!, neck: bones.Neck, head: bones.Head, eyes: [bones.LEye, bones.REye].filter(Boolean),
      gaze: new THREE.Vector3(0, 1.7, 4), yaw: 0, pitch: 0, seed: side === "left" ? 0.3 : 2.1, beats: [], lineT0: 0, lineEnd: 0, state: "listening",
      blinkAt: now0 + (side === "left" ? 900 : 2100), nodT0: -1e9, nodAt: now0 + 3000, nodAmp: 0, dartAt: 0, dart: new THREE.Vector2(), glanceUntil: 0, glanceAt: now0 + 4000,
    };
  }

  const play = (p: Person, name: string, now: number, fade: number) => {
    const next = p.actions.get(name), prev = p.actions.get(p.playing); if (!next || name === p.playing) return;
    next.reset(); next.setLoop(THREE.LoopRepeat, Infinity); next.play(); if (prev) next.crossFadeFrom(prev, fade, false);
    p.playing = name; p.until = now + (next.getClip().duration - fade) * 1000;
  };
  const pick = (list: string[], not: string) => { const l = list.filter(n => n !== not); return l[Math.floor(Math.random() * l.length)]; };

  const update: Hosts3D["update"] = (dt, now, speaker, camera) => {
    for (const side of ["left", "right"] as const) {
      const p = people[side], other = people[side === "left" ? "right" : "left"];
      const talking = speaker === side && now < p.lineEnd, k = (secs: number) => 1 - Math.exp(-dt / secs);

      // ── Body: talk with the hands while speaking, rest them on the desk otherwise ──
      const inTalk = p.playing.startsWith("talk");
      if (talking && !inTalk && p.lineEnd - now > 1500) play(p, pick(TALK, p.playing), now, 0.7);
      else if (!talking && inTalk) play(p, pick(REST, p.playing), now, 0.9);
      else if (now > p.until) play(p, talking ? pick(TALK, p.playing) : p.state === "thinking" && !inTalk ? "sit_think" : pick(REST, p.playing), now, 0.9);
      p.mixer.update(dt); p.root.updateMatrixWorld(true);

      // ── Who they're looking at: the speaker plays to camera with glances across; the listener watches the speaker ──
      if (now > p.glanceAt) { p.glanceUntil = now + 900 + Math.random() * 1300; p.glanceAt = p.glanceUntil + (talking ? 2600 : 4200) + Math.random() * 3800; }
      const glancing = now < p.glanceUntil;
      const atCamera = speaker === null ? !glancing : talking || speaker === side ? !glancing : glancing && Math.sin(p.glanceAt) > 0.2;
      if (atCamera) vA.copy(camera); else other.head.getWorldPosition(vA).add(vB.set(0, 0.1, 0));
      p.gaze.lerp(vA, k(0.16));
      // Head: bring it part of the way round; the eyes do the rest, as people do.
      p.head.getWorldPosition(vB).add(vC.set(0, 0.09 * SCALE, 0)); vC.copy(p.gaze).sub(vB);
      const want = Math.atan2(vC.x, vC.z), wantPitch = Math.atan2(vC.y, Math.hypot(vC.x, vC.z));
      const f = facing(p), cur = Math.atan2(f.x, f.z), curPitch = Math.asin(THREE.MathUtils.clamp(f.y, -1, 1));
      const share = atCamera ? 0.82 : 0.68;
      p.yaw += (THREE.MathUtils.clamp(wrap(want - cur) * share, -0.95, 0.95) - p.yaw) * k(0.28);
      p.pitch += (THREE.MathUtils.clamp((wantPitch - curPitch) * 0.8, -0.35, 0.35) - p.pitch) * k(0.3);
      if (now > p.nodAt) { p.nodT0 = now; p.nodAmp = talking ? 0.045 + Math.random() * 0.05 : speaker ? 0.05 + Math.random() * 0.06 : 0; p.nodAt = now + (talking ? 1500 : 3200) + Math.random() * 2600; }
      const nk = THREE.MathUtils.clamp((now - p.nodT0) / (talking ? 620 : 950), 0, 1), nod = p.nodAmp * Math.sin(nk * Math.PI * (talking ? 1 : 2)) * (1 - nk * 0.4);
      const t = now / 1000, sway = Math.sin(t * 0.43 + p.seed) * 0.02 + Math.sin(t * 0.91 + p.seed * 3) * 0.01;
      turnWorld(p.neck, qA.setFromAxisAngle(Y, p.yaw * 0.42)); turnWorld(p.head, qA.setFromAxisAngle(Y, p.yaw * 0.58 + sway));
      const side2 = vA.copy(facing(p)).cross(Y).normalize(); // the head's own left-right axis, level
      turnWorld(p.head, qA.setFromAxisAngle(side2, p.pitch - nod));

      // ── Eyes: settle on the target with tiny darts, never beyond what an eye can do ──
      if (now > p.dartAt) { p.dart.set((Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.03); p.dartAt = now + 500 + Math.random() * 1700; }
      const h = facing(p), hy = Math.atan2(h.x, h.z), hp = Math.asin(THREE.MathUtils.clamp(h.y, -1, 1));
      const ey = THREE.MathUtils.clamp(wrap(want - hy) + p.dart.x, -0.5, 0.5), ep = THREE.MathUtils.clamp(wantPitch - hp + p.dart.y, -0.22, 0.22);
      for (const e of p.eyes) { turnWorld(e, qA.setFromAxisAngle(Y, ey)); turnWorld(e, qA.setFromAxisAngle(side2, ep)); }

      // ── Face ──
      const m = p.face.morphTargetInfluences!, set = (name: string, v: number, secs: number) => { const i = p.idx[name]; if (i !== undefined) m[i] += (v - m[i]) * k(secs); };
      const look = FACES[speaker === side || speaker === null ? p.state : "listening"];
      const beat = talking ? p.beats.find(b => now - p.lineT0 >= b.from && now - p.lineT0 < b.to) : undefined;
      for (const key of FACE_KEYS) {
        // a wide smile and a moving mouth fight each other, so ease the smile while talking
        let v = (look[key] ?? 0) + (MANNER[side][key] ?? 0); if (talking && beat?.mouth && (key === "Grin" || key.startsWith("MouthSmile"))) v *= 0.5;
        if (beat?.stress && key.startsWith("Brow") && !key.startsWith("BrowDown")) v += 0.22;
        set(key, Math.min(1, v), 0.18);
      }
      for (const name of MOUTHS) set(name, beat?.mouth === name ? (name === "PP" || name === "FF" ? 0.9 : 0.72) : 0, beat?.mouth === name ? 0.035 : 0.055);
      // Blink: 60ms down, 110ms up, sometimes twice; surprise keeps the eyes open longer.
      const bt = now - p.blinkAt; let lid = 0;
      if (bt >= 0) { lid = bt < 60 ? bt / 60 : bt < 95 ? 1 : 1 - (bt - 95) / 110; if (bt > 205) { lid = 0; p.blinkAt = now + (Math.random() < 0.14 ? 130 : 1900 + Math.random() * 3600) * (p.state === "surprised" ? 1.5 : 1); } }
      for (const n of ["EyeBlinkLeft", "EyeBlinkRight"]) { const i = p.idx[n]; if (i !== undefined) m[i] = Math.max(0, Math.min(1, lid)); }
    }
  };
  return {
    objects: [people.left.root, people.right.root], update,
    setState: (side, state) => { people[side].state = state; },
    say: (side, text, holdMs, now) => {
      const p = people[side]; p.beats = mouthBeats(text, Math.max(600, holdMs - 350)); p.lineT0 = now + 180; p.lineEnd = p.lineT0 + (p.beats[p.beats.length - 1]?.to ?? 0);
      people[side === "left" ? "right" : "left"].lineEnd = 0;
    },
  };
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const fwd = new THREE.Vector3(), rest = new WeakMap<THREE.Object3D, THREE.Vector3>();
/** Which way the face points, in the world. The bone's own axes are arbitrary, so its forward is worked out once. */
function facing(p: { head: THREE.Object3D; face: THREE.Mesh; root: THREE.Object3D }) {
  let local = rest.get(p.head);
  if (!local) {
    // The bind pose looks straight ahead (+z in the model), so undo the bind rotation of the head bone.
    const sk = p.face as unknown as THREE.SkinnedMesh, i = sk.skeleton.bones.findIndex(b => b === p.head);
    const bind = new THREE.Matrix4().copy(sk.skeleton.boneInverses[i]).invert().premultiply(sk.bindMatrix);
    const q = new THREE.Quaternion(); bind.decompose(new THREE.Vector3(), q, new THREE.Vector3());
    const model = new THREE.Vector3(0, 0, 1); local = model.applyQuaternion(q.invert()); rest.set(p.head, local);
  }
  return fwd.copy(local).applyQuaternion(p.head.getWorldQuaternion(qB)).normalize();
}
