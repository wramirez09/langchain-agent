/**
 * Free-plan allowances, read from the environment.
 *
 * Pure on purpose: `entitlement.ts` imports `lib/supabaseAdmin`, which throws
 * at import time without `SUPABASE_SERVICE_ROLE_KEY`. The public landing page
 * shows these numbers and must not pull the admin client in to do it, so
 * they live here and `entitlement.ts` re-exports them.
 */

export type QuotaKind = "screening" | "lookup";

const DEFAULT_LIMITS: Record<QuotaKind, number> = {
  screening: 10,
  lookup: 100,
};
const LIMIT_ENV: Record<QuotaKind, string> = {
  screening: "FREE_SCREENINGS_PER_MONTH",
  lookup: "FREE_LOOKUPS_PER_MONTH",
};

const DEFAULT_FOLLOWUPS_PER_SCREENING = 20;

/** A non-negative integer from the env var, or `fallback` if unset/invalid. */
function envCount(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw === undefined || raw === "" ? NaN : Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

/** Monthly free-plan allowance for `kind`. */
export function freeLimit(kind: QuotaKind): number {
  return envCount(LIMIT_ENV[kind], DEFAULT_LIMITS[kind]);
}

/** Follow-up turns per conversation before a run counts as a new screening. */
export function followupLimit(): number {
  return envCount(
    "FREE_FOLLOWUPS_PER_SCREENING",
    DEFAULT_FOLLOWUPS_PER_SCREENING,
  );
}
