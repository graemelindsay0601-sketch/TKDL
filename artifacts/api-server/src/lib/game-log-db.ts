/** The game log on the real database (game-log-store.ts does the work). Every read and write makes sure the table is there first. */
import { db } from "@workspace/db";
import { logger } from "./logger";
import * as store from "./game-log-store";

let ready: Promise<void> | null = null;
export const ensureGameLog = (): Promise<void> => (ready ??= store.setup(db).then(n => { if (n !== null) logger.info({ games: n }, "Game log ready, past games brought in"); }).catch(e => { ready = null; throw e; }));
export const save = async (g: store.NewGame) => { await ensureGameLog(); return store.save(db, g); };
export const saveOnline = async (r: store.OnlineRow) => { await ensureGameLog(); return store.saveOnline(db, r); };
export const logById = async (id: number) => { await ensureGameLog(); return store.logById(db, id); };
export const logIdByRef = async (ref: string) => { await ensureGameLog(); return store.logIdByRef(db, ref); };
export const playerModes = async (id: number) => { await ensureGameLog(); return store.playerModes(db, id); };
