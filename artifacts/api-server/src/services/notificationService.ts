/**
 * Push Notification Service
 * Handles creating, sending, and tracking notifications
 */

import { MAX_PUSH_ATTEMPTS, notePushDue, setPushDue } from "../lib/push-due";
import { rankChangeText } from "./rank-change-text";
import { db } from "@workspace/db";
import { sql, eq, and } from "drizzle-orm";
import { logger } from "../lib/logger";
import { checkBatchingRules, queueNotificationForBatching } from "./batchingService";
import { buildMatchResultNotifications, type MatchResultFormat } from "../lib/match-result-notifications";

// The "community" types (dm_received through auto_post_fired) used to run
// through a second, parallel createNotification() in lib/communityNotify.ts
// — its own DB write (a different notifications-table column shape), its
// own push-send implementation, its own preferences lookup. Two systems
// that happened to share a table, not one. communityNotify.ts's
// createNotification is now a thin wrapper around this one instead — see
// its header — so every notification in the app, of every type, now goes
// through exactly one insert, one preference check, and one push send.
export interface NotificationPayload {
  playerId: number;
  type:
    | "match_result" | "rank_change" | "threat_alert" | "coach_tip" | "announcement"
    | "dm_received" | "achievement_unlocked"
    | "post_approved" | "post_liked" | "post_commented" | "auto_post_fired"
    // Off the Oche (community tab) additions — an @mention in a post/comment,
    // and the weekly Top of the Board coin-reward payout.
    | "post_mentioned" | "top_post_reward"
    // Off the Oche call-outs: challenged, accepted, settled, predictions.
    | "callout"
    // Someone played your Shadow Bot (beat it, or it held them off).
    | "shadow_duel"
    // Online match: someone challenged you to play from your own device.
    | "online_challenge"
    // Showdown (monthly picked teams): you're a captain, your pick, teams are set.
    | "showdown"
    // Someone's shadow challenged you (Haunt a friend).
    | "shadow_haunt"
    // Interview Desk (test/preview — see routes/interview-desk.ts's header).
    // Time-boxed like threat_alert: the request expires once the live
    // window it was asked for has passed, so it needs to actually reach the
    // player rather than sit queued behind batching/quiet-hours.
    | "interview_invite"
    // Career (careerReminderScheduler.ts): something is waiting in a Career left alone for a few days.
    | "career_reminder"
    // League Target and The Gaffer (lib/league-challenge-notify.ts).
    | "league_challenge";
  title: string;
  body: string;
  data?: Record<string, any>;
  // Only meaningful for type "announcement" — mirrors the admin composer's
  // "critical" checkbox (announcements-manager.tsx), which claims to bypass
  // quiet hours/daily batching limits. Threat alerts are always critical
  // regardless of this flag.
  critical?: boolean;
  // Who/what this notification is about — optional, only ever set by the
  // former communityNotify.ts call sites (a DM, a like, a comment, an
  // achievement). Written straight to the notifications table's actor_id/
  // entity_id/entity_type columns so GET /notifications' actor_name join
  // keeps working for these types exactly as it did before.
  actorId?: number | null;
  entityId?: number | null;
  entityType?: string | null;
  dedupeKey?: string;
}

export interface PushSubscription {
  endpoint: string;
  keys: {
    auth: string;
    p256dh: string;
  };
}

/**
 * Create and queue a notification
 */
export async function createNotification(payload: NotificationPayload): Promise<number> {
  try {
    // `message` is a leftover NOT NULL column from the notifications table's
    // original shape (see the write path in communityNotify.ts) that this
    // newer title/body pipeline never populated — every insert here has been
    // failing a not-null constraint violation since this pipeline was
    // written (match-result pushes, rank-change/threat alerts, coach tips,
    // and admin announcements all go through this function). Filling it
    // with `body` satisfies the constraint and matches what GET
    // /notifications already falls back to via COALESCE(body, message) for
    // the older message-shaped rows.
    const { rows: [notification] } = await db.execute(sql`
      INSERT INTO notifications (player_id, type, title, body, message, data, actor_id, entity_id, entity_type, dedupe_key)
      VALUES (
        ${payload.playerId}, ${payload.type}, ${payload.title}, ${payload.body}, ${payload.body}, ${JSON.stringify(payload.data || {})},
        ${payload.actorId ?? null}, ${payload.entityId ?? null}, ${payload.entityType ?? null}, ${payload.dedupeKey ?? null}
      )
      ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
      RETURNING id
    `);

    let notificationId = (notification as any)?.id as number | undefined;
    if (!notificationId && payload.dedupeKey) {
      // Already created under this dedupe key: it was pushed (or queued) the first time, so stop here.
      // Carrying on used to queue the push again, so anything on a timer (Career reminders, achievement
      // unlocks, drill overtakes) could buzz the same player repeatedly with the same message.
      const existing = await db.execute(sql`SELECT id FROM notifications WHERE dedupe_key = ${payload.dedupeKey} LIMIT 1`);
      const id = Number((existing.rows[0] as any)?.id);
      if (id) return id;
    }
    if (!notificationId) throw new Error("Notification insert returned no id");
    
    // Check player preferences
    const prefs = await db.execute(sql`
      SELECT * FROM notification_preferences WHERE player_id = ${payload.playerId}
    `);

    const preference = (prefs.rows[0] as any);
    
    // Determine if we should send based on preferences
    const { shouldSend, batchingDelay } = await shouldSendNotification(payload, preference);

    if (shouldSend) {
      // Persist before attempting delivery. A Render sleep/restart can now
      // interrupt the network request without losing the push forever.
      const pendingId = await queueNotificationForBatching(payload.playerId, notificationId, 0, {
        title: payload.title,
        body: payload.body,
        data: payload.data || {},
      });
      void deliverQueuedPushNotification(pendingId)
        .catch(err => logger.error({ err, pendingId }, "Failed to deliver immediate push notification"));
    } else if (batchingDelay) {
      // Quiet hours / daily cap deferred this one — queue it for
      // pushBatchScheduler.ts to deliver once send_after arrives, instead of
      // silently dropping the push the way this used to (see
      // queueNotificationForBatching's header in batchingService.ts).
      await queueNotificationForBatching(payload.playerId, notificationId, batchingDelay, {
        title: payload.title,
        body: payload.body,
        data: payload.data || {},
      });
    }

    return notificationId;
  } catch (err) {
    logger.error({ err }, "Failed to create notification");
    throw err;
  }
}

/**
 * Check if notification should be sent based on preferences and rules.
 * Returns the batching delay (ms) alongside shouldSend:false so the caller
 * can queue a deferred push instead of just dropping it — see
 * createNotification's call site and queueNotificationForBatching.
 */
async function shouldSendNotification(payload: NotificationPayload, prefs: any): Promise<{ shouldSend: boolean; batchingDelay?: number }> {
  if (!prefs?.push_enabled) {
    // Unlike the quiet-hours/daily-cap skip below, this and the per-type
    // skip just past it used to return silently — no log line at all. That
    // made "why didn't my notification arrive" unanswerable from the logs:
    // a preference-based skip looked identical to the notification never
    // having been attempted in the first place. Logging it here means a
    // future case like this is a one-line log search instead of a full
    // pipeline re-trace.
    logger.info({ playerId: payload.playerId, type: payload.type }, "Notification skipped — push disabled for player");
    return { shouldSend: false };
  }

  // Check type-specific preference. notification_preferences' columns are
  // plural (match_results, rank_changes, coach_tips, announcements) while
  // payload.type is singular (match_result, rank_change, coach_tip,
  // announcement) — a bare "+ '_'" transform never matched any of them, so
  // every per-type opt-out toggle has been silently ignored (only the
  // master push_enabled switch above actually worked). threat_alert had no
  // column at all — it was unconditional (see threat_alerts column added in
  // notificationsMigration.ts), the one type players had no way to turn off.
  const TYPE_TO_PREF_COLUMN: Record<string, string> = {
    match_result: "match_results",
    rank_change:  "rank_changes",
    threat_alert: "threat_alerts",
    coach_tip:    "coach_tips",
    announcement: "announcements",
    // Merged in from communityNotify.ts's own (now-removed) copy of this
    // map — see this file's header comment.
    dm_received:          "direct_messages",
    achievement_unlocked: "achievements",
    post_approved:        "community_activity",
    post_liked:            "community_activity",
    post_commented:        "community_activity",
    auto_post_fired:       "community_activity",
    // post_mentioned and top_post_reward were missing from this map
    // entirely — not just mapped to the wrong column, like the others
    // documented above, but absent, so typeKey came back undefined and the
    // `if (typeKey && ...)` guard just below always skipped the check. That
    // meant a player could never turn either off: being @mentioned in a
    // post kept pushing regardless of the "Community Activity" toggle,
    // which is likely the single community notification most worth being
    // able to silence.
    post_mentioned:        "community_activity",
    top_post_reward:       "community_activity",
    callout:               "community_activity",
    shadow_duel:           "match_results",
    shadow_haunt:          "community_activity",
    career_reminder:       "career_reminders",
    league_challenge:      "league_challenges",
  };
  const typeKey = TYPE_TO_PREF_COLUMN[payload.type];
  if (typeKey && typeKey in prefs && !prefs[typeKey]) {
    logger.info({ playerId: payload.playerId, type: payload.type, prefColumn: typeKey }, "Notification skipped — type preference off for player");
    return { shouldSend: false };
  }

  // Critical notifications always go through. This used to treat every
  // announcement as critical unconditionally, so the admin composer's
  // "critical" checkbox (announcements-manager.tsx) was pure UI theatre —
  // checked or not, every announcement already bypassed quiet hours/daily
  // batching limits the same way. Now only an announcement explicitly
  // flagged critical gets that bypass; an unflagged one is subject to the
  // same batching rules as any other notification type.
  const isCritical = payload.type === "threat_alert" || payload.type === "interview_invite" || (payload.type === "announcement" && payload.critical === true);
  
  // Check batching rules
  const batchingResult = await checkBatchingRules({
    playerId: payload.playerId,
    notificationType: payload.type,
    isUrgent: isCritical,
    currentHour: Number(new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      hour: "2-digit",
      hour12: false,
    }).format(new Date())),
    maxDailyNotifications: Number(prefs.daily_push_limit ?? 0),
  });

  if (!batchingResult.shouldSend) {
    logger.info({
      playerId: payload.playerId,
      type: payload.type,
      reason: batchingResult.reason
    }, "Notification batched/queued");
    return { shouldSend: false, batchingDelay: batchingResult.batchingDelay };
  }

  return { shouldSend: true };
}

/**
 * Fire one real notification straight at a single player's own device and
 * report back exactly what happened, instead of the fire-and-forget +
 * logger.error pattern the rest of this file uses (fine for background
 * triggers nobody's watching, useless for "is this actually working").
 * Walks the same checks createNotification()/sendPushNotification() do
 * internally, but surfaces which one failed rather than swallowing it.
 */
type DiagnosticPushResult = {
  ok: boolean;
  reason?: "vapid_not_configured" | "push_disabled" | "not_subscribed" | "send_failed";
  detail?: string;
  sentTo?: number;
  notificationId?: number;
};

/**
 * The actual diagnostic-send logic behind sendTestNotification — pulled out
 * so a second, differently-worded test button (the Interview Desk's "send
 * test notification" — see sendTestInterviewInviteNotification below) can
 * reuse the exact same checks and delivery path instead of a second,
 * hand-copied implementation that could quietly drift from this one.
 * sendTestNotification itself is unchanged below: same signature, same
 * hardcoded content, same return shape — this refactor doesn't change what
 * either existing caller sees.
 */
async function sendDiagnosticPush(
  playerId: number,
  notifType: string,
  title: string,
  body: string,
  data: Record<string, any>
): Promise<DiagnosticPushResult> {
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
    return {
      ok: false,
      reason: "vapid_not_configured",
      detail: "The server has no VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY set, so push notifications can't be delivered by anyone yet. Run \"pnpm run generate-vapid-keys\" in artifacts/api-server, add the two printed lines to your .env, and restart the server.",
    };
  }

  const prefs = await getNotificationPreferences(playerId);
  if (prefs && prefs.push_enabled === false) {
    return {
      ok: false,
      reason: "push_disabled",
      detail: "Push notifications are turned off in your own preferences — turn on \"All Notifications\" below, then try the test again.",
    };
  }

  const subs = await db.execute(sql`
    SELECT endpoint, auth, p256dh FROM push_subscriptions WHERE player_id = ${playerId}
  `);
  const rows = subs.rows as any[];
  if (rows.length === 0) {
    return {
      ok: false,
      reason: "not_subscribed",
      detail: "You don't have an active push subscription on this device — tap \"Enable\" above first, then try the test again.",
    };
  }

  // Write a real row so it also shows up in the in-app notification list,
  // same as any other notification — the test should exercise the actual
  // pipeline, not a side path.
  const { rows: [notification] } = await db.execute(sql`
    INSERT INTO notifications (player_id, type, title, body, message, data)
    VALUES (${playerId}, ${notifType}, ${title}, ${body}, ${body}, ${JSON.stringify(data)})
    RETURNING id
  `);
  const notificationId = (notification as any).id;

  const webPush = await import("web-push");
  let sentTo = 0;
  let lastError: string | undefined;
  for (const sub of rows) {
    try {
      await webPush.sendNotification(
        { endpoint: sub.endpoint, keys: { auth: sub.auth, p256dh: sub.p256dh } },
        JSON.stringify({
          title,
          body,
          icon: "/icon-192.png",
          badge: "/icon-192.png",
          data: { notificationId, ...data },
        })
      );
      sentTo++;
      await db.execute(sql`UPDATE push_subscriptions SET last_used = NOW() WHERE endpoint = ${sub.endpoint}`);
      await db.execute(sql`
        INSERT INTO notification_analytics (notification_id, player_id, sent_at)
        VALUES (${notificationId}, ${playerId}, NOW())
      `);
    } catch (err: any) {
      // 410 = the push service says this subscription is gone for good.
      // 403 = the push service rejected our VAPID auth for this specific
      // subscription — confirmed live: "the VAPID credentials in the
      // authorization header do not correspond to the credentials used to
      // create the subscriptions" (FCM) / "BadJwtToken" (Apple). That means
      // this exact subscription was created under a DIFFERENT VAPID key
      // than the one this server has configured now — a subscription is
      // cryptographically bound to the key active when the browser called
      // pushManager.subscribe(), so it can never succeed against today's
      // key no matter how many times we retry it. Just as dead as a 410,
      // for a different reason — prune it the same way, so it stops
      // silently eating every future test instead of ever getting fixed by
      // the player resubscribing (which creates a new row, not repairing
      // this one).
      if (err.statusCode === 410 || err.statusCode === 403) {
        await db.execute(sql`DELETE FROM push_subscriptions WHERE endpoint = ${sub.endpoint}`);
      }
      lastError = err?.body || err?.message || String(err);
      logger.error({ err }, "Test notification failed to send");
    }
  }

  if (sentTo === 0) {
    return {
      ok: false,
      reason: "send_failed",
      detail: lastError ?? "The push service rejected the notification for an unknown reason — check the server logs.",
      sentTo: 0,
    };
  }
  return { ok: true, sentTo, notificationId };
}

export async function sendTestNotification(playerId: number): Promise<DiagnosticPushResult> {
  return sendDiagnosticPush(playerId, "announcement", "Test notification", "If you can see this, push notifications are working.", { test: true });
}

/**
 * Same diagnostic path as sendTestNotification (VAPID configured? push
 * enabled? actually subscribed?), but for the Interview Desk's "the hosts
 * want a word" content specifically, and sendable to any player — not just
 * the admin's own account — so the admin can confirm this works for
 * someone else's device too. Still entirely test-only: it's a real
 * notification through the real pipeline, but nothing calls this except
 * the admin panel's own button.
 */
export async function sendTestInterviewInviteNotification(
  playerId: number,
  title: string,
  body: string,
  data: Record<string, any>
): Promise<DiagnosticPushResult> {
  return sendDiagnosticPush(playerId, "interview_invite", title, body, data);
}

/**
 * Send Web Push notification to player's device.
 * Exported (was private) so flushDuePushNotifications() below can reuse the
 * exact same delivery path for a deferred/batched push instead of a second,
 * hand-copied implementation that could drift from this one.
 */
export type PushDeliveryResult = {
  status: "delivered" | "no_subscriptions" | "failed";
  sent: number;
  failed: number;
  lastError?: string;
};

export async function sendPushNotification(
  playerId: number,
  notificationId: number,
  message: { title: string; body: string; data: Record<string, any> }
): Promise<PushDeliveryResult> {
  try {
    // Get push subscriptions for this player
    const subs = await db.execute(sql`
      SELECT endpoint, auth, p256dh FROM push_subscriptions
      WHERE player_id = ${playerId}
    `);

    if (subs.rows.length === 0) {
      logger.debug(`No push subscriptions for player ${playerId}`);
      return { status: "no_subscriptions", sent: 0, failed: 0 };
    }

    const webPush = await import("web-push");
    
    let sent = 0;
    let failed = 0;
    let lastError: string | undefined;
    for (const sub of subs.rows as any[]) {
      try {
        await webPush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              auth: sub.auth,
              p256dh: sub.p256dh,
            },
          },
          JSON.stringify({
            title: message.title,
            body: message.body,
            icon: "/icon-192.png",
            badge: "/icon-192.png",
            data: {
              notificationId,
              ...message.data,
            },
            actions: [
              {
                action: "open",
                title: "Open",
              },
              {
                action: "close",
                title: "Dismiss",
              },
            ],
          })
        );

        // Update last_used timestamp
        await db.execute(sql`
          UPDATE push_subscriptions
          SET last_used = NOW()
          WHERE endpoint = ${sub.endpoint}
        `);

        // Log analytics
        await db.execute(sql`
          INSERT INTO notification_analytics (notification_id, player_id, sent_at)
          VALUES (${notificationId}, ${playerId}, NOW())
        `);
        sent++;
      } catch (err: any) {
        // 410 Gone, or 403 = this subscription's key doesn't match our
        // current VAPID keys — permanently dead either way. See the
        // matching comment in sendTestNotification for the full story.
        if (err.statusCode === 410 || err.statusCode === 403) {
          await db.execute(sql`
            DELETE FROM push_subscriptions WHERE endpoint = ${sub.endpoint}
          `);
        }
        failed++;
        lastError = err?.body || err?.message || String(err);
        logger.error({ err }, `Failed to send push to ${sub.endpoint}`);
      }
    }
    if (sent > 0) return { status: "delivered", sent, failed, lastError };

    // If every failed subscription was permanently invalid it has just been
    // deleted. There is nothing useful to retry until the player subscribes
    // again, so treat that as a terminal no-subscription outcome.
    const remaining = await db.execute(sql`
      SELECT 1 FROM push_subscriptions WHERE player_id = ${playerId} LIMIT 1
    `);
    if (remaining.rows.length === 0) {
      return { status: "no_subscriptions", sent: 0, failed, lastError };
    }
    return { status: "failed", sent: 0, failed, lastError };
  } catch (err) {
    logger.error({ err }, `Failed to send push notification for notification ${notificationId}`);
    return { status: "failed", sent: 0, failed: 1, lastError: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Deliver every push notification queued by queueNotificationForBatching()
 * whose send_after time has arrived. Called on a 5-minute cron
 * (services/pushBatchScheduler.ts) — see that file's header for the cadence
 * reasoning. This is what actually completes the quiet-hours/daily-cap
 * batching flow; before this existed, checkBatchingRules() computed a real
 * delay but nothing ever acted on it once the notification was deferred.
 */
type PendingPushRow = {
  id: number;
  player_id: number;
  notification_id: number;
  title: string;
  body: string;
  data: Record<string, any> | null;
  attempt_count: number;
};

async function claimDuePushNotifications(limit = 200, pendingId?: number): Promise<PendingPushRow[]> {
  const result = await db.execute(sql`
    UPDATE pending_push_notifications
    SET attempt_count = attempt_count + 1, last_attempt_at = NOW()
    WHERE id IN (
      SELECT id FROM pending_push_notifications
      WHERE sent_at IS NULL
        AND send_after <= NOW()
        AND (last_attempt_at IS NULL OR last_attempt_at < NOW() - INTERVAL '10 minutes')
        AND attempt_count < ${MAX_PUSH_ATTEMPTS}
        ${pendingId == null ? sql`` : sql`AND id = ${pendingId}`}
      ORDER BY send_after ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, player_id, notification_id, title, body, data, attempt_count
  `);
  return result.rows as PendingPushRow[];
}

function retryDelayMinutes(attemptCount: number): number {
  return Math.min(60, 5 * Math.pow(2, Math.max(0, attemptCount - 1)));
}

async function deliverClaimedPush(row: PendingPushRow): Promise<"delivered" | "failed"> {
  const result = await sendPushNotification(row.player_id, row.notification_id, {
    title: row.title,
    body: row.body,
    data: row.data || {},
  });
  if (result.status !== "failed") {
    await db.execute(sql`
      UPDATE pending_push_notifications
      SET sent_at = NOW(), last_error = NULL
      WHERE id = ${row.id}
    `);
    return "delivered";
  }

  const retryAt = new Date(Date.now() + retryDelayMinutes(row.attempt_count) * 60_000);
  await db.execute(sql`
    UPDATE pending_push_notifications
    SET send_after = ${retryAt}, last_error = ${result.lastError ?? "Push service temporarily failed"}
    WHERE id = ${row.id}
  `);
  if (row.attempt_count < MAX_PUSH_ATTEMPTS) notePushDue(retryAt.getTime());
  return "failed";
}

export async function deliverQueuedPushNotification(pendingId: number): Promise<boolean> {
  const [row] = await claimDuePushNotifications(1, pendingId);
  if (!row) return false;
  return (await deliverClaimedPush(row)) === "delivered";
}

export async function flushDuePushNotifications(): Promise<{ delivered: number; failed: number }> {
  let delivered = 0;
  let failed = 0;
  try {
    const due = await claimDuePushNotifications();

    for (const row of due) {
      try {
        if ((await deliverClaimedPush(row)) === "delivered") delivered++;
        else failed++;
      } catch (err) {
        logger.error({ err, pendingId: row.id }, "Failed to deliver a queued push notification");
        failed++;
      }
    }
  } catch (err) {
    logger.error({ err }, "Failed to flush due push notifications");
  }

  if (delivered > 0 || failed > 0) {
    logger.info({ delivered, failed }, "Flushed deferred push notifications");
  }
  // Remember when the next one is due, so the push job only wakes the database then (lib/push-due.ts).
  try {
    const r = await db.execute(sql`SELECT (EXTRACT(EPOCH FROM MIN(GREATEST(send_after, COALESCE(last_attempt_at + INTERVAL '10 minutes', send_after)))) * 1000)::float8 AS due
      FROM pending_push_notifications WHERE sent_at IS NULL AND attempt_count < ${MAX_PUSH_ATTEMPTS}`);
    const due = (r.rows[0] as { due: number | null } | undefined)?.due;
    setPushDue(due == null ? null : Number(due));
  } catch (err) {
    logger.error({ err }, "Couldn't read when the next push is due");
  }

  return { delivered, failed };
}

/**
 * Get notification history for a player
 */
export async function getNotifications(
  playerId: number,
  limit: number = 20,
  offset: number = 0
): Promise<any[]> {
  const result = await db.execute(sql`
    SELECT id, type, title, body, data, "read", created_at
    FROM notifications
    WHERE player_id = ${playerId}
    ORDER BY created_at DESC
    LIMIT ${limit} OFFSET ${offset}
  `);

  return result.rows as any[];
}

/**
 * Mark notification as read
 */
export async function markNotificationRead(notificationId: number): Promise<void> {
  await db.execute(sql`
    UPDATE notifications
    SET "read" = true
    WHERE id = ${notificationId}
  `);
}

/**
 * Delete notification
 */
export async function deleteNotification(notificationId: number): Promise<void> {
  await db.execute(sql`
    DELETE FROM notifications
    WHERE id = ${notificationId}
  `);
}

/**
 * Get player notification preferences
 */
export async function getNotificationPreferences(playerId: number): Promise<any> {
  const result = await db.execute(sql`
    SELECT * FROM notification_preferences
    WHERE player_id = ${playerId}
  `);

  return result.rows[0] || null;
}

/**
 * Update notification preferences.
 *
 * This used to build the column list and values by string-concatenating
 * `prefs` straight into raw SQL text (both the column NAME and the value —
 * the one place in the codebase that didn't follow the tagged-template
 * parameterization used everywhere else). Nothing currently calls this
 * function — the reachable route, PATCH /players/:id/notification-prefs in
 * routes/players.ts, has its own properly-parameterized version — but it's
 * real, exploitable SQL injection the moment anything wires user input
 * into `prefs`, so it's fixed to use the same allowlisted, parameterized
 * upsert as the reachable route rather than left as a landmine.
 */
const NOTIFICATION_PREF_KEYS = [
  "push_enabled", "match_results", "rank_changes", "threat_alerts",
  "coach_tips", "announcements", "private_mode",
] as const;

type NotificationPreferenceUpdate =
  Partial<Record<(typeof NOTIFICATION_PREF_KEYS)[number], boolean>> &
  { daily_push_limit?: number };

export async function updateNotificationPreferences(
  playerId: number,
  prefs: NotificationPreferenceUpdate
): Promise<void> {
  const p = prefs;
  await db.execute(sql`
    INSERT INTO notification_preferences (player_id, push_enabled, match_results, rank_changes, threat_alerts, coach_tips, announcements, private_mode, daily_push_limit)
    VALUES (
      ${playerId},
      ${p.push_enabled ?? true}, ${p.match_results ?? true}, ${p.rank_changes ?? true}, ${p.threat_alerts ?? true},
      ${p.coach_tips ?? true}, ${p.announcements ?? true}, ${p.private_mode ?? false}, ${p.daily_push_limit ?? 0}
    )
    ON CONFLICT (player_id) DO UPDATE SET
      push_enabled  = COALESCE(${p.push_enabled ?? null}, notification_preferences.push_enabled),
      match_results = COALESCE(${p.match_results ?? null}, notification_preferences.match_results),
      rank_changes  = COALESCE(${p.rank_changes ?? null}, notification_preferences.rank_changes),
      threat_alerts = COALESCE(${p.threat_alerts ?? null}, notification_preferences.threat_alerts),
      coach_tips    = COALESCE(${p.coach_tips ?? null}, notification_preferences.coach_tips),
      announcements = COALESCE(${p.announcements ?? null}, notification_preferences.announcements),
      private_mode  = COALESCE(${p.private_mode ?? null}, notification_preferences.private_mode),
      daily_push_limit = COALESCE(${p.daily_push_limit ?? null}, notification_preferences.daily_push_limit),
      updated_at    = NOW()
  `);
}

/**
 * Subscribe to push notifications
 */
export async function subscribeToPush(
  playerId: number,
  subscription: PushSubscription
): Promise<void> {
  try {
    await db.execute(sql`
      INSERT INTO push_subscriptions (player_id, endpoint, auth, p256dh)
      VALUES (${playerId}, ${subscription.endpoint}, ${subscription.keys.auth}, ${subscription.keys.p256dh})
      ON CONFLICT (endpoint) DO UPDATE SET
        player_id = ${playerId},
        auth = ${subscription.keys.auth},
        p256dh = ${subscription.keys.p256dh}
    `);

    logger.info(`Player ${playerId} subscribed to push notifications`);
  } catch (err) {
    logger.error({ err }, "Failed to subscribe to push notifications");
    throw err;
  }
}

/**
 * Get notification analytics
 */
export async function getNotificationAnalytics(): Promise<any> {
  // NULLIF guards against a division-by-zero Postgres error when nothing's
  // been sent in the last 30 days (COUNT(*) = 0) — this was throwing and
  // taking down the whole /admin/notifications/analytics request with it.
  const { rows: [stats] } = await db.execute(sql`
    SELECT
      COUNT(*) as total_sent,
      COUNT(opened_at) as total_opened,
      ROUND(COUNT(opened_at)::numeric / NULLIF(COUNT(*), 0)::numeric * 100, 2) as open_rate,
      COUNT(clicked_at) as total_clicked,
      ROUND(COUNT(clicked_at)::numeric / NULLIF(COUNT(*), 0)::numeric * 100, 2) as click_rate
    FROM notification_analytics
    WHERE sent_at > NOW() - INTERVAL '30 days'
  `);

  return stats;
}

/**
 * Send match result notification to winner and loser
 */
export async function sendMatchResultNotification(
  winnerId: number,
  loserId: number,
  winnerName: string,
  loserName: string,
  stake: number,
  eloChange: number,
  sourceKey?: string,
): Promise<void> {
  return sendParticipantResultNotifications("singles", winnerName, loserName, [winnerId], [loserId], stake, eloChange, sourceKey);
}

async function sendParticipantResultNotifications(
  format: MatchResultFormat,
  winnerLabel: string,
  loserLabel: string,
  winnerPlayerIds: number[],
  loserPlayerIds: number[],
  stake: number,
  eloChange?: number,
  sourceKey?: string,
): Promise<void> {
  try {
    const rows = buildMatchResultNotifications({ format, winnerLabel, loserLabel, winnerPlayerIds, loserPlayerIds, stake, eloChange });
    await Promise.all(rows.map(row => createNotification({
      ...row,
      type: "match_result",
      dedupeKey: sourceKey ? `${sourceKey}:participant:${row.playerId}:${row.data.result}` : undefined,
    })));
  } catch (err) {
    logger.error({ err, format }, "Failed to queue participant match result notifications");
  }
}

/**
 * Send match result notifications for a Doubles Event match to every player
 * on both teams (2 or 3 a side). Doubles never had any push/notification
 * integration at all — only singles (routes/matches.ts) did — so results
 * here were invisible to anyone not actively watching the standings page.
 * Reuses the "match_result" type so it's governed by the same
 * match-results preference toggle players already have.
 */
export async function sendDoublesMatchResultNotification(
  winnerTeamName: string,
  loserTeamName: string,
  winnerPlayerIds: number[],
  loserPlayerIds: number[],
  stake: number,
  eloChange: number,
  sourceKey?: string,
): Promise<void> {
  return sendParticipantResultNotifications("doubles", winnerTeamName, loserTeamName, winnerPlayerIds, loserPlayerIds, stake, eloChange, sourceKey);
}

/**
 * Send match result notifications for a Team Match (team_501) to every
 * player on both sides (up to 6 a side). Team Matches had rank-change
 * alerts (sendRankChangeNotifications, wired in routes/team-matches.ts) but
 * — unlike Singles, Doubles and Shift Wars — no actual win/loss
 * notification: a player only found out their team match result happened
 * at all if their leaderboard position happened to move because of it.
 * Reuses "match_result" like every other game mode, so it's covered by the
 * same Match Results preference toggle players already have — no new
 * toggle needed for players to control this.
 */
export async function sendTeamMatchResultNotification(
  winnerTeamName: string,
  loserTeamName: string,
  winnerPlayerIds: number[],
  loserPlayerIds: number[],
  stake: number,
  eloChange: number,
  sourceKey?: string,
): Promise<void> {
  return sendParticipantResultNotifications("team", winnerTeamName, loserTeamName, winnerPlayerIds, loserPlayerIds, stake, eloChange, sourceKey);
}

/**
 * Send match result notifications for a Shift Wars match to every player on
 * both department rosters. Shift Wars is points-only (no ELO ladder — see
 * routes/shift-wars.ts) and had no notification integration at all.
 */
export async function sendShiftWarsMatchResultNotification(
  winnerTeamName: string,
  loserTeamName: string,
  winnerPlayerIds: number[],
  loserPlayerIds: number[],
  stake: number,
  sourceKey?: string,
): Promise<void> {
  return sendParticipantResultNotifications("shift_wars", winnerTeamName, loserTeamName, winnerPlayerIds, loserPlayerIds, stake, undefined, sourceKey);
}

/**
 * Ping every other opted-in, active player when a match finishes anywhere
 * in the league — not just the players/teams who were actually in it.
 * Reuses the "match_result" type and createNotification's existing
 * per-player preference + batching/quiet-hours checks, so turning off
 * "Match Results" in your own settings opts you out of both your own
 * match alerts and everyone else's, the same as before this existed.
 */
export async function sendMatchResultBroadcast(
  excludePlayerIds: number[],
  title: string,
  body: string,
  data?: Record<string, any>,
  sourceKey?: string,
): Promise<void> {
  try {
    const rest = await db.execute(sql`
      SELECT id FROM players
      WHERE is_active = true
        AND id <> ALL(ARRAY[${sql.join(excludePlayerIds.map(id => sql`${id}`), sql`, `)}]::int[])
    `);
    await Promise.all((rest.rows as any[]).map(p =>
      createNotification({
        playerId: p.id,
        type: "match_result",
        title,
        body,
        data: { ...data, broadcast: true },
        dedupeKey: sourceKey ? `${sourceKey}:broadcast:${p.id}` : undefined,
      }),
    ));
  } catch (err) {
    logger.error({ err }, "Failed to send match result broadcast");
  }
}

/**
 * Send rank change notifications to affected players
 */
/**
 * Send rank change notifications. table: for team events, whose rank it is and which table
 * ("Your department" / "Shift Wars"); singles leaves it out ("You climbed to #3").
 */
export async function sendRankChangeNotifications(
  affectedPlayers: Array<{ id: number; name: string; newRank: number; oldRank: number }>,
  table?: { who: string; where: string },
): Promise<void> {
  try {
    for (const player of affectedPlayers) {
      const rankChange = player.oldRank - player.newRank; // positive = moved up, negative = moved down
      const text = rankChangeText(player.oldRank, player.newRank, table);

      await createNotification({
        playerId: player.id,
        type: "rank_change",
        title: text.title,
        body: text.body,
        data: {
          newRank: player.newRank,
          oldRank: player.oldRank,
          rankChange,
        },
      });
    }
  } catch (err) {
    logger.error({ err }, "Failed to send rank change notifications");
  }
}

/** Tell players the winner of a match just climbed past them in the table (not the two who played). */
export async function sendOvertakenNotifications(matchId: number, passerName: string, passed: Array<{ id: number; newRank: number }>): Promise<void> {
  try {
    for (const p of passed) {
      await createNotification({ playerId: p.id, type: "rank_change", title: "⚔️ Overtaken",
        body: `${passerName} just passed you in the table. You're now #${p.newRank}.`,
        data: { kind: "overtaken", newRank: p.newRank, url: "/leaderboard" }, dedupeKey: `overtaken:${matchId}:${p.id}` });
    }
  } catch (err) {
    logger.error({ err }, "Failed to send overtaken notifications");
  }
}

/**
 * Send threat alert if someone gets close to a player's rank
 */
export async function sendThreatAlertNotifications(
  threatData: Array<{ playerId: number; playerName: string; threatenerId: number; threateningPlayerName: string; pointGap: number }>
): Promise<void> {
  try {
    for (const threat of threatData) {
      if (threat.pointGap < 15 && threat.pointGap > 0) {
        await createNotification({
          playerId: threat.playerId,
          type: "threat_alert",
          title: `⚠️ Getting Close`,
          body: `${threat.threateningPlayerName} is ${threat.pointGap}pts away`,
          data: {
            threatSource: threat.threateningPlayerName,
            pointGap: threat.pointGap,
          },
        });
      }
    }
  } catch (err) {
    logger.error({ err }, "Failed to send threat alert notifications");
  }
}

/**
 * Create and send an admin announcement to selected players.
 *
 * `adminId` is nullable — see the ALTER in relax_admin_announcements_admin_id.ts
 * for why: admin access here is PIN-only (requireAdminSession), never tied to
 * a specific player record, so there is no real "admin player id" to pass.
 * The caller used to hardcode a guessed player id, which threw a foreign-key
 * violation on every single call whenever that id didn't exist in `players`
 * — the entire announcement feature failed before a single notification row
 * was ever written, since this INSERT runs first. `admin_id` is write-only
 * attribution metadata (nothing reads it back — no admin UI displays "sent
 * by X"), so null is a correct, safe value, not a workaround.
 */
export async function createAnnouncement(
  adminId: number | null,
  title: string,
  body: string,
  targetPlayers?: number[] | null,
  critical: boolean = false
): Promise<number> {
  const { rows: [announcement] } = await db.execute(sql`
    INSERT INTO admin_announcements (admin_id, title, body, target_players, critical)
    VALUES (${adminId}, ${title}, ${body}, ${targetPlayers ? JSON.stringify({ player_ids: targetPlayers }) : null}, ${critical})
    RETURNING id
  `);

  const announcementId = (announcement as any).id;

  // Determine who to send to
  let playerIds: number[];
  if (targetPlayers) {
    playerIds = targetPlayers;
  } else {
    // Send to all active players
    const players = await db.execute(sql`
      SELECT id FROM players WHERE is_active = true
    `);
    playerIds = (players.rows as any[]).map(p => p.id);
  }

  // Send to each player — one bad row (e.g. a stale player id) used to abort
  // the whole loop via an uncaught throw, silently dropping every
  // notification after it and leaving `sent` stuck at false with no record
  // of how far it got. Isolate each player so one failure doesn't take the
  // rest of the list down with it.
  let failures = 0;
  for (const playerId of playerIds) {
    try {
      await createNotification({
        playerId,
        type: "announcement",
        title,
        body,
        data: { announcementId },
        critical,
      });
    } catch (err) {
      failures++;
      logger.error({ err, playerId, announcementId }, "Failed to notify one player for announcement");
    }
  }
  if (failures > 0) {
    logger.warn({ announcementId, failures, total: playerIds.length }, "Announcement had per-player failures");
  }

  // Mark as sent
  await db.execute(sql`
    UPDATE admin_announcements
    SET sent = true, sent_at = NOW()
    WHERE id = ${announcementId}
  `);

  return announcementId;
}
