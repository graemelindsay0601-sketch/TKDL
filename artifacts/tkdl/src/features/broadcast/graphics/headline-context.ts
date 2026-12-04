// TKDL LIVE — the scene's own headline, so a graphic doesn't repeat it as its title
// ("TEAM RESULT" over a card titled "TEAM RESULT").
import { createContext, useContext } from "react";

export const SceneHeadlineContext = createContext<string | null>(null);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** True when `title` says the same thing as the headline already on screen. */
export function useRepeatsHeadline(title: string): boolean {
  const h = useContext(SceneHeadlineContext);
  return !!h && norm(h) === norm(title);
}
