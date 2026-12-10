import { resolveBaseUrl } from "@/lib/api/baseUrl";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

/**
 * Single source of truth for "what plan is this user on?" — and, through
 * `getActiveSubscription`, for "which Stripe subscription do we bill?".
 *
 * Entitlement and metering resolve through the same query on purpose: a user
 * is metered if and only if they are on the paid plan. Before this, metering
 * read the user's subscription row regardless of status, so a canceled user
 * still posted meter events to a dead subscription, and a user with two rows
 * (canceled, then resubscribed) made `.maybeSingle()` error — reading as
 * unsubscribed AND going unbilled.
 *
 * Plans:
 * - `paid`: an `active`, `trialing` or `past_due` subscription. `past_due`
 *   stays paid while Stripe retries the card; when Stripe gives up it cancels
 *   the subscription and the user falls to `free`.
 * - `comp`: a `plan_overrides` row — admin-created accounts.
 *   Unlimited, never metered.
 * - `free`: everyone else, including canceled subscribers. Capped per calendar
 *   month (UTC) by counting their own `usage_logs` rows, which `reportUsage`
 *   writes for every user whether or not Stripe is billed.
 *
 * Access is per user. Org membership scopes keys and members, not entitlement.
 */

export type Plan = "paid" | "comp" | "free";

/** Stripe statuses that count as a live, billable subscription. */
export const PAID_STATUSES = ["active", "trialing", "past_due"] as const;

export type ActiveSubscription = {
  status: string;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  metered_item_id: string | null;
};

export type Entitlement = {
  plan: Plan;
  subscription: ActiveSubscription | null;
  /**
   * True when a lookup failed and the plan could not be determined. The plan
   * is then reported as `comp` (unlimited, unmetered) so the gates fail OPEN —
   * a Postgres hiccup must not cap a paying clinician. Routes that move money
   * (upgrade) must check this and refuse rather than act on a guess.
   */
  degraded?: boolean;
};

type Lookup<T> = { value: T; failed: boolean };

async function lookupActiveSubscription(
  userId: string,
): Promise<Lookup<ActiveSubscription | null>> {
  const { data, error } = await supabaseAdmin
    .from("subscriptions")
    .select(
      "status, stripe_customer_id, stripe_subscription_id, metered_item_id",
    )
    .eq("user_id", userId)
    .in("status", [...PAID_STATUSES])
    .order("current_period_end", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error(
      `[entitlement] subscription lookup failed for ${userId}:`,
      error.message,
    );
  }
  return {
    value: (data as ActiveSubscription | null) ?? null,
    failed: Boolean(error),
  };
}

/**
 * The user's live subscription, or null. Filters on status and takes the
 * latest period, so a history of canceled rows can never shadow the live one.
 * A failed lookup reads as null (not metered) and is logged.
 */
export async function getActiveSubscription(
  userId: string,
): Promise<ActiveSubscription | null> {
  return (await lookupActiveSubscription(userId)).value;
}

async function lookupCompOverride(userId: string): Promise<Lookup<boolean>> {
  const { data, error } = await supabaseAdmin
    .from("plan_overrides")
    .select("plan")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    console.error(
      `[entitlement] plan override lookup failed for ${userId}:`,
      error.message,
    );
  }
  return {
    value: (data as { plan?: string | null } | null)?.plan === "comp",
    failed: Boolean(error),
  };
}

export async function getEntitlement(userId: string): Promise<Entitlement> {
  const [subscription, comp] = await Promise.all([
    lookupActiveSubscription(userId),
    lookupCompOverride(userId),
  ]);
  if (subscription.value) {
    return { plan: "paid", subscription: subscription.value };
  }
  if (comp.value) return { plan: "comp", subscription: null };
  // Neither lookup found anything. If either one failed we cannot tell a free
  // user from a paying or comped one: fail open rather than cap them.
  if (subscription.failed || comp.failed) {
    return { plan: "comp", subscription: null, degraded: true };
  }
  return { plan: "free", subscription: null };
}

/* ------------------------------------------------------------------ */
/* Free-tier quota                                                     */
/* ------------------------------------------------------------------ */

export type QuotaKind = "screening" | "lookup";

/**
 * Which `usage_logs.usage_type`s each quota counts. A screening is one
 * `orchestrator` run, whatever surface started it (web, /v1/agents, MCP).
 * `note_extract` is deliberately not counted: it is always followed by the
 * screening it feeds, and has its own daily cap.
 */
export const QUOTA_USAGE_TYPES: Record<QuotaKind, readonly string[]> = {
  screening: ["orchestrator"],
  lookup: ["chat", "mcp_tool", "mcp_extract", "mcp_resource"],
};

const DEFAULT_LIMITS: Record<QuotaKind, number> = {
  screening: 10,
  lookup: 100,
};
const LIMIT_ENV: Record<QuotaKind, string> = {
  screening: "FREE_SCREENINGS_PER_MONTH",
  lookup: "FREE_LOOKUPS_PER_MONTH",
};

export function freeLimit(kind: QuotaKind): number {
  const raw = process.env[LIMIT_ENV[kind]];
  const n = raw === undefined || raw === "" ? NaN : Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_LIMITS[kind];
}

export function monthWindow(now: Date = new Date()): {
  start: Date;
  resetsAt: Date;
} {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const resetsAt = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
  );
  return { start, resetsAt };
}

export type QuotaResult = {
  allowed: boolean;
  plan: Plan;
  /** null for unlimited plans. */
  used: number | null;
  limit: number | null;
  resetsAt: string | null;
};

export async function countUsageThisMonth(
  userId: string,
  kind: QuotaKind,
  now: Date = new Date(),
): Promise<number | null> {
  const { start } = monthWindow(now);
  const { count, error } = await supabaseAdmin
    .from("usage_logs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .in("usage_type", [...QUOTA_USAGE_TYPES[kind]])
    .gte("created_at", start.toISOString());
  if (error) return null;
  return count ?? 0;
}

/**
 * May this user spend one more unit of `kind`? Pass a plan you already
 * resolved to skip the entitlement lookup.
 *
 * Fails OPEN on a database error, matching the existing per-day caps: a
 * Postgres hiccup must not lock clinicians out of a healthcare workflow, and
 * the Upstash limiter still bounds the cost.
 *
 * The count is of completed, metered runs, so N runs started at the same moment
 * can each pass; the overshoot is bounded by concurrency and the rate limiter.
 */
export async function checkQuota(
  userId: string,
  kind: QuotaKind,
  plan?: Plan,
  now: Date = new Date(),
): Promise<QuotaResult> {
  const resolved = plan ?? (await getEntitlement(userId)).plan;
  if (resolved !== "free") {
    return {
      allowed: true,
      plan: resolved,
      used: null,
      limit: null,
      resetsAt: null,
    };
  }

  const limit = freeLimit(kind);
  const resetsAt = monthWindow(now).resetsAt.toISOString();
  const used = await countUsageThisMonth(userId, kind, now);
  if (used === null) {
    console.error(
      `[quota] usage count failed for ${userId} (${kind}); failing open`,
    );
    return { allowed: true, plan: resolved, used: null, limit, resetsAt };
  }
  return { allowed: used < limit, plan: resolved, used, limit, resetsAt };
}

export type EntitlementSummary = {
  plan: Plan;
  /** Present for the free plan only. */
  quotas?: Record<QuotaKind, { used: number | null; limit: number }>;
  resetsAt?: string;
};

/** What the UI shows: the plan and, for free users, usage against each cap. */
export async function describeEntitlement(
  userId: string,
  plan: Plan,
  now: Date = new Date(),
): Promise<EntitlementSummary> {
  if (plan !== "free") return { plan };
  const [screening, lookup] = await Promise.all([
    countUsageThisMonth(userId, "screening", now),
    countUsageThisMonth(userId, "lookup", now),
  ]);
  return {
    plan,
    quotas: {
      screening: { used: screening, limit: freeLimit("screening") },
      lookup: { used: lookup, limit: freeLimit("lookup") },
    },
    resetsAt: monthWindow(now).resetsAt.toISOString(),
  };
}

/** Where a capped user goes to upgrade. */
export function upgradeUrl(): string {
  return `${resolveBaseUrl()}/agents/org?upgrade=1`;
}

/** Human message shared by every surface that refuses a capped call. */
export function quotaExceededMessage(kind: QuotaKind, q: QuotaResult): string {
  const what = kind === "screening" ? "screenings" : "lookups";
  return `Free plan limit reached: ${q.used ?? q.limit}/${q.limit} ${what} this month. Upgrade at ${upgradeUrl()} or wait until ${q.resetsAt}.`;
}
