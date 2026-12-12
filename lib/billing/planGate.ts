import { quotaExceededResponse } from "@/lib/api/publicApi";
import {
  checkQuota,
  checkScreeningQuota,
  getEntitlement,
  quotaExceededMessage,
  upgradeUrl,
  type Plan,
  type QuotaKind,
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
 * Every signed-up user may call the API; free users are capped per month. Pass
 * `kind: null` to resolve the plan without spending quota — the MCP route does
 * that and checks quota per tool call instead, so `tools/list`, `whoami` and
 * `usage` keep working for a capped user.
 */
export async function planGate(
  userId: string,
  kind: QuotaKind | null,
  tier: string,
): Promise<PlanGateResult> {
  const { plan } = await getEntitlement(userId);
  if (kind) {
    const denied = await quotaGate(userId, kind, plan);
    if (denied) return { ok: false, response: denied };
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
  kind: QuotaKind,
  plan: Plan,
  /** For a screening: the request's messages, so a follow-up passes free. */
  messages?: readonly unknown[],
): Promise<Response | null> {
  if (plan !== "free") return null;
  const q =
    kind === "screening" && messages
      ? await checkScreeningQuota(userId, messages, plan)
      : await checkQuota(userId, kind, plan);
  if (q.allowed) return null;
  return quotaExceededResponse(quotaExceededMessage(kind, q), q, upgradeUrl());
}
