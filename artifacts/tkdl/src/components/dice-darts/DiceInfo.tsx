/** The little "i" beside a choice, and the sheet of rules it opens (Graeme, 30 Dec 2026). */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { colourName, sidesOf, type Colour } from "@/lib/dice-darts";
import { DieFace } from "./DieFace";

export type Info = { title: string; points: string[]; die?: Colour };
export const DIE_INFO = (c: Colour): Info => c === "normal"
  ? { title: "Normal leg", die: c, points: ["No dice at all: three darts each visit, finish on a double.", "It's normal for everyone until the leg is won."] }
  : { title: `${colourName(c)} dice`, die: c, points: ["Roll it before you throw, then do what it lands on. These are its six sides:"] };

function Sheet({ info, onClose }: { info: Info; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), close = () => box.current?.close();
  useEffect(() => { box.current?.showModal(); }, []);
  return (
    <dialog ref={box} className={`dd-sheet ${info.die ?? ""}`} aria-label={info.title} onClose={onClose} onClick={e => { if (e.target === box.current) close(); }}>
      <div>
        <header><h2>{info.title}</h2><button type="button" aria-label="Close" onClick={close}><X size={22} /></button></header>
        {info.points.length > 1 ? <ol>{info.points.map(p => <li key={p}>{p}</li>)}</ol> : <p>{info.points[0]}</p>}
        {info.die && info.die !== "normal" && <ul>{sidesOf(info.die).map(s => <li key={s.key}><DieFace k={s.key} /><span><b>{s.name}</b><small>{s.rule}</small></span></li>)}</ul>}
        <button type="button" className="dd-go" onClick={close}>Got it</button>
      </div>
    </dialog>
  );
}

export function InfoButton({ info }: { info: Info }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="dd-i" aria-label={`Rules: ${info.title}`} onClick={() => setOpen(true)}><span aria-hidden="true">i</span></button>
    {open && createPortal(<Sheet info={info} onClose={() => setOpen(false)} />, document.body)}
  </>;
}
