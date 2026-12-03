// TKDL LIVE — shared layout primitives for scenes/*.tsx. Every scene is a
// distinct "one dominant subject" composition (15.3), so these are
// deliberately thin (a fade-in wrapper, an eyebrow label, a headline style)
// rather than a rigid template every scene is forced into — the scenes
// themselves still each own their own arrangement of graphic + dialogue.
import type { CSSProperties, ReactNode } from "react";
import type { VisualTier } from "../theme";
import { SceneHeadlineContext } from "../graphics/headline-context";

export type SceneShellProps = {
  children: ReactNode;
  /** Full CSS background value — lets BreakingScene/ChampionScene override the default near-black studio ground with their own tinted wash. */
  background?: string;
  justify?: "start" | "center";
};

/** Outer wrapper crossfade is handled by BroadcastPlayer.tsx via .scene-enter/.scene-exit. This inner wrapper just handles padding. */
export function SceneShell({ children, background, justify = "start" }: SceneShellProps) {
  const style: CSSProperties = {
    background: background ?? "transparent",
    justifyContent: justify === "center" ? "center" : "flex-start",
  };
  return (
    <div className="lv-scene-shell flex-1 min-h-0 w-full flex flex-col overflow-hidden px-6 py-4 md:px-12 md:py-8 lg:px-16" style={style}>
      {children}
    </div>
  );
}

export function SceneEyebrow({ label, color }: { label: string; color: string }) {
  return (
    <div className="mb-2 flex items-center gap-2">
      <span className="live-dot" style={{ width: 6, height: 6, background: color }} />
      <span className="pm-lab" style={{ color: "#ffd24a", textShadow: "0 2px 8px rgba(0,0,0,0.7)" }}>{label}</span>
    </div>
  );
}

// "tease" is HeadlinesScene's own "coming up" reel — a genuine promo beat
// every darts broadcast still goes loud on ("UP NEXT..."), independent of
// the story's own Treatment. "major"/"featured"/"quiet" are theme.ts's own
// visualTierForImportance() buckets, carrying the real hierarchy-by-
// treatment idea: a routine Supporting story (the overwhelming majority of
// any Edition) now reads as a much quieter caption-scale headline, matching
// how a real broadcast reserves its biggest typographic moment for the
// rare story that actually earns it rather than shouting every result at
// the same volume. See theme.ts's own comment on VisualTier for the full
// reasoning (real user feedback: "everything seems so large and just in
// your face... doesnt quite feel like the way a tv version of a sports
// broadcast will go").
export type HeadlineTier = VisualTier | "tease";

const HEADLINE_SIZE: Record<HeadlineTier, string> = {
  tease: "clamp(2rem, 4.6vw, 3rem)",
  major: "clamp(1.8rem, 4vw, 2.7rem)",
  featured: "clamp(1.4rem, 3vw, 2rem)",
  quiet: "clamp(1.1rem, 2.3vw, 1.55rem)",
};

export function SceneHeadline({ children, tier = "quiet" }: { children: ReactNode; tier?: HeadlineTier }) {
  return (
    <h2
      data-broadcast-headline
      className="pm-metal uppercase"
      style={{
        fontFamily: "Oswald, sans-serif",
        fontWeight: 700,
        fontSize: HEADLINE_SIZE[tier],
        lineHeight: 1.08,
        letterSpacing: "0.01em",
        textWrap: "balance",
        // Safety net for whatever's still too wide for its column even at
        // the sizes above (a longer single word, a narrower viewport than
        // typically tested): wraps rather than overflowing into whatever
        // sits next to it. `break-word` only kicks in once normal
        // word-boundary wrapping has nowhere left to go, so it changes
        // nothing for headlines that already fit.
        overflowWrap: "break-word",
        wordBreak: "break-word",
        // Headlines sit directly over the studio backdrop (StudioSet.tsx's
        // own header explains why there's no card behind them any more) —
        // this shadow is what keeps white text legible over the backdrop's
        // own busy art in place of a panel.
        // Gold-metal text can't carry a text-shadow (it's clipped to the
        // gradient), so a drop-shadow filter keeps it legible over the studio.
        filter: "drop-shadow(0 3px 10px rgba(0,0,0,0.85))",
      }}
    >
      {children}
    </h2>
  );
}

/**
 * The premium story layout (signed-off mockup): one left-hand column with a
 * gold kicker, the gold-metal headline and the story card underneath, kept
 * clear of the presenters on a wide screen. Full width on a phone.
 */
export function StoryColumn({ eyebrow, color, tier, headline, graphic }: { eyebrow: string; color: string; tier: HeadlineTier; headline: ReactNode; graphic: ReactNode | null }) {
  return (
    <SceneShell justify="start">
      <div className="lv-story-col">
        <SceneEyebrow label={eyebrow} color={color} />
        <SceneHeadline tier={tier}>{headline}</SceneHeadline>
        {graphic && (
          <SceneHeadlineContext.Provider value={typeof headline === "string" ? headline : null}>
            <div className="fade-in-up-delayed mt-4 w-full min-w-0">{graphic}</div>
          </SceneHeadlineContext.Provider>
        )}
      </div>
    </SceneShell>
  );
}
