import { waitUntil } from "@vercel/functions";

import type { QuotaKind } from "@/lib/billing/entitlement";

import type { McpAuthContext } from "./auth";

/**
 * Everything a tool handler needs about the caller, built once per request by
 * the route and closed over by the registered handlers.
 *
 * `meter` is fire-and-forget on purpose: metering must never add latency to a
 * tool call, and a Stripe or Postgres hiccup must never fail a call the caller
 * already paid for in compute.
 */
export type McpCallContext = {
  auth: McpAuthContext;
  meter: (usageType: string) => void;
  /**
   * Free-plan gate for one call. Resolves to null when the call may proceed,
   * or to a message for a tool error when this month's quota is spent. Checked
   * per call rather than at the route so `tools/list`, `whoami` and `usage`
   * keep working for a capped user.
   */
  quota: (
    kind: QuotaKind,
    /** For a screening: the request's messages, so a follow-up passes free. */
    messages?: readonly unknown[],
  ) => Promise<string | null>;
};

/** Usage types billed by this surface. Keep in sync with `usage.repo`'s `mcp` bucket. */
export const MCP_USAGE_TYPES = ["mcp_tool", "mcp_extract", "mcp_resource"] as const;

export function buildCallContext(auth: McpAuthContext): McpCallContext {
  return {
    auth,
    meter: (usageType: string) => {
      // Lazy: `lib/usage` reaches `lib/supabaseAdmin`, which throws at import
      // time without a service-role key, and this module is built on every
      // request including `initialize` and `tools/list`.
      waitUntil(
        import("@/lib/usage")
          .then(({ reportUsage }) =>
            reportUsage({
              userId: auth.createdBy,
              orgId: auth.orgId,
              apiKeyId: auth.apiKeyId ?? undefined,
              source: "api",
              usageType,
              environment: auth.environment,
            }),
          )
          .catch(() => undefined),
      );
    },
    quota: async (kind: QuotaKind, messages?: readonly unknown[]) => {
      // Paid and comp callers never touch the database here.
      if (auth.plan && auth.plan !== "free") return null;
      // Lazy for the same reason as `meter`: entitlement reaches supabaseAdmin.
      const { checkQuota, checkScreeningQuota, quotaExceededMessage } =
        await import("@/lib/billing/entitlement");
      const q =
        kind === "screening" && messages
          ? await checkScreeningQuota(auth.createdBy, messages, auth.plan)
          : await checkQuota(auth.createdBy, kind, auth.plan);
      return q.allowed ? null : quotaExceededMessage(kind, q);
    },
  };
}
