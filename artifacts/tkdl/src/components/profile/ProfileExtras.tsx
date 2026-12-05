// Profile 2.0 part 2: Last Night, Showcase, Personal Bests and Signature Finish.
// Data comes from GET /players/:id/profile-extras (one call for the whole Overview).
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "wouter";
import { ArrowDown, ArrowUp, ChevronRight, Crosshair, Crown, Pencil, Pin, Sparkles, Target, Trophy, X } from "lucide-react";
import { CARD_GAME_NAME, type CardGame } from "@/lib/darts-rules";
import "./profile-extras.css";

export type PB = { key: string; label: string; value: number; display: string; at: string | null; opponent: string | null; matchId: number | null; source: "league" | "practice" | "career"; leagueRecord?: boolean };
type Latest = { matchId: number; at: string | null; won: boolean; opponent: string; opponentId: number; gameType: string; elo: number; points: number;
  posNow: number | null; posBefore: number | null; card: { game: CardGame; now: number; before: number | null } | null; darts: number | null; t180: number; upset: boolean };
type Signature = { finishes: number; favouriteDouble: { label: string; count: number; share: number } | null; otherDoubles: { label: string; count: number }[];
  commonCheckout: { value: number; count: number } | null; bestCheckout: number | null; moneyTreble: { seg: number; count: number } | null };
type ShowItem =
  | { kind: "card"; game: CardGame; overall: number; band: { id: string; name: string } }
  | { kind: "pb"; key: string; pb: PB }
  | { kind: "unlock"; id: string; name: string; category: string; rarity: string; color: string | null; gradient: string | null };
export type ProfileExtrasData = { bests: PB[]; signature: Signature; latest: Latest | null; showcase: ShowItem[] };

export function useProfileExtras(playerId: number) {
  const [d, setD] = useState<ProfileExtrasData | null>(null);
  const [v, setV] = useState(0);
  useEffect(() => {
    setD(null);
    fetch(`/api/players/${playerId}/profile-extras`).then(r => r.ok ? r.json() : null).then(setD).catch(() => setD(null));
  }, [playerId, v]);
  return { data: d, reload: () => setV(x => x + 1) };
}

const BAND = { bronze: "#d08a4a", silver: "#cfd8e6", gold: "#ffd24a", elite: "#b388ff" } as Record<string, string>;
const ordinal = (n: number) => `${n}${["th", "st", "nd", "rd"][n % 10 > 3 || [11, 12, 13].includes(n % 100) ? 0 : n % 10]}`;
const shortDate = (iso: string | null) => iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "";
const gameName = (g: string) => {
  const t = g.replace(/^team_/, "team ").replace(/_/g, " ").replace(/\bdouble out\b/i, "").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function whenLabel(iso: string | null): string {
  if (!iso) return "Latest result";
  const d = new Date(iso), now = new Date();
  const days = Math.round((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return d.getHours() >= 17 ? "Last night" : "Yesterday";
  if (days < 7) return d.toLocaleDateString("en-GB", { weekday: "long" });
  return `Latest result · ${shortDate(iso)}`;
}

/** The most recent league match and what it changed. */
export function LastNight({ latest }: { latest: Latest | null }) {
  if (!latest) return null;
  const l = latest;
  const posMoved = l.posNow != null && l.posBefore != null && l.posNow !== l.posBefore && !/^team_|doubles|shift/i.test(l.gameType);
  const cardMoved = l.card && l.card.before != null && l.card.now !== l.card.before;
  return (
    <Link href={`/match-centre/league-${l.matchId}`} className={`px-last ${l.won ? "won" : "lost"}`}>
      <div className="px-last-badge">{l.won ? "W" : "L"}</div>
      <div className="px-last-body">
        <small>{whenLabel(l.at)}</small>
        <strong>{l.won ? "Beat" : "Lost to"} {l.opponent}</strong>
        <em>{gameName(l.gameType)}{l.darts ? ` · ${l.darts} darts` : ""}{l.t180 ? ` · ${l.t180} × 180` : ""}{l.upset ? " · upset" : ""}</em>
        <div className="px-last-chips">
          <span className={l.elo >= 0 ? "up" : "down"}>{l.elo >= 0 ? "+" : ""}{l.elo} ELO</span>
          {l.points !== 0 && <span className={l.points > 0 ? "up" : "down"}>{l.points > 0 ? "+" : ""}{l.points} pts</span>}
          {posMoved && <span className={l.posNow! < l.posBefore! ? "up" : "down"}>{l.posNow! < l.posBefore! ? <ArrowUp size={11} /> : <ArrowDown size={11} />}{ordinal(l.posNow!)} in the table</span>}
          {cardMoved && <span className={l.card!.now > l.card!.before! ? "up" : "down"}>{CARD_GAME_NAME[l.card!.game]} card {l.card!.before} → {l.card!.now}</span>}
        </div>
      </div>
      <ChevronRight className="px-last-go" size={18} />
    </Link>
  );
}

function ShowTile({ item }: { item: ShowItem }) {
  if (item.kind === "card") {
    const c = BAND[item.band.id] ?? "#ffd24a";
    return (
      <div className="px-show-tile card" style={{ ["--c" as string]: c }}>
        <small>{CARD_GAME_NAME[item.game]} card</small>
        <b>{item.overall}</b>
        <em>{item.band.name}</em>
      </div>
    );
  }
  if (item.kind === "pb") {
    return (
      <div className="px-show-tile pb">
        <small>{item.pb.label}</small>
        <b>{item.pb.display}</b>
        <em>{item.pb.opponent ? `vs ${item.pb.opponent}` : item.pb.source === "career" ? "Career" : ""}{item.pb.at ? ` · ${shortDate(item.pb.at)}` : ""}</em>
      </div>
    );
  }
  return (
    <div className="px-show-tile unlock" style={{ ["--c" as string]: item.color ?? "#b388ff", ...(item.gradient ? { ["--g" as string]: item.gradient } : {}) }}>
      <small>{item.category.replace(/_/g, " ").toLowerCase()}</small>
      <b className="name">{item.name}</b>
      <em>{item.rarity.toLowerCase()} · exclusive</em>
    </div>
  );
}

type Options = { pbs: PB[]; unlocks: { id: string; name: string; category: string; rarity: string }[] };
type Pick = { kind: "card"; game: CardGame } | { kind: "pb"; key: string } | { kind: "unlock"; id: string };
const same = (a: Pick, b: Pick) => a.kind === b.kind && (a.kind === "card" ? a.game === (b as any).game : a.kind === "pb" ? a.key === (b as any).key : a.id === (b as any).id);

function ShowcaseEditor({ playerId, current, cardsUnlocked, onClose, onSaved }: { playerId: number; current: ShowItem[]; cardsUnlocked: { game: CardGame; overall: number }[]; onClose: () => void; onSaved: () => void }) {
  const [opts, setOpts] = useState<Options | null>(null);
  const [picks, setPicks] = useState<Pick[]>(current.map(i => i.kind === "card" ? { kind: "card", game: i.game } : i.kind === "pb" ? { kind: "pb", key: i.key } : { kind: "unlock", id: i.id }));
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { fetch(`/api/players/${playerId}/showcase/options`, { credentials: "include" }).then(r => r.ok ? r.json() : null).then(setOpts).catch(() => setOpts(null)); }, [playerId]);
  const toggle = (p: Pick) => setPicks(cur => cur.some(x => same(x, p)) ? cur.filter(x => !same(x, p)) : cur.length >= 3 ? cur : [...cur, p]);
  const on = (p: Pick) => picks.some(x => same(x, p));
  const save = async () => {
    setErr(null);
    const r = await fetch(`/api/players/${playerId}/showcase`, { method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: picks }) });
    if (!r.ok) { setErr((await r.json().catch(() => ({})))?.error ?? "Couldn't save"); return; }
    onSaved(); onClose();
  };
  const Row = ({ p, title, sub }: { p: Pick; title: string; sub: string }) => (
    <button type="button" className={`px-opt ${on(p) ? "on" : ""}`} onClick={() => toggle(p)} disabled={!on(p) && picks.length >= 3}>
      <Pin size={13} /><div><strong>{title}</strong><small>{sub}</small></div>
    </button>
  );
  // Portalled to <body> so it sits above the app's bottom nav (inside <main> it can't).
  return createPortal(
    <div className="px-sheet-back" onClick={onClose}>
      <div className="px-sheet" onClick={e => e.stopPropagation()}>
        <div className="px-sheet-head"><strong>Your showcase · {picks.length}/3</strong><button type="button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        {!opts ? <div className="px-empty">Loading…</div> : (
          <div className="px-sheet-body">
            {cardsUnlocked.length > 0 && <div className="px-opt-group">Player cards</div>}
            {cardsUnlocked.map(c => <Row key={c.game} p={{ kind: "card", game: c.game }} title={`${CARD_GAME_NAME[c.game]} card`} sub={`${c.overall} overall`} />)}
            {opts.pbs.length > 0 && <div className="px-opt-group">Personal bests</div>}
            {opts.pbs.map(b => <Row key={b.key} p={{ kind: "pb", key: b.key }} title={b.label} sub={b.display} />)}
            <div className="px-opt-group">Exclusive unlocks</div>
            {opts.unlocks.length ? opts.unlocks.map(u => <Row key={u.id} p={{ kind: "unlock", id: u.id }} title={u.name} sub={`${u.category.replace(/_/g, " ").toLowerCase()} · ${u.rarity.toLowerCase()}`} />)
              : <div className="px-empty small">Nothing yet. Exclusive unlocks come from Shadow, Boss Battle, Board Curse, the League Target and the Gaffer.</div>}
          </div>
        )}
        {err && <div className="px-err">{err}</div>}
        <button type="button" className="px-save" onClick={save}>Save showcase</button>
      </div>
    </div>, document.body);
}

/** Up to 3 things the player chose to show off. Only the owner sees the empty/edit state. */
export function Showcase({ playerId, items, own, onChanged }: { playerId: number; items: ShowItem[]; own: boolean; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [cards, setCards] = useState<{ game: CardGame; overall: number }[]>([]);
  useEffect(() => {
    if (!editing) return;
    fetch(`/api/players/${playerId}/card`).then(r => r.ok ? r.json() : null).then(d => setCards((d?.cards ?? []).filter((c: any) => !c.locked).map((c: any) => ({ game: c.game, overall: c.overall })))).catch(() => setCards([]));
  }, [editing, playerId]);
  if (!items.length && !own) return null;
  return (
    <div className="px-show">
      <div className="px-head"><span><Sparkles size={13} />Showcase</span>{own && <button type="button" onClick={() => setEditing(true)}><Pencil size={12} />{items.length ? "Edit" : "Choose"}</button>}</div>
      {items.length
        ? <div className={`px-show-grid n${items.length}`}>{items.map((i, n) => <ShowTile key={n} item={i} />)}</div>
        : <button type="button" className="px-show-empty" onClick={() => setEditing(true)}>Pin up to 3 things you're proud of: a player card, a personal best or an exclusive unlock.</button>}
      {editing && <ShowcaseEditor playerId={playerId} current={items} cardsUnlocked={cards} onClose={() => setEditing(false)} onSaved={onChanged} />}
    </div>
  );
}

const PB_ICON: Record<string, typeof Trophy> = { checkout: Target, fewest501: Crosshair, fewest301: Crosshair, fewestAtw: Crosshair };

/** League personal bests, each linking to the match it came from. */
export function PersonalBests({ bests }: { bests: PB[] }) {
  if (!bests.length) return null;
  return (
    <div className="px-pbs">
      {bests.map(b => {
        const Icon = PB_ICON[b.key] ?? Trophy;
        const body = (
          <>
            <small><Icon size={11} />{b.label}</small>
            <b>{b.display}</b>
            {b.leagueRecord && <i className="px-pb-record"><Crown size={9} /> League record</i>}
            <em>{b.source === "career" ? "Career best" : `${b.opponent ? `vs ${b.opponent}` : b.source === "practice" ? "Practice" : ""}${b.at ? ` · ${shortDate(b.at)}` : ""}`}</em>
          </>
        );
        return b.matchId
          ? <Link key={b.key} href={`/match-centre/league-${b.matchId}`} className={`px-pb${b.leagueRecord ? " is-record" : ""}`}>{body}<ChevronRight className="go" size={13} /></Link>
          : <div key={b.key} className="px-pb">{body}</div>;
      })}
    </div>
  );
}

/** Favourite double, most common checkout and money treble, from legs scored per dart. */
export function SignatureFinish({ s }: { s: Signature }) {
  const enough = s.finishes >= 3;
  return (
    <div className="px-sig">
      <div className="px-sig-main">
        <div className="px-sig-ring" style={{ ["--p" as string]: `${enough && s.favouriteDouble ? s.favouriteDouble.share : 0}%` }}>
          <b>{enough && s.favouriteDouble ? s.favouriteDouble.label : "—"}</b><span>favourite double</span>
        </div>
        <div className="px-sig-facts">
          <div><small>Finishes on it</small><b>{enough && s.favouriteDouble ? `${s.favouriteDouble.count} of ${s.finishes}` : "—"}</b></div>
          <div><small>Most common checkout</small><b>{s.commonCheckout ? `${s.commonCheckout.value} ×${s.commonCheckout.count}` : "—"}</b></div>
          <div><small>Best checkout</small><b>{s.bestCheckout ?? "—"}</b></div>
          <div><small>Money treble</small><b>{s.moneyTreble ? `T${s.moneyTreble.seg}` : "—"}</b></div>
        </div>
      </div>
      {enough && s.otherDoubles.length > 0 && <div className="px-sig-also">Also finishes on {s.otherDoubles.map(d => `${d.label} (${d.count})`).join(", ")}</div>}
      {!enough && <div className="px-sig-also">Builds up from legs scored dart by dart (per-dart scoring, league or practice). {s.finishes} finish{s.finishes === 1 ? "" : "es"} recorded so far, 3 needed.</div>}
    </div>
  );
}
