/**
 * The game picker (Graeme, 20 Dec 2026): one glowing tile per game family in tabs (Match, Practice,
 * Party, Mini), search, favourites, the usual game first, and an options sheet for families with more
 * than one way to play. X01 gets the full sheet: a starting score from 101 to 2001 (slider, quick picks
 * or typed), in and out rules, and a handicap so each player starts on their own score.
 * Used by the Match Scorer (pink) and Practice (green). Families: lib/game-families.ts.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Info, Search, Sparkles, Star, X } from "lucide-react";
import type { GameTypeOption } from "@/components/game-scorer";
import { rulesFor } from "@/components/rules-modal";
import {
  TABS, buildFamilies, clampStart, familyOfKey, outName, resolveX01, x01ChoiceOf, x01Name,
  X01_MAX, X01_QUICK, type Family, type Out, type Tab, type X01Choice,
} from "@/lib/game-families";
import "@/styles/game-picker.css";

export type H2H = Record<string, { w: number; l: number }>;

type Props = {
  games: GameTypeOption[];
  selected: GameTypeOption | null;
  onPick: (g: GameTypeOption) => void;
  /** Pick and move straight on (the sheet's Next button). */
  onNext?: (g: GameTypeOption) => void;
  accent?: "pink" | "green";
  defaultTab?: Tab;
  /** Times each game key has been played, for "Played 3 times" and the usual game. */
  played?: Record<string, number>;
  usualKey?: string | null;
  /** This pairing's record per family ("You lead 5–3"), from the player's side. */
  h2h?: H2H;
  /** The two players' first names, for the handicap. null = one player, no handicap. */
  names?: [string, string] | null;
  /** Where favourites are kept on this device. */
  favStore: string;
  /** Text for the sheet's Next button prefix. */
  nextLabel?: string;
  /** Show a Surprise button that picks a random game from the open tab. */
  surprise?: boolean;
  /** Personal best per game key, as text ("34 darts"), for solo Practice. */
  pbs?: Record<string, string>;
};

const LAST_X01 = "tkdl_x01_last";
const readJSON = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : d; } catch { return d; } };

export function GamePicker({ games, selected, onPick, onNext, accent = "pink", defaultTab, played = {}, usualKey, h2h, names, favStore, nextLabel = "Next", surprise, pbs }: Props) {
  const families = useMemo(() => buildFamilies(games), [games]);
  const selFam = familyOfKey(families, selected?.key);
  const usualFam = familyOfKey(families, usualKey);
  const [tab, setTab] = useState<Tab>(selFam?.tab ?? usualFam?.tab ?? defaultTab ?? "match");
  const [q, setQ] = useState("");
  const [sheet, setSheet] = useState<Family | null>(null);
  const [rules, setRules] = useState<Family | null>(null);
  // Favourites: family ids; older Practice favourites were game keys, so those still count.
  const [favs, setFavs] = useState<Set<string>>(() => new Set(readJSON<string[]>(favStore, [])));
  const isFav = (f: Family) => favs.has(f.id) || f.members.some(m => favs.has(m.key));
  const toggleFav = (f: Family) => setFavs(prev => {
    const next = new Set(prev);
    if (isFav(f)) { next.delete(f.id); f.members.forEach(m => next.delete(m.key)); } else next.add(f.id);
    try { localStorage.setItem(favStore, JSON.stringify([...next])); } catch { /* private mode */ }
    return next;
  });

  const playedFam = (f: Family) => f.members.reduce((t, m) => t + (played[m.key] ?? 0), 0) + (f.id === "x01" ? played.x01_handicap ?? 0 : 0);
  const query = q.trim().toLowerCase();
  const shown = families
    .filter(f => query ? (f.name + " " + f.blurb + " " + f.members.map(m => m.name).join(" ")).toLowerCase().includes(query) : f.tab === tab)
    .sort((a, b) => (Number(isFav(b)) - Number(isFav(a))) || (Number(b.id === usualFam?.id) - Number(a.id === usualFam?.id)) || (playedFam(b) - playedFam(a)));
  const tabHas = (t: Tab) => families.some(f => f.tab === t);

  const choose = (f: Family) => {
    if (f.kind === "single") { onPick(f.members[0]); return; }
    setSheet(f);
  };
  /** The PB to show on a tile: the picked version's, else the most-played version that has one. */
  const pbLine = (f: Family) => {
    if (!pbs) return null;
    const m = [...f.members].sort((a, b) => Number(b.key === selected?.key) - Number(a.key === selected?.key) || (played[b.key] ?? 0) - (played[a.key] ?? 0)).find(x => pbs[x.key]);
    return m ? `PB ${pbs[m.key]}` : null;
  };
  const h2hLine = (f: Family) => {
    const r = h2h?.[f.id];
    if (!r || r.w + r.l === 0) return null;
    return r.w > r.l ? `You lead ${r.w}–${r.l}` : r.w < r.l ? `You trail ${r.w}–${r.l}` : `Level ${r.w}–${r.l}`;
  };

  return (
    <div className={`gp gp-${accent}`}>
      <div className="gp-tabs">
        {TABS.filter(t => tabHas(t.key)).map(t => (
          <button type="button" key={t.key} className={!query && tab === t.key ? "on" : ""} onClick={() => { setTab(t.key); setQ(""); }}>{t.label}</button>
        ))}
      </div>
      <label className="gp-search">
        <Search className="w-4 h-4" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search games" />
        {q && <button type="button" aria-label="Clear" onClick={() => setQ("")}><X className="w-4 h-4" /></button>}
        {surprise && (
          <button type="button" className="gp-sur" onClick={e => {
            e.preventDefault();
            const pool = shown.length ? shown : families;
            const f = pool[Math.floor(Math.random() * pool.length)];
            if (!f) return;
            const start = [301, 501, 701][Math.floor(Math.random() * 3)];
            onPick(f.kind === "x01" ? resolveX01({ p1: start, p2: start, doubleIn: false, out: "double" }, f.members) : f.members[Math.floor(Math.random() * f.members.length)]);
            setTab(f.tab); setQ("");
          }}><Sparkles className="w-3.5 h-3.5" />Surprise</button>
        )}
      </label>

      <div className="gp-grid">
        {shown.map(f => {
          const on = selFam?.id === f.id;
          const n = playedFam(f);
          const h = h2hLine(f) ?? pbLine(f);
          const pickedHere = on && selected ? (f.kind === "x01" ? x01Name(x01ChoiceOf(selected)) : f.kind === "versions" ? f.label(selected) : null) : null;
          return (
            <div key={f.id} role="button" tabIndex={0} className={`gp-t ${f.kind === "x01" ? "wide" : ""} ${on ? "on" : ""}`} style={{ ["--c" as string]: f.color }}
              onClick={() => choose(f)} onKeyDown={e => { if (e.key === "Enter") choose(f); }}>
              <div className="gp-icons">
                <button type="button" aria-label={isFav(f) ? "Unstar" : "Star"} className={isFav(f) ? "fav" : ""} onClick={e => { e.stopPropagation(); toggleFav(f); }}><Star className="w-4 h-4" fill={isFav(f) ? "currentColor" : "none"} /></button>
                <button type="button" aria-label="Rules" onClick={e => { e.stopPropagation(); setRules(f); }}><Info className="w-4 h-4" /></button>
              </div>
              <div className={`ti ${f.name.length > 8 ? "s" : ""} ${f.name.length > 14 || (f.name.length > 10 && !f.name.includes(" ")) ? "xs" : ""}`}>{f.name}</div>
              {f.kind === "x01" && (
                <div className="gp-chips" onClick={e => e.stopPropagation()}>
                  {[501, 301, 701, 1001].map(s => {
                    const g = resolveX01({ p1: s, p2: s, doubleIn: false, out: "double" }, f.members);
                    return <button type="button" key={s} className={selected?.key === g.key ? "on" : ""} onClick={() => onPick(g)}>{s}</button>;
                  })}
                  <button type="button" onClick={() => setSheet(f)}>Custom</button>
                </div>
              )}
              {f.kind === "versions" && <span className="ways">{f.members.length} ways</span>}
              <div className="su">{pickedHere ?? f.blurb}</div>
              <div className="mt">
                {f.id === usualFam?.id && <span className="usual">YOUR USUAL</span>}
                <span className="tx">{h ?? (n ? `Played ${n} time${n === 1 ? "" : "s"}` : "Not played yet")}</span>
              </div>
            </div>
          );
        })}
        {!shown.length && <p className="gp-none">No games match “{q}”.</p>}
      </div>

      <Portal className={`gp gp-${accent}`}>
      {sheet && sheet.kind === "x01" && (
        <X01Sheet family={sheet} selected={selected} names={names} nextLabel={nextLabel}
          onClose={() => setSheet(null)}
          onDone={(g, next) => { onPick(g); setSheet(null); if (next) onNext?.(g); }} canNext={!!onNext} />
      )}
      {sheet && sheet.kind === "versions" && (
        <VersionSheet family={sheet} selected={selected} played={played} nextLabel={nextLabel} canNext={!!onNext} pbs={pbs} names={names}
          onClose={() => setSheet(null)}
          onDone={(g, next) => { onPick(g); setSheet(null); if (next) onNext?.(g); }} />
      )}
      {rules && <RulesSheet family={rules} selected={selected} onClose={() => setRules(null)} />}
      </Portal>
    </div>
  );
}

/** Sheets render on the page itself, above the bottom menu (a parent with a transform would trap them otherwise). */
function Portal({ children, className }: { children: ReactNode; className: string }) {
  return typeof document === "undefined" ? <>{children}</> : createPortal(<div className={className}>{children}</div>, document.body);
}

function RulesSheet({ family, selected, onClose }: { family: Family; selected: GameTypeOption | null; onClose: () => void }) {
  const list = family.kind === "x01" ? [] : family.members;
  const [cur, setCur] = useState(list.find(m => m.key === selected?.key) ?? list[0]);
  const text = family.kind === "x01" ? X01_RULES : rulesFor(cur);
  return (
    <div className="gp-sheet-wrap" onClick={onClose}>
      <div className="gp-sheet" style={{ ["--c" as string]: family.color }} onClick={e => e.stopPropagation()}>
        <div className="gp-grab" />
        <div className="gp-sh"><b>{family.name}</b><button type="button" aria-label="Close" onClick={onClose}><X className="w-5 h-5" /></button></div>
        {list.length > 1 && (
          <div className="gp-seg" style={{ marginTop: 12, gridTemplateColumns: `repeat(${list.length <= 2 ? 2 : list.length === 4 ? 2 : 3}, 1fr)` }}>
            {list.map(m => <button type="button" key={m.key} className={cur.key === m.key ? "on" : ""} onClick={() => setCur(m)}>{family.label(m)}</button>)}
          </div>
        )}
        <div className="gp-rules"><p>{text}</p></div>
      </div>
    </div>
  );
}

const X01_RULES = "Both players start on the same score (301, 501 and so on) and count down. A visit is three darts. Hit exactly zero to win the leg. Go below zero, or leave 1 when you need a double, and it's a bust: the visit doesn't count. Double Out means the last dart must be a double or the bull; Straight Out finishes on anything; Treble Out on a treble; Master Out on a double, treble or bull. Double In means your score only starts counting once you hit a double. With a handicap each player starts on their own score.";

/**
 * Handicaps beyond X01 (Graeme, 20 Dec 2026): Cricket head start (numbers already closed), Killer lives,
 * High Score head-start points. The game keeps its own key; the handicap rides in its config.
 */
const HANDICAP: Record<string, { label: string; unit: string; min: number; max: number; step: number; base: (g: GameTypeOption) => number; keys: [string, string] }> = {
  cricket: { label: "Numbers closed at the start", unit: "closed", min: 0, max: 4, step: 1, base: () => 0, keys: ["p1HeadStart", "p2HeadStart"] },
  killer: { label: "Lives", unit: "lives", min: 1, max: 6, step: 1, base: g => Number(cfgOf(g).lives ?? 3), keys: ["p1Lives", "p2Lives"] },
  high_score: { label: "Head start", unit: "pts", min: 0, max: 300, step: 20, base: () => 0, keys: ["p1Start", "p2Start"] },
};
const cfgOf = (g: GameTypeOption): Record<string, unknown> => { try { return g.config ? JSON.parse(g.config) : {}; } catch { return {}; } };

function VersionSheet({ family, selected, played, onClose, onDone, canNext, nextLabel, pbs, names }: {
  family: Family; selected: GameTypeOption | null; played: Record<string, number>; onClose: () => void; pbs?: Record<string, string>; names?: [string, string] | null;
  onDone: (g: GameTypeOption, next: boolean) => void; canNext: boolean; nextLabel: string;
}) {
  const start = family.members.find(m => m.key === selected?.key) ?? [...family.members].sort((a, b) => (played[b.key] ?? 0) - (played[a.key] ?? 0))[0];
  const [pick, setPick] = useState(family.members.find(m => m.key === start.key) ?? start);
  const hc = names ? HANDICAP[family.id] : undefined;
  const selCfg = selected && family.members.some(m => m.key === selected.key) ? cfgOf(selected) : {};
  const [hcOn, setHcOn] = useState(!!hc && (selCfg[hc.keys[0]] !== undefined || selCfg[hc.keys[1]] !== undefined));
  const [hv, setHv] = useState<[number, number]>(() => hc ? [Number(selCfg[hc.keys[0]] ?? hc.base(pick)), Number(selCfg[hc.keys[1]] ?? hc.base(pick))] : [0, 0]);
  const build = (): GameTypeOption => {
    const real = family.members.find(m => m.key === pick.key) ?? pick;
    if (!hc || !hcOn || (hv[0] === hv[1] && hv[0] === hc.base(real))) return real;
    return { ...real, name: `${real.name} (handicap ${hv[0]} v ${hv[1]})`, config: JSON.stringify({ ...cfgOf(real), [hc.keys[0]]: hv[0], [hc.keys[1]]: hv[1] }) };
  };
  const cols = family.members.length <= 2 ? 2 : family.members.length === 3 || family.members.length > 4 ? 3 : 2;
  return (
    <div className="gp-sheet-wrap" onClick={onClose}>
      <div className="gp-sheet" style={{ ["--c" as string]: family.color }} onClick={e => e.stopPropagation()}>
        <div className="gp-grab" />
        <div className="gp-sh"><b>{family.name}</b><span>{family.members.length} WAYS TO PLAY</span></div>
        <div className="gp-lab"><span>Version</span></div>
        <div className="gp-seg" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
          {family.members.map(m => <button type="button" key={m.key} className={pick.key === m.key ? "on" : ""} onClick={() => setPick(m)}>{family.label(m)}</button>)}
        </div>
        <p className="gp-desc">{pick.description}{pbs?.[pick.key] && <span className="gp-pb">Your best: {pbs[pick.key]}</span>}</p>
        {hc && names && (<>
          <button type="button" className={`gp-hc ${hcOn ? "on" : ""}`} onClick={() => setHcOn(v => !v)}>
            <span><b>Handicap</b><small>{family.id === "cricket" ? "Give a player some numbers already closed" : family.id === "killer" ? "Give each player their own lives" : "Give a player a head start"}</small></span><i className="gp-tg" />
          </button>
          {hcOn && (
            <div className="gp-hcrow">
              <div className="gp-lab" style={{ gridColumn: "1 / -1", margin: "12px 0 2px" }}><span>{hc.label}</span></div>
              {([0, 1] as const).map(i => (
                <div key={i} className={`gp-step ${i === 0 ? "a" : "b"}`}>
                  <span className="n">{names[i]}</span>
                  <div>
                    <button type="button" aria-label="Less" onClick={() => setHv(v => { const n = [...v] as [number, number]; n[i] = Math.max(hc.min, n[i] - hc.step); return n; })}>−</button>
                    <b>{hv[i]}</b>
                    <button type="button" aria-label="More" onClick={() => setHv(v => { const n = [...v] as [number, number]; n[i] = Math.min(hc.max, n[i] + hc.step); return n; })}>+</button>
                  </div>
                  <small>{hc.unit}</small>
                </div>
              ))}
            </div>
          )}
        </>)}
        <button type="button" className="gp-cta" onClick={() => onDone(build(), canNext)}>{canNext ? `${nextLabel}: ` : "Choose "}{build().name.replace(/ \(handicap .*\)$/, hc && hcOn ? " · handicap" : "")} <ChevronRight className="w-5 h-5" /></button>
      </div>
    </div>
  );
}

function X01Sheet({ family, selected, names, onClose, onDone, canNext, nextLabel }: {
  family: Family; selected: GameTypeOption | null; names?: [string, string] | null; onClose: () => void;
  onDone: (g: GameTypeOption, next: boolean) => void; canNext: boolean; nextLabel: string;
}) {
  const isX01 = familyOfKey([family], selected?.key)?.id === "x01";
  const [c, setC] = useState<X01Choice>(() => isX01 ? x01ChoiceOf(selected) : readJSON<X01Choice>(LAST_X01, x01ChoiceOf(null)));
  const [handicap, setHandicap] = useState(c.p1 !== c.p2 && !!names);
  const [who, setWho] = useState<0 | 1>(0);
  const [typed, setTyped] = useState("");
  const cur = who === 0 ? c.p1 : c.p2;
  const setStart = (n: number) => {
    const v = clampStart(n);
    setC(x => handicap ? (who === 0 ? { ...x, p1: v } : { ...x, p2: v }) : { ...x, p1: v, p2: v });
  };
  useEffect(() => { if (!handicap) setC(x => ({ ...x, p2: x.p1 })); }, [handicap]);
  const pct = ((cur - 101) / (X01_MAX - 101)) * 100;
  const done = (next: boolean) => {
    const choice = handicap ? c : { ...c, p2: c.p1 };
    try { localStorage.setItem(LAST_X01, JSON.stringify(choice)); } catch { /* private mode */ }
    onDone(resolveX01(choice, family.members), next);
  };
  const typedOk = /^\d{1,4}$/.test(typed) && Number(typed) >= 2 && Number(typed) <= X01_MAX;
  const name = x01Name(handicap ? c : { ...c, p2: c.p1 });
  return (
    <div className="gp-sheet-wrap" onClick={onClose}>
      <div className="gp-sheet gp-x01" style={{ ["--c" as string]: "var(--gp-a)" }} onClick={e => e.stopPropagation()}>
        <div className="gp-grab" />
        <div className="gp-sh"><b>X01</b><span>{handicap ? "HANDICAP" : names ? `${names[0]} v ${names[1]}`.toUpperCase() : ""}</span></div>

        {names && (
          <button type="button" className={`gp-hc ${handicap ? "on" : ""}`} onClick={() => setHandicap(h => !h)}>
            <span><b>Handicap</b><small>Give each player their own start</small></span><i className="gp-tg" />
          </button>
        )}

        {handicap && names ? (
          <div className="gp-vs">
            {([0, 1] as const).map(i => (
              <button type="button" key={i} className={`gp-pl ${who === i ? "ed" : ""} ${i === 0 ? "a" : "b"}`} onClick={() => setWho(i)}>
                <span className="av">{names[i].slice(0, 1).toUpperCase()}</span>
                <span className="n">{names[i]}</span>
                <span className="sc">{i === 0 ? c.p1 : c.p2}</span>
                <span className="ed">{who === i ? "EDITING" : "TAP TO EDIT"}</span>
              </button>
            ))}
            <span className="gp-dia"><span>VS</span></span>
          </div>
        ) : (
          <>
            <div className="gp-lab"><span>Starting score</span></div>
            <div className="gp-big">
              <button type="button" className="pm" aria-label="Less" onClick={() => setStart(cur <= 101 ? cur - 1 : cur - 100)}>−</button>
              <div className="v">{cur}</div>
              <button type="button" className="pm" aria-label="More" onClick={() => setStart(cur < 101 ? 101 : cur + 100)}>+</button>
            </div>
          </>
        )}

        {handicap && names && <div className="gp-lab"><span>{names[who]} starts on</span></div>}
        <input className="gp-range" type="range" min={101} max={X01_MAX} step={100} value={Math.min(X01_MAX, Math.max(101, cur))}
          style={{ ["--p" as string]: `${Math.max(0, Math.min(100, pct))}%` }} onChange={e => setStart(Number(e.target.value))} aria-label="Starting score" />
        <div className="gp-tk"><span>101</span><span>501</span><span>1001</span><span>1501</span><span>2001</span></div>
        <div className="gp-qp">{X01_QUICK.map(s => <button type="button" key={s} className={cur === s ? "on" : ""} onClick={() => setStart(s)}>{s}</button>)}</div>
        <div className="gp-type">
          <input inputMode="numeric" value={typed} onChange={e => setTyped(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="Or type a score, e.g. 451" />
          <button type="button" disabled={!typedOk} onClick={() => { setStart(Number(typed)); setTyped(""); }}>Set</button>
        </div>

        <div className="gp-lab"><span>Start</span></div>
        <div className="gp-seg" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <button type="button" className={!c.doubleIn ? "on" : ""} onClick={() => setC(x => ({ ...x, doubleIn: false }))}>Straight in</button>
          <button type="button" className={c.doubleIn ? "on" : ""} onClick={() => setC(x => ({ ...x, doubleIn: true }))}>Double in</button>
        </div>
        <div className="gp-lab"><span>Finish</span></div>
        <div className="gp-seg" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
          {(["straight", "double", "treble", "master"] as Out[]).map(o => (
            <button type="button" key={o} className={c.out === o ? "on" : ""} onClick={() => setC(x => ({ ...x, out: o }))}>{outName(o).replace(" Out", "")}</button>
          ))}
        </div>
        <button type="button" className="gp-cta" onClick={() => done(canNext)}>{canNext ? `${nextLabel}: ` : "Choose "}{name} <ChevronRight className="w-5 h-5" /></button>
      </div>
    </div>
  );
}
