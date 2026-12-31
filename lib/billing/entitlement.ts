import { createHash } from "crypto";

import { resolveBaseUrl } from "@/lib/api/baseUrl";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

import { FREE_MONTHS, FREE_QUERIES } from "./freeLimits";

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
 * - `free`: everyone else, including canceled subscribers. The original signup
 *   timestamp anchors both monthly periods, even if the plan changes.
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
   * is then reported as `comp` (unlimited, unmetered) for legacy callers.
   * Query gates and upgrades must reject a degraded result.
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
  // user from a paying or comped one: mark this as degraded.
  if (subscription.failed || comp.failed) {
    return { plan: "comp", subscription: null, degraded: true };
  }
  return { plan: "free", subscription: null };
}

// Kept for historical usage metadata only. Every follow-up now spends one query.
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

type ChatMessageLike = { role?: unknown; content?: unknown; parts?: unknown };

function messageText(m: ChatMessageLike): string {
  if (typeof m.content === "string") return m.content;
  const parts = Array.isArray(m.parts)
    ? m.parts
    : Array.isArray(m.content)
      ? m.content
      : [];
  return parts
    .map((p) =>
      p && typeof p === "object" && (p as { type?: unknown }).type === "text"
        ? String((p as { text?: unknown }).text ?? "")
        : "",
    )
    .join("");
}

/**
 * Stable id for a conversation: a hash of its first user message, salted with
 * the user id. Only the digest is stored, never the text. Null when there is
 * no user text to key on.
 */
export function conversationKey(
  userId: string,
  messages: readonly unknown[],
): string | null {
  const first = (messages as ChatMessageLike[]).find(
    (m) => m && m.role === "user",
  );
  const text = first ? messageText(first).trim() : "";
  if (!text) return null;
  return createHash("sha256")
    .update(`${userId}\u0000${text}`)
    .digest("hex")
    .slice(0, 32);
}

async function countConversationRuns(
  userId: string,
  conversation: string,
  now: Date,
): Promise<number | null> {
  const { count, error } = await supabaseAdmin
    .from("usage_logs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("usage_type", "orchestrator")
    .eq("metadata->>conversation", conversation)
    .gte("created_at", monthWindow(now).start.toISOString());
  if (error) return null;
  return count ?? 0;
}

export type RunClass = { conversation: string | null; followup: boolean };

/**
 * Tag subsequent turns in the same conversation for usage reporting.
 */
export async function classifyRun(
  userId: string,
  messages: readonly unknown[],
  now: Date = new Date(),
): Promise<RunClass> {
  const conversation = conversationKey(userId, messages);
  const hasReply = (messages as ChatMessageLike[]).some(
    (m) => m && m.role === "assistant",
  );
  if (!conversation || !hasReply) return { conversation, followup: false };
  const prior = await countConversationRuns(userId, conversation, now);
  return {
    conversation,
    followup: prior !== null && prior >= 1,
  };
}

export type QuotaKind = "screening" | "lookup";

export type QuotaResult = {
  allowed: boolean;
  used: number | null;
  limit: number | null;
  resetsAt: string | null;
  expiresAt?: string;
  expired?: boolean;
  unavailable?: boolean;
};

const unavailable: QuotaResult = {
  allowed: false,
  used: null,
  limit: null,
  resetsAt: null,
  unavailable: true,
};

async function freeQuota(
  userId: string,
  consume: boolean,
): Promise<QuotaResult> {
  try {
    const { data, error } = await supabaseAdmin.rpc("free_query_quota", {
      p_user_id: userId,
      p_consume: consume,
    });
    if (
      error ||
      typeof data?.allowed !== "boolean" ||
      typeof data.expired !== "boolean" ||
      typeof data.expiresAt !== "string"
    ) {
      console.error("[quota] Could not verify free allowance", error?.code);
      return unavailable;
    }
    return {
      allowed: data.allowed && !data.expired,
      used: data.used,
      limit: FREE_QUERIES,
      resetsAt: data.resetsAt,
      expiresAt: data.expiresAt,
      expired: data.expired,
    };
  } catch {
    console.error("[quota] Could not reach the free allowance service");
    return unavailable;
  }
}

/** Reserve exactly one query after validation and replay checks, before execution. */
export async function consumeQuery(
  userId: string,
  plan?: Plan,
): Promise<QuotaResult> {
  if (!plan) {
    const entitlement = await getEntitlement(userId);
    if (entitlement.degraded) return unavailable;
    plan = entitlement.plan;
  }
  if (plan !== "free") {
    return { allowed: true, used: null, limit: null, resetsAt: null };
  }
  return freeQuota(userId, true);
}

export type EntitlementSummary = {
  plan: Plan;
  quotas?: Record<QuotaKind, { used: number | null; limit: number }>;
  resetsAt?: string | null;
  expiresAt?: string;
  expired?: boolean;
  unavailable?: boolean;
};

export async function describeEntitlement(
  userId: string,
  plan: Plan,
): Promise<EntitlementSummary> {
  if (plan !== "free") return { plan };
  const q = await freeQuota(userId, false);
  if (q.unavailable) return { plan, unavailable: true };
  const shared = { used: q.used, limit: FREE_QUERIES };
  return {
    plan,
    // Both legacy counters reflect the same pool for existing clients.
    quotas: { screening: shared, lookup: shared },
    resetsAt: q.resetsAt,
    expiresAt: q.expiresAt,
    expired: q.expired,
  };
}

/** Where a capped user goes to upgrade. */
export function upgradeUrl(): string {
  return `${resolveBaseUrl()}/agents/org?upgrade=1`;
}

export function quotaExceededMessage(q: QuotaResult): string {
  if (q.unavailable)
    return "Unable to verify your allowance. Please try again later.";
  if (q.expired)
    return `Your ${FREE_MONTHS}-month free plan has ended. Upgrade at ${upgradeUrl()}.`;
  const reset = q.resetsAt
    ? ` Your allowance resets on ${q.resetsAt}.`
    : " This is your final free month.";
  return `Free plan limit reached. You have used ${q.limit} queries this month.${reset} Upgrade at ${upgradeUrl()}.`;
}
