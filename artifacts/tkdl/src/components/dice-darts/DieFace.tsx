import { side, type Side } from "@/lib/dice-darts";

/** One side of a dice, drawn like the real thing: black, with the dice's colour round it. Its size comes from --f. */
export function DieFace({ k }: { k: Side }) {
  const s = side(k);
  return <span className={`dd-die ${s.die}`} aria-hidden="true"><i><b>{s.face[0]}</b>{s.face[1] && <b>{s.face[1]}</b>}</i></span>;
}
