import { apiError, quotaExceededResponse } from "@/lib/api/publicApi";
import {
  consumeQuery,
  getEntitlement,
  quotaExceededMessage,
  upgradeUrl,
  type Plan,
} from "@/lib/billing/entitlement";

/**
 * Rate-limit tier for a caller. Free users get the `free` tier whatever their
 * key says (and OAuth callers, whose tier is hardcoded `standard`); paid and
 * comp users keep the key's tier.
 */
export function effectiveTier(plan: Plan, tier: string): string {
  return plan === "free" ? "free" : tier;
}

export type PlanGateResult =
  | { ok: true; plan: Plan; tier: string }
  | { ok: false; response: Response };

/**
 * The PLAN stage of every public route (auth → scope → PLAN → rate limit).
 *
 * This step never spends quota. REST gates run after validation and replay
 * detection. MCP gates run per query so discovery and account tools stay usable.
 */
export async function planGate(
  userId: string,
  tier: string,
): Promise<PlanGateResult> {
  const { plan, degraded } = await getEntitlement(userId);
  if (degraded) {
    return {
      ok: false,
      response: apiError(
        "quota_unavailable",
        "Unable to verify your plan. Please try again later.",
        503,
      ),
    };
  }
  return { ok: true, plan, tier: effectiveTier(plan, tier) };
}

/**
 * The quota half of `planGate`, for a plan already resolved. Returns the 402
 * to send, or null to proceed. Routes with idempotency call this AFTER the
 * replay lookup, so the retry of a run that spent the last unit gets its
 * stored result instead of a 402.
 */
export async function quotaGate(
  userId: string,
  plan: Plan,
): Promise<Response | null> {
  if (plan !== "free") return null;
  const q = await consumeQuery(userId, plan);
  if (q.allowed) return null;
  if (q.unavailable)
    return apiError("quota_unavailable", quotaExceededMessage(q), 503);
  return quotaExceededResponse(quotaExceededMessage(q), q, upgradeUrl());
}
