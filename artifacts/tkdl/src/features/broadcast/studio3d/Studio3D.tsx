// TKDL LIVE 2.0 — the 3D studio behind every scene, plus a small "director" that picks the camera
// shot from what the show is doing. Scenes, graphics, captions and the ticker are untouched: they
// still render as HTML on top. If WebGL isn't available the old photographic studio is used.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { buildStudio, type Studio, type StudioLook, type StudioShot } from "./studio-scene";
import { talkingPose } from "./photo-hosts";
import { presenterPortraitSrc, type PresenterId, type PresenterState } from "../presenters/presenter-config";
import { LISTENING_STATE } from "../presenters/presenter-state";

export type Studio3DProps = {
  look: StudioLook;
  activeSpeaker: PresenterId | null;
  activeState: PresenterState;
  /** Changes every time a new line starts (segment id + turn number). */
  beat: string;
  turnIndex: number;
  /** The line being read and how long it's held: moves the speaker's lips. */
  line: { text: string; holdSeconds: number } | null;
  segmentId: string | null;
  takeover: boolean;
  /** A story card is up beside the hosts. */
  card: boolean;
  transition: boolean;
  /** The old 2D studio, shown if WebGL can't start. */
  fallback: ReactNode;
};

function webglOk() {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; }
}

/** Pure: which shot fits this moment of the show. */
export function directShot(p: { look: StudioLook; speaker: PresenterId | null; turnIndex: number; takeover: boolean; transition: boolean; card?: boolean; wideScreen?: boolean }): StudioShot {
  if (p.transition) return "wide";
  if (p.takeover) return "wall";
  if (p.look !== "main") return p.turnIndex % 2 === 0 ? "low" : "orbit";
  // Beside a story card there is room for one of them: whoever is talking.
  // (A phone has the card above them, so it stays on the pair, sat lower.)
  if (p.card) return !p.wideScreen ? "two" : p.speaker === "B" ? "right" : "left";
  if (!p.speaker || p.turnIndex === 0) return "two";
  // Alternate close-up and two-shot so the cut rhythm feels edited, not mechanical.
  if (p.turnIndex % 3 === 2) return "two";
  return p.speaker === "A" ? "left" : "right";
}

export function Studio3D(props: Studio3DProps) {
  const host = useRef<HTMLDivElement>(null);
  const studio = useRef<Studio | null>(null);
  const [failed, setFailed] = useState(() => typeof window === "undefined" || !webglOk());

  useEffect(() => {
    if (failed || !host.current) return;
    try {
      studio.current = buildStudio(host.current, {
        look: props.look,
        presenters: { left: presenterPortraitSrc("A", LISTENING_STATE), right: presenterPortraitSrc("B", LISTENING_STATE) },
      });
    } catch { setFailed(true); }
    return () => { studio.current?.dispose(); studio.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed]);

  useEffect(() => { studio.current?.setLook(props.look); }, [props.look]);

  const prev = useRef<{ speaker: PresenterId | null; shot: StudioShot | null }>({ speaker: null, shot: null });
  useEffect(() => {
    const s = studio.current; if (!s) return;
    const sp = props.activeSpeaker;
    const shot = directShot({ look: props.look, speaker: sp, turnIndex: props.turnIndex, takeover: props.takeover, transition: props.transition, card: props.card, wideScreen: (host.current?.clientWidth ?? 0) > (host.current?.clientHeight ?? 1) });
    s.setCard(props.card && !props.takeover && props.look === "main");
    // A new speaker is a CUT, as a real gallery would do it; the cut also hides the change of pose.
    // Wide shots, the wall and segment changes still glide.
    const glide = props.transition || shot === "wall" || shot === "wide" || prev.current.shot === "wall" || prev.current.shot === "wide" || prev.current.shot === null;
    const cut = !glide && (sp !== prev.current.speaker || shot !== prev.current.shot);
    s.setSpeaker(sp === "A" ? "left" : sp === "B" ? "right" : null);
    s.setPresenter("left", presenterPortraitSrc("A", sp === "A" ? talkingPose("A", props.activeState) : LISTENING_STATE), { instant: cut });
    s.setPresenter("right", presenterPortraitSrc("B", sp === "B" ? talkingPose("B", props.activeState) : LISTENING_STATE), { instant: cut });
    if (shot !== prev.current.shot || cut) s.setShot(shot, cut ? { cut: true } : { duration: props.transition ? 1300 : shot === "wall" ? 1800 : 1500 });
    prev.current = { speaker: sp, shot };
  }, [props.beat, props.activeSpeaker, props.activeState, props.takeover, props.card, props.transition, props.look, props.turnIndex]);

  const said = useRef("");
  useEffect(() => {
    if (props.transition || !props.line || !props.activeSpeaker || said.current === props.beat) return;
    said.current = props.beat;
    studio.current?.say(props.activeSpeaker === "A" ? "left" : "right", props.line.text, props.line.holdSeconds * 1000);
  }, [props.beat, props.activeSpeaker, props.line, props.transition]);

  if (failed) return <>{props.fallback}</>;
  return <div ref={host} aria-hidden="true" style={{ position: "absolute", inset: 0, zIndex: 0, overflow: "hidden" }} />;
}
