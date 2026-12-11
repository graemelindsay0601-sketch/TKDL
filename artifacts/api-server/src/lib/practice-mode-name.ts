// Names for practice modes on the Shadow page (some sessions were saved with a placeholder name).
/** Practice modes saved under their own keys (not in the game list) get a readable name. */
const PRACTICE_MODE_NAMES: Record<string, string> = { "501": "501", "301": "301", bobs27: "Bob's 27", bobs_27: "Bob's 27", atc: "Around the Clock", atw: "Around the World", cricket: "Cricket" };
export function practiceModeName(key: string, name: string | null | undefined): string {
  if (name && name.trim() && name.trim().toLowerCase() !== "x") return name.trim();
  return PRACTICE_MODE_NAMES[key] ?? key.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
}

