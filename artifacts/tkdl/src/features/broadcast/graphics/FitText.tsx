// TKDL LIVE — names that always fit, and never break mid-word ("CHECKO UT CREW" was the old failure).
//  - Fits on one line at full size: shown as is.
//  - Several words that don't fit: wrap between words at full size, shrinking only if the longest
//    single word is wider than the box.
//  - One long word: scaled down to fit (no lower than minScale).
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

let measureCtx: CanvasRenderingContext2D | null = null;
function wordWidth(el: HTMLElement, word: string): number {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return 0;
  const cs = getComputedStyle(el);
  measureCtx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const text = cs.textTransform === "uppercase" ? word.toUpperCase() : word;
  const ls = parseFloat(cs.letterSpacing) || 0;
  return measureCtx.measureText(text).width + ls * text.length;
}

export function FitText({ children, minScale = 0.6, className, style }: { children: ReactNode; minScale?: number; className?: string; style?: CSSProperties }) {
  const box = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState(1);
  const [wrap, setWrap] = useState(false);

  useLayoutEffect(() => {
    const fit = () => {
      const b = box.current, t = text.current; if (!b || !t) return;
      const fs = t.style.fontSize, ws = t.style.whiteSpace;
      t.style.fontSize = "1em"; t.style.whiteSpace = "nowrap";
      const need = t.scrollWidth;
      const words = (t.textContent ?? "").trim().split(/\s+/).filter(Boolean);
      const longest = words.length > 1 ? Math.max(...words.map(w => wordWidth(t, w))) : need;
      t.style.fontSize = fs; t.style.whiteSpace = ws;
      const avail = b.clientWidth;
      if (!avail || need <= avail + 0.5) { setScale(1); setWrap(false); return; }
      if (words.length > 1) { setWrap(true); setScale(Math.max(minScale, Math.min(1, avail / longest))); return; }
      setWrap(false); setScale(Math.max(minScale, avail / need));
    };
    fit();
    const ro = new ResizeObserver(fit); if (box.current) ro.observe(box.current);
    document.fonts?.ready.then(fit).catch(() => {});
    return () => ro.disconnect();
  }, [children, minScale]);

  return (
    <div ref={box} className={className} style={{ ...style, minWidth: 0, maxWidth: "100%" }}>
      <span
        ref={text}
        style={{
          display: "inline-block", maxWidth: "100%",
          fontSize: scale < 1 ? `${scale}em` : undefined,
          whiteSpace: wrap ? "normal" : "nowrap",
          wordBreak: "keep-all", overflowWrap: "normal", hyphens: "none",
        }}
      >{children}</span>
    </div>
  );
}
