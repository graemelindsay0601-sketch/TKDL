import { startBandwidthFlush } from "./lib/bandwidth-meter";
import app, { initApp, initRuntimeApp } from "./app";
import { logger } from "./lib/logger";
import { ensureCurrentBroadcastEdition } from "./broadcast/edition-engine";
import { deploymentBootstrapKey, ensureBootstrapLedger, isBootstrapComplete, markBootstrapComplete } from "./lib/deployment-bootstrap";
import { markStartupFailed, markStartupReady, setStartupPhase } from "./lib/startup-state";
import { getFeatureFlag, FEATURES } from "./services/feature-flags-service";
import { assertSafeDevelopmentDatabase } from "./lib/local-db-guard";
import { runTidy } from "./lib/storage-tidy";
import { allowBrowserAccess, clipsConfigured } from "./lib/clips-store";
import { tidyClips } from "./routes/clips";
import { isActive, setQuietLogger, whenActive } from "./lib/quiet-db";
import { startKeepAwake } from "./lib/keep-awake";

assertSafeDevelopmentDatabase({
  nodeEnv: process.env.NODE_ENV,
  environment: process.env.TKDL_ENVIRONMENT,
  databaseUrl: process.env.DATABASE_URL,
});

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);
const BROADCAST_SCHEDULER_INTERVAL_MS = 60_000;

function startBroadcastScheduler() {
  let running = false;
  const check = async () => {
    // Only while the app is in use: on a bare 60s timer this kept Neon awake all day (lib/quiet-db.ts).
    if (running || !isActive()) return;
    running = true;
    try {
      // Every HTTP route in routes/broadcast.ts gates behind
      // requireBroadcastAvailable() (isFeatureAvailable(FEATURES.TKDL_LIVE)),
      // but this scheduler called ensureCurrentBroadcastEdition() directly
      // on a bare 60s timer with no flag check at all — so even with
      // tkdl_live fully switched off (not even admin preview), it was still
      // building and publishing real editions to the DB around the clock.
      // We still want it running during admin-preview (adminTestMode) so an
      // admin reviewing the feature finds fresh content waiting rather than
      // triggering a build on every visit — it's only "fully disabled"
      // (neither live for everyone nor in admin preview) that should stop
      // this entirely.
      const flag = await getFeatureFlag(FEATURES.TKDL_LIVE);
      if (!flag?.enabled && !flag?.adminTestMode) return;
      await ensureCurrentBroadcastEdition();
    } catch (err) {
      logger.error({ err }, "Scheduled broadcast edition check failed");
    } finally {
      running = false;
    }
  };
  void check();
  const timer = setInterval(() => void check(), BROADCAST_SCHEDULER_INTERVAL_MS);
  timer.unref();
}

/**
 * Clips (lib/clips-store.ts): let browsers upload to and play from the storage bucket, and clear old
 * unstarred clips hourly while the app is in use (never wakes the database on its own).
 */
function startClipsUpkeep() {
  if (!clipsConfigured()) return;
  const origins = [process.env.RENDER_EXTERNAL_URL, process.env.CLIPS_ALLOWED_ORIGIN, "http://localhost:5173", "http://127.0.0.1:5173"].filter((o): o is string => !!o);
  void allowBrowserAccess(origins).then(() => logger.info({ origins }, "Clips storage ready for the app")).catch(err => logger.error({ err }, "Couldn't set clips storage access"));
  setInterval(whenActive("clips-tidy", () => tidyClips().then(n => { if (n) logger.info({ removed: n }, "Old clips cleared"); })), 60 * 60_000).unref();
}

/** Clears clutter (old read notifications, long-finished online matches) once a day so the free 1 GB lasts. */
function startDailyTidy() {
  const run = () => void runTidy().then(r => logger.info({ removed: r }, "Daily tidy")).catch(err => logger.error({ err }, "Daily tidy failed"));
  // Waits for someone to be using the app, so it never wakes the database on its own (lib/quiet-db.ts).
  setTimeout(whenActive("daily-tidy", run), 5 * 60_000).unref();
  setInterval(whenActive("daily-tidy", run), 24 * 60 * 60_000).unref();
}

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

let runtimeStarted = false;

async function initializeApplication() {
  try {
    setStartupPhase("database", "Waking the TKDL database");
    const versionKey = deploymentBootstrapKey();
    let needsFullBootstrap = true;
    if (versionKey) {
      await ensureBootstrapLedger();
      needsFullBootstrap = !(await isBootstrapComplete(versionKey));
    }

    if (needsFullBootstrap) {
      setStartupPhase("schema", "Checking scoring, standings and league data");
      const bootstrapClean = await initApp();
      if (versionKey && bootstrapClean) await markBootstrapComplete(versionKey);
      if (!bootstrapClean) logger.warn("Schema validation had failed steps; fast-wake marker withheld so the next start checks again");
    } else {
      logger.info({ versionKey }, "Schema bootstrap already completed for this deploy — using fast wake path");
    }

    markStartupReady();
    logger.info({ fastWake: !needsFullBootstrap }, "TKDL routes ready");

    if (!runtimeStarted) {
      runtimeStarted = true;
      if (process.env.TKDL_DISABLE_BACKGROUND_JOBS === "1") {
        logger.info("Local TKDL preview: background schedulers and runtime jobs are disabled");
      } else {
        startBroadcastScheduler();
        startDailyTidy();
        startClipsUpkeep();
        void initRuntimeApp().catch(err => logger.error({ err }, "Deferred runtime startup failed"));
      }
    }
  } catch (err) {
    logger.error({ err }, "TKDL initialization failed; retrying in 10 seconds");
    markStartupFailed("The database is taking longer than expected. Retrying automatically.");
    setTimeout(() => void initializeApplication(), 10_000).unref();
  }
}

// Open the port immediately so Render can return the built frontend instead
// of timing out on its generic loading screen. Database-backed API routes are
// held behind app.ts's readiness middleware until initializeApplication has
// made scoring and standings safe to use.
setQuietLogger(logger);
const server = app.listen(port, () => {
  logger.info({ port }, "Server listening; phased initialization starting");
  void initializeApplication();
  startKeepAwake(message => logger.info(message));
  startBandwidthFlush();
});
server.on("error", err => {
  logger.error({ err }, "Error listening on port");
  process.exit(1);
});
