import { useEffect, useState } from "react";
import { isFeatureOn } from "./useFeature";

// Reads the `new_scoring_ui` feature flag's status for the current logged-in
// session from GET /api/feature-status/:name (see routes/settings.ts). While
// the flag's admin_test_mode is on and it isn't yet live for everyone, this
// resolves to `true` only for Graeme's own admin session — every other
// player keeps seeing the existing party-game scoring screens untouched.
// Flip it from /admin → Feature Flags → "New Scoring UI".
export function useNewScoringUI(): boolean {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Batched with the other switches the page checks (lib/useFeature.ts). Fails closed.
    void isFeatureOn("new_scoring_ui").then(v => { if (!cancelled) setEnabled(v); });
    return () => { cancelled = true; };
  }, []);

  return enabled;
}
