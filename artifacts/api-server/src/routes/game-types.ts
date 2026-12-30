import { Router } from "express";
import { eq, asc, sql } from "drizzle-orm";
import { db, gameTypesTable } from "@workspace/db";
import { requireAdminSession } from "../middleware/requireAdminSession";
import { logAdminAction } from "../lib/adminAudit";
import { isFeatureAvailable, FEATURES } from "../services/feature-flags-service";
import { gameKeyFor, gamePopularity } from "../lib/game-popularity";

const router = Router();
const VALID_ENGINES=new Set(["X01","Cricket","Sequence","HalveIt","CountUp","Killer","Gotcha","NearestBull","Baseball","HighScore","NoBlack","HighLow","Custom","Gauntlet","Training","DiceDarts"]);
const VALID_CATEGORIES=new Set(["competitive","practice","party"]);
const validConfig=(value:unknown)=>{if(typeof value!=="string")return false;try{const parsed=JSON.parse(value);return parsed!==null&&typeof parsed==="object"&&!Array.isArray(parsed);}catch{return false;}};

let playsCache: { at: number; counts: { raw: string; n: number }[] } | null = null;
/** How often each game has been played (league matches and practice), for the condensed game list. */
async function playCounts(): Promise<{ raw: string; n: number }[]> {
  if (playsCache && Date.now() - playsCache.at < 10 * 60_000) return playsCache.counts;
  const r = await db.execute(sql`SELECT raw, SUM(n)::int n FROM (
      SELECT game_type raw, COUNT(*) n FROM matches GROUP BY 1
      UNION ALL SELECT game_type_key raw, COUNT(*) n FROM practice_sessions WHERE game_type_key IS NOT NULL GROUP BY 1) t GROUP BY 1`).catch(() => ({ rows: [] }));
  const counts = (r.rows as any[]).map(x => ({ raw: String(x.raw), n: Number(x.n) }));
  playsCache = { at: Date.now(), counts };
  return counts;
}

router.get("/game-types", async (req, res): Promise<void> => {
  const all = await db.select().from(gameTypesTable)
    .where(eq(gameTypesTable.enabled, true))
    .orderBy(asc(gameTypesTable.sortOrder));
  // The Gauntlet stays hidden until its switch is on (admins see it first).
  const gauntletOn = await isFeatureAvailable(FEATURES.GAUNTLET, (req.session as any)?.isAdmin === true).catch(() => false);
  // The training games (Two Thirds, Big Fish...) likewise wait for the "training" switch.
  const trainingOn = await isFeatureAvailable(FEATURES.TRAINING, (req.session as any)?.isAdmin === true).catch(() => false);
  // Dice Darts is Practice only (and waits for its own switch), so only the Practice page asks for it.
  const diceOn = req.query.for === "practice" && await isFeatureAvailable(FEATURES.DICE_DARTS, (req.session as any)?.isAdmin === true).catch(() => false);
  const rows = all.filter(g => (g.key !== "gauntlet" || gauntletOn) && (g.engine !== "DiceDarts" || diceOn) && (g.engine !== "Training" || trainingOn));
  const plays = gamePopularity(await playCounts(), rows);
  res.set("Cache-Control", "private, max-age=300");
  res.json(rows.map(g => ({ ...g, plays: plays[g.key] ?? 0 })));
});

// Everything below manages game types for the whole app — admin only.
router.use("/admin/game-types", requireAdminSession);

/**
 * Game usage (Graeme, 20 Dec 2026): how often each game is actually played, league and practice, in the
 * last 90 days and all time, and when it was last played, so dead games can be hidden.
 */
router.get("/admin/game-types/usage", async (_req, res): Promise<void> => {
  const types = await db.select().from(gameTypesTable).orderBy(asc(gameTypesTable.sortOrder));
  const r = await db.execute(sql`
    SELECT 'league' src, game_type raw, COUNT(*)::int n, COUNT(*) FILTER (WHERE played_at > now() - interval '90 days')::int recent, MAX(played_at) last
      FROM matches WHERE game_type IS NOT NULL GROUP BY 2
    UNION ALL
    SELECT 'practice', game_type_key, COUNT(*)::int, COUNT(*) FILTER (WHERE created_at > now() - interval '90 days')::int, MAX(created_at)
      FROM practice_sessions WHERE game_type_key IS NOT NULL GROUP BY 2`).catch(() => ({ rows: [] }));
  const out: Record<string, { league: number; league90: number; practice: number; practice90: number; last: string | null }> = {};
  for (const x of r.rows as any[]) {
    const key = gameKeyFor(String(x.raw), types);
    if (!key) continue;
    const o = (out[key] ??= { league: 0, league90: 0, practice: 0, practice90: 0, last: null });
    if (x.src === "league") { o.league += Number(x.n); o.league90 += Number(x.recent); } else { o.practice += Number(x.n); o.practice90 += Number(x.recent); }
    const last = x.last ? new Date(x.last).toISOString() : null;
    if (last && (!o.last || last > o.last)) o.last = last;
  }
  res.json({ usage: out });
});

router.get("/admin/game-types", async (_req, res): Promise<void> => {
  const rows = await db.select().from(gameTypesTable).orderBy(asc(gameTypesTable.sortOrder));
  res.json(rows);
});

router.post("/admin/game-types", async (req, res): Promise<void> => {
  const { key, name, engine, category, description, config, enabled, sortOrder } = (req.body??{}) as {
    key: string; name: string; engine: string; category?: string;
    description?: string; config?: string; enabled?: boolean; sortOrder?: number;
  };
  if (!key || !name || !engine) { res.status(400).json({ error: "key, name, engine required" }); return; }
  if(!/^[a-z0-9_]+$/.test(key)){res.status(400).json({error:"Key may only contain lowercase letters, numbers and underscores"});return;}
  if(!VALID_ENGINES.has(engine)){res.status(400).json({error:"Unknown game engine"});return;}
  if(category!==undefined&&!VALID_CATEGORIES.has(category)){res.status(400).json({error:"Unknown game category"});return;}
  if(config!==undefined&&!validConfig(config)){res.status(400).json({error:"Config must be a valid JSON object"});return;}
  try {
    const [row] = await db.insert(gameTypesTable).values({
      key, name, engine,
      category:    category    ?? "competitive",
      description: description ?? "",
      config:      config      ?? "{}",
      enabled:     enabled     ?? true,
      sortOrder:   sortOrder   ?? 0,
    }).returning();
    void logAdminAction(req,"game_type.created","game_type",row.id,{key:row.key,name:row.name,engine:row.engine,category:row.category,enabled:row.enabled});
    res.status(201).json(row);
  } catch (e: any) {
    if (e?.code === "23505") { res.status(409).json({ error: "Game type key already exists" }); return; }
    throw e;
  }
});

router.patch("/admin/game-types/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const { name, description, config, enabled, sortOrder, category, engine } = req.body as {
    name?: string; description?: string; config?: string;
    enabled?: boolean; sortOrder?: number; category?: string; engine?: string;
  };
  if(name!==undefined&&!name.trim()){res.status(400).json({error:"Name cannot be empty"});return;}
  if(engine!==undefined&&!VALID_ENGINES.has(engine)){res.status(400).json({error:"Unknown game engine"});return;}
  if(category!==undefined&&!VALID_CATEGORIES.has(category)){res.status(400).json({error:"Unknown game category"});return;}
  if(config!==undefined&&!validConfig(config)){res.status(400).json({error:"Config must be a valid JSON object"});return;}
  const [existing]=await db.select().from(gameTypesTable).where(eq(gameTypesTable.id,id));
  if(!existing){res.status(404).json({error:"Not found"});return;}
  const update: Record<string, unknown> = { updatedAt: new Date() };
  if (name        !== undefined) update.name        = name;
  if (description !== undefined) update.description = description;
  if (config      !== undefined) update.config      = config;
  if (enabled     !== undefined) update.enabled     = enabled;
  if (sortOrder   !== undefined) update.sortOrder   = sortOrder;
  if (category    !== undefined) update.category    = category;
  if (engine      !== undefined) update.engine      = engine;

  const [updated] = await db.update(gameTypesTable).set(update).where(eq(gameTypesTable.id, id)).returning();
  const onlyEnabled=Object.keys(req.body??{}).length===1&&enabled!==undefined;
  void logAdminAction(req,onlyEnabled?(enabled?"game_type.enabled":"game_type.disabled"):"game_type.updated","game_type",id,{key:existing.key,name:updated.name,before:{name:existing.name,engine:existing.engine,category:existing.category,enabled:existing.enabled},after:{name:updated.name,engine:updated.engine,category:updated.category,enabled:updated.enabled}});
  res.json(updated);
});

router.delete("/admin/game-types/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!id) { res.status(400).json({ error: "Invalid id" }); return; }
  const [existing]=await db.select().from(gameTypesTable).where(eq(gameTypesTable.id,id));
  if(!existing){res.status(404).json({error:"Not found"});return;}
  const usage=await db.execute(sql`
    SELECT
      (SELECT COUNT(*) FROM matches WHERE game_type=${existing.key})+
      (SELECT COUNT(*) FROM doubles_matches WHERE game_type=${existing.key})+
      (SELECT COUNT(*) FROM doubles_combined_matches WHERE game_type=${existing.key})+
      (SELECT COUNT(*) FROM shift_wars_matches WHERE game_type=${existing.key})+
      (SELECT COUNT(*) FROM shift_wars_combined_matches WHERE game_type=${existing.key}) count
  `);
  const usedCount=Number((usage.rows[0] as any)?.count??0);
  if(usedCount>0){res.status(409).json({error:`This game type is used by ${usedCount} recorded match${usedCount===1?"":"es"}. Disable it instead so history remains intact.`});return;}
  await db.delete(gameTypesTable).where(eq(gameTypesTable.id, id));
  void logAdminAction(req,"game_type.deleted","game_type",id,{key:existing.key,name:existing.name,engine:existing.engine,category:existing.category});
  res.sendStatus(204);
});

export default router;
