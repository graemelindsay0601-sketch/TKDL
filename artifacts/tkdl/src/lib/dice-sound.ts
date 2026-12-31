/** The dice hitting the table (Graeme, 30 Dec 2026). Made on the spot, so there's nothing to download. On until it's switched off on this device. */
const KEY = "tkdl_dice_sound";
export const soundOn = () => { try { return localStorage.getItem(KEY) !== "off"; } catch { return true; } };
export const setSound = (on: boolean) => { try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* only a convenience */ } };

let ctx: AudioContext | null = null, noise: AudioBuffer | null = null;
/** Phones only let a page make a sound once it's been tapped, so this goes in the tap itself. */
export function wakeSound(): void {
  if (!soundOn()) return;
  try { ctx ??= new AudioContext(); if (ctx.state === "suspended") void ctx.resume(); } catch { /* no sound here */ }
}
function knock(at: number, loud: number): void {
  if (!ctx) return;
  if (!noise) { noise = ctx.createBuffer(1, ctx.sampleRate * .12, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3; }
  // The click of the edge, and the table under it.
  const n = ctx.createBufferSource(), band = ctx.createBiquadFilter(), g = ctx.createGain(), low = ctx.createOscillator(), lg = ctx.createGain();
  n.buffer = noise; band.type = "bandpass"; band.frequency.value = 1500 + Math.random() * 1300; band.Q.value = 1.6;
  g.gain.setValueAtTime(loud * .9, at); g.gain.exponentialRampToValueAtTime(.001, at + .09); n.connect(band).connect(g).connect(ctx.destination); n.start(at);
  low.frequency.setValueAtTime(190 + Math.random() * 40, at); low.frequency.exponentialRampToValueAtTime(85, at + .08);
  lg.gain.setValueAtTime(loud * .5, at); lg.gain.exponentialRampToValueAtTime(.001, at + .12); low.connect(lg).connect(ctx.destination); low.start(at); low.stop(at + .14);
}
/** Bounces that get closer and quieter, the last as the dice settle `land` seconds from now. */
export function rollSound(land: number, dice: number): void {
  if (!soundOn() || !ctx) return;
  try {
    const now = ctx.currentTime + .02;
    for (let i = 0; i < dice; i++) for (const [back, loud] of land > .5 ? [[.86, .5], [.52, .34], [.27, .22], [.1, .13], [0, .08]] : [[0, .4]]) knock(Math.max(now, now + land - back + i * .13 + Math.random() * .03), loud);
  } catch { /* never in the way of the game */ }
}
