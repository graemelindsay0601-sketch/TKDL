/**
 * Who threw what in a party or group game (Graeme, 30 Dec 2026: these saved the winner and nobody's darts).
 * Pure. One entry per dart a person threw: [seat, darts already thrown in that visit, number, ring].
 * A miss is [.., 0, 0]. Bots are never in it.
 */
export type Thrown = [seat: number, at: number, seg: number, mult: number];
/** What is saved with the session: every visit in order, [seat, [number, ring][]]. */
export type ThrownVisit = [seat: number, darts: [number, number][]];

export function addDart(log: Thrown[], seat: number, at: number, d: { segment: number; multiplier: number }): void {
  log.push([seat, at, d.segment, d.segment === 0 ? 0 : d.multiplier]);
}

/**
 * The scorer has just gone back to "seat has thrown `at` darts this visit". That is how things stood before
 * one of the saved darts, so that dart and anything after it is gone. No match means the dart taken back was
 * a bot's, which was never here.
 */
export function undoTo(log: Thrown[], seat: number, at: number): void {
  for (let i = log.length - 1; i >= 0; i--) if (log[i][0] === seat && log[i][1] === at) { log.length = i; return; }
}

/** Put into visits: a new one when somebody else throws, when the count starts again, or after three darts. */
export function packThrows(log: Thrown[], swapSeats = false): ThrownVisit[] {
  const out: ThrownVisit[] = [];
  let last = -1;
  for (const [seat, at, seg, mult] of log) {
    const s = swapSeats && seat < 2 ? 1 - seat : seat;
    const v = out[out.length - 1];
    if (!v || v[0] !== s || at <= last || v[1].length >= 3) out.push([s, [[seg, mult]]]); else v[1].push([seg, mult]);
    last = at;
  }
  return out;
}
