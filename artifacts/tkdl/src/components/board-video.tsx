import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/**
 * A board camera picture. Tap it to go full screen; full screen, pinch (or the + / – buttons) to zoom
 * in on a treble or double and drag to look around; double-tap to reset.
 */
export function BoardVideo({ stream, title, className, children }: { stream: MediaStream; title: string; className?: string; children?: ReactNode }) {
  const v = useRef<HTMLVideoElement>(null);
  const [full, setFull] = useState(false);
  useEffect(() => { if (v.current) v.current.srcObject = stream; }, [stream]);
  return (
    <>
      <div className={`bv ${className ?? ""}`} onClick={() => setFull(true)} role="button" aria-label={`${title}: tap for full screen`}>
        <video ref={v} autoPlay playsInline muted />
        {children}
      </div>
      {full && createPortal(<FullBoard stream={stream} title={title} onClose={() => setFull(false)} />, document.body)}
    </>
  );
}

function FullBoard({ stream, title, onClose }: { stream: MediaStream; title: string; onClose: () => void }) {
  const v = useRef<HTMLVideoElement>(null);
  const [t, setT] = useState({ z: 1, x: 0, y: 0 });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; z: number } | null>(null);
  const lastTap = useRef(0);
  useEffect(() => { if (v.current) v.current.srcObject = stream; }, [stream]);
  const clamp = (n: { z: number; x: number; y: number }) => {
    const z = Math.max(1, Math.min(5, n.z)), lim = (z - 1) * 50; // % of the box
    return { z, x: Math.max(-lim, Math.min(lim, n.x)), y: Math.max(-lim, Math.min(lim, n.y)) };
  };
  const down = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2) { const [a, b] = [...pts.current.values()]; pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z: t.z }; }
    if (pts.current.size === 1) { const now = Date.now(); if (now - lastTap.current < 300) setT({ z: 1, x: 0, y: 0 }); lastTap.current = now; }
  };
  const move = (e: React.PointerEvent) => {
    const prev = pts.current.get(e.pointerId); if (!prev) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (pts.current.size === 2 && pinch.current) { const [a, b] = [...pts.current.values()]; const z = pinch.current.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d); setT(o => clamp({ ...o, z })); }
    else if (pts.current.size === 1) setT(o => clamp({ ...o, x: o.x + ((e.clientX - prev.x) / box.width) * 100, y: o.y + ((e.clientY - prev.y) / box.height) * 100 }));
  };
  const up = (e: React.PointerEvent) => { pts.current.delete(e.pointerId); if (pts.current.size < 2) pinch.current = null; };
  return (
    <div className="bv-full" role="dialog" aria-label={title}>
      <div className="bv-full-top"><b>{title}</b><button type="button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
      <div className="bv-full-box" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <video ref={v} autoPlay playsInline muted style={{ transform: `translate(${t.x}%, ${t.y}%) scale(${t.z})` }} />
      </div>
      <div className="bv-full-bot">
        <button type="button" onClick={() => setT(o => clamp({ ...o, z: o.z - 0.5 }))} aria-label="Zoom out">–</button>
        <span>{t.z.toFixed(1)}×</span>
        <button type="button" onClick={() => setT(o => clamp({ ...o, z: o.z + 0.5 }))} aria-label="Zoom in">+</button>
        <em>Pinch to zoom · drag to move · double-tap to reset</em>
      </div>
    </div>
  );
}
