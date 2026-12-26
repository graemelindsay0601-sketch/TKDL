/**
 * Autoscore lab: zoom (26 Dec 2026). A digital zoom on the camera's full-resolution picture: everything the lab
 * looks at — the board finder, the dart watcher, the trained models, the saved pictures — reads the same zoomed-in
 * part of the picture, and the on-screen video is shown zoomed the same way, so the lines and taps still match.
 * Zooming onto the board gives it far more pixels: thicker rings to find, bigger darts to spot.
 *
 * x, y: the top-left of the zoomed-in part, as a fraction of the full picture; z: how far in (1 = whole picture).
 */
export type Crop = { x: number; y: number; z: number };
export const NO_CROP: Crop = { x: 0, y: 0, z: 1 };
export const MAX_ZOOM = 4;

let current: Crop = NO_CROP;
export const getCrop = () => current;
export function setCrop(c: Crop) { current = clampCrop(c); return current; }

export function clampCrop(c: Crop): Crop {
  const z = Math.max(1, Math.min(MAX_ZOOM, c.z)), m = 1 - 1 / z;
  return { z, x: Math.max(0, Math.min(m, c.x)), y: Math.max(0, Math.min(m, c.y)) };
}

/** Draw the zoomed-in part of the video into a w x h canvas. */
export function drawCropped(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, w: number, h: number, c: Crop = current) {
  const vw = video.videoWidth, vh = video.videoHeight;
  ctx.drawImage(video, c.x * vw, c.y * vh, vw / c.z, vh / c.z, 0, 0, w, h);
}

/** CSS transform that shows the same zoomed-in part of the video filling its box. */
export const cropTransform = (c: Crop = current) => `scale(${c.z}) translate(${-c.x * 100}%, ${-c.y * 100}%)`;

/**
 * The zoom that fits a board: the box (in the lab's picture coordinates, `labW` wide and `labH` high, as seen
 * through `from`) with some room round it for the numbers and darts sticking out.
 */
export function fitBox(from: Crop, labW: number, labH: number, box: { x0: number; y0: number; x1: number; y1: number }, margin = 0.3): Crop {
  const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
  const bw = ((box.x1 - box.x0) * (1 + margin)) / labW, bh = ((box.y1 - box.y0) * (1 + margin)) / labH;   // fractions of the current view
  const zIn = 1 / Math.max(bw, bh), z = from.z * zIn;
  // Centre of the board as a fraction of the full picture.
  const fx = from.x + (cx / labW) / from.z, fy = from.y + (cy / labH) / from.z;
  return clampCrop({ z, x: fx - 0.5 / z, y: fy - 0.5 / z });
}
