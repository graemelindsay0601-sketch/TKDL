/**
 * Autoscore Lab, the display screen (24 Dec 2026): the tablet or TV by the oche. It shows the board picture from the
 * camera phone, each dart as it's scored, and the buttons to confirm or fix it, so nobody has to walk to the phone.
 * The phone does the detecting and saving; taps here are sent to it (features/autoscore/link.ts).
 */
import { useEffect, useRef, useState } from "react";
import { Share2, ArrowLeft } from "lucide-react";
import { LabLink, openRoom, keepAwake, dartBeep, type LinkState, type LinkDart } from "./link";
import "@/styles/online.css";

const NAMES: Record<string, string> = { "diff-pca": "Compare + long axis", "diff-shaft": "Compare + shaft line", "diff-pose": "Compare + camera angle",
  "diff-model": "Compare + trained model", "where+tip": "Two trained models" };
const COLOURS: Record<string, string> = { "diff-pca": "#ffd24a", "diff-shaft": "#5aa2ff", "diff-pose": "#3cc878", "diff-model": "#ff6ad5", "where+tip": "#ff8a3d" };
/** The guess to show big: the two-model detector when it's there (best on the test darts), else the first. */
const best = (d: LinkDart) => d.guesses.find(g => g.engine === "where+tip") ?? d.guesses.find(g => g.engine === "diff-model") ?? d.guesses[0];
const lab = (seg: number, m: 1 | 2 | 3) => seg === 0 ? "Miss" : seg === 25 ? (m === 2 ? "DB" : "25") : m === 1 ? String(seg) : `${m === 2 ? "D" : "T"}${seg}`;

export function DisplayScreen({ onBack }: { onBack: () => void }) {
  const [key, setKey] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [link, setLink] = useState<LabLink | null>(null);
  const [peers, setPeers] = useState(0);
  const [state, setState] = useState<LinkState | null>(null);
  const [video, setVideo] = useState<MediaStream | null>(null);
  const [pad, setPad] = useState<number | null>(null);
  const [mult, setMult] = useState<1 | 2 | 3>(1);
  const vRef = useRef<HTMLVideoElement>(null);

  // Beep and buzz when a new dart is read, so you know without looking.
  const seen = useRef(new Set<number>());
  useEffect(() => {
    let l: LabLink | null = null, gone = false, t = 0;
    const connect = (sameKey?: string) => void openRoom(sameKey).then(({ room, key }) => {
      if (gone) return;
      l?.close();
      l = new LabLink(room, false);
      l.onPeers = setPeers; l.onVideo = setVideo;
      l.onMsg = m => {
        if (m.t !== "state") return;
        for (const d of m.s.darts) if (d.status === "open" && d.guesses.length && !seen.current.has(d.id)) { seen.current.add(d.id); dartBeep(); }
        setState(m.s);
      };
      // The server restarted: ask for the same code back, so the camera phone finds this screen again.
      l.onLost = () => { setPeers(0); seen.current.clear(); t = window.setTimeout(() => connect(key), 3000); };
      setLink(l); setKey(key); setErr("");
    }).catch(e => { setErr((e as Error).message); t = window.setTimeout(() => connect(sameKey), 5000); });
    connect();
    const release = keepAwake();
    return () => { gone = true; window.clearTimeout(t); l?.close(); release(); };
  }, []);
  useEffect(() => { if (vRef.current) vRef.current.srcObject = video; }, [video]);

  const url = key ? `${location.origin}/autoscore-lab?pair=${key}` : "";
  const confirm = (id: number, segment: number, multiplier: 1 | 2 | 3, label: string) => { link?.send({ kind: "as", t: "confirm", id, confirmed: { segment, multiplier, label } }); setPad(null); };
  const open = (state?.darts ?? []).filter(d => d.status === "open");
  const visit = (state?.darts ?? []).slice(-3);

  return (
    <div className="asl-lab asl-disp">
      <div className="asl-row" style={{ marginTop: 0 }}><button onClick={onBack}><ArrowLeft size={16} /> Use this device as the camera instead</button></div>
      {err && <p className="asl-err">{err}</p>}
      {!peers && (
        <section className="asl-card">
          <h2>Show the scores on this screen</h2>
          <p className="asl-prompt">On the phone watching the board, open the Autoscore Lab and type this code under <b>Scores on another screen</b>, or send the phone the link.</p>
          <div className="ol-camkey" style={{ marginTop: 10 }}>
            <div className="l"><small>Screen code</small><em>{key ?? "······"}</em><p>Waiting for the camera phone…</p></div>
            <button type="button" disabled={!key} onClick={() => { if (navigator.share) void navigator.share({ title: "TKDL Autoscore Lab", url }).catch(() => {}); else void navigator.clipboard?.writeText(url); }}><Share2 size={16} />Share</button>
          </div>
        </section>
      )}
      {peers > 0 && (
        <>
          <div className="asl-disp-top">
            <div className="asl-view asl-disp-video">{video ? <video ref={vRef} autoPlay playsInline muted /> : <p className="asl-empty sm">The board picture appears here when the phone's camera is on.</p>}</div>
            <section className="asl-card asl-disp-visit">
              <small>{state?.stage === "play" ? "This visit" : state?.stage === "find" ? "Finding the board on the phone" : state?.stage === "calibrate" ? "Calibrating on the phone" : state?.stage === "check" ? "Checking the lines on the phone" : "Linked"}</small>
              <div className="ds">{[0, 1, 2].map(k => { const d = visit[k]; const g = d && best(d); return (
                <div key={k} className={d ? (d.status === "saved" ? "ok" : "on") : ""}><span>Dart {k + 1}</span><b>{d ? (d.confirmed ?? g?.label ?? "?") : "–"}</b></div>
              ); })}</div>
              <p className="asl-status"><span>{state?.status || "Throw when you're ready"}</span></p>
              {state?.advice && state.stage !== "play" && <p className="asl-note">{state.advice}</p>}
            </section>
          </div>
          {open.map(d => {
            const opts = [...new Set(d.guesses.map(g => g.label))];
            return (
              <section key={d.id} className="asl-card asl-dart">
                <div className="gs">{d.guesses.length ? d.guesses.map(g => <span key={g.engine} style={{ borderColor: COLOURS[g.engine] ?? "#888" }}>{g.label}<small>{NAMES[g.engine] ?? g.engine}</small></span>) : <em>Missed by the camera</em>}</div>
                <div className="q">What was it?</div>
                <div className="asl-row">
                  {opts.map(l => { const g = d.guesses.find(x => x.label === l)!; return <button key={l} className="asl-go sm" onClick={() => confirm(d.id, g.segment, g.multiplier as 1 | 2 | 3, l)}>{l}</button>; })}
                  <button onClick={() => { setPad(d.id); setMult(1); }}>Something else</button>
                  {d.guesses.length > 0 && <button onClick={() => link?.send({ kind: "as", t: "skip", id: d.id })}>Not a dart</button>}
                </div>
                {pad === d.id && (
                  <div className="asl-pad">
                    <div className="m">{([1, 2, 3] as const).map(m => <button key={m} className={mult === m ? "on" : ""} onClick={() => setMult(m)}>{m === 1 ? "Single" : m === 2 ? "Double" : "Treble"}</button>)}</div>
                    <div className="n">{Array.from({ length: 20 }, (_, k) => 20 - k).map(n => <button key={n} onClick={() => confirm(d.id, n, mult, lab(n, mult))}>{n}</button>)}</div>
                    <div className="b">
                      <button onClick={() => confirm(d.id, 25, 1, "25")}>25</button>
                      <button onClick={() => confirm(d.id, 25, 2, "DB")}>Bull</button>
                      <button onClick={() => confirm(d.id, 0, 1, "Miss")}>Miss</button>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
          {state?.stage === "play" && <div className="asl-row"><button onClick={() => link?.send({ kind: "as", t: "missed" })}>The camera missed a dart</button></div>}
          <p className="asl-note">Saved: {state?.saved ?? 0} test darts. The phone does the detecting and saving; pull your darts out to start the next visit.</p>
        </>
      )}
    </div>
  );
}
