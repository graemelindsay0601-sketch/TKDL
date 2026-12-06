// Fingerprint of a start-up seed's definitions (see seed-gate.ts). Pure, so it can be tested.
import { createHash } from "node:crypto";

export const seedFingerprint = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
