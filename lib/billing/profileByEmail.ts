import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Finds the `profiles` row for an email, matching the whole address exactly
 * apart from letter case.
 *
 * The Stripe webhook used `.ilike("email", email)` for this, which treats the
 * email as a LIKE pattern: `_` matches any one character and `%` any run, and
 * PostgREST also turns `*` into `%`. All three are legal in an email address
 * and the address comes from whoever filled in Stripe Checkout, so a buyer
 * paying as `j_hn@example.com` would be matched to `john@example.com` and have
 * their Stripe customer and subscription written onto that account.
 *
 * `_`, `%` and `\` are escaped so the pattern is literal. `*` cannot be
 * escaped through PostgREST, so an email containing one skips this lookup
 * (the caller falls back to an exact scan of auth users). Every row returned
 * is compared again here, and more than one match is treated as no match
 * rather than guessed at.
 */
export async function findProfileIdByEmail(
  supabase: Pick<SupabaseClient, "from">,
  email: string,
): Promise<string | null> {
  const wanted = normalizeEmail(email);
  if (!wanted || wanted.includes("*")) return null;

  const { data, error } = await supabase
    .from("profiles")
    .select("id, email")
    .ilike("email", escapeLikePattern(wanted))
    .limit(MAX_CANDIDATES);
  if (error) throw error;

  const matches = (data ?? []).filter(
    (row: { id?: unknown; email?: unknown }) =>
      typeof row.id === "string" &&
      typeof row.email === "string" &&
      normalizeEmail(row.email) === wanted,
  );
  return matches.length === 1 ? (matches[0].id as string) : null;
}

// Rows that differ only in case are possible (the column is plain text), so
// fetch a few rather than one and refuse to choose between them.
const MAX_CANDIDATES = 5;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Escape LIKE metacharacters so the value matches only itself. */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}
