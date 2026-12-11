import type { SupabaseClient, User } from "@supabase/supabase-js";

/**
 * Binds an auth user to the Stripe Checkout Session that created it.
 *
 * Stripe Checkout never verifies the email a buyer types, so "this session is
 * paid and its email matches" proves only that *someone* paid with that
 * address. `/api/stripe/setup-password` sets a password through the admin API,
 * so it must not act on an account that existed before the checkout: that
 * would let anyone who pays with a victim's email take the victim's account
 * over. The webhook writes this key into `app_metadata` (which users cannot
 * edit) only when it creates the user itself, and setup-password clears it
 * once the password is set, so a leaked `session_id` link cannot be replayed.
 */
export const CHECKOUT_SESSION_METADATA_KEY = "stripe_checkout_session_id";

/** `app_metadata` for a user the checkout webhook is about to create. */
export function checkoutAppMetadata(
  checkoutSessionId: string,
): Record<string, string> {
  return { [CHECKOUT_SESSION_METADATA_KEY]: checkoutSessionId };
}

/** True only if `user` was created by the webhook for this exact session. */
export function wasCreatedByCheckout(
  user: Pick<User, "app_metadata">,
  checkoutSessionId: string,
): boolean {
  const stored = user.app_metadata?.[CHECKOUT_SESSION_METADATA_KEY];
  return (
    typeof stored === "string" &&
    stored.length > 0 &&
    stored === checkoutSessionId
  );
}

type AdminAuth = Pick<SupabaseClient["auth"]["admin"], "listUsers">;

/**
 * Find an auth user by email, case-insensitively, across every page.
 *
 * GoTrue has no admin lookup by email, and `listUsers()` with no arguments
 * returns only the first page (50 users), so a bare call silently misses
 * everyone past it. `maxPages` bounds the scan; the default covers 50,000
 * users.
 */
export async function findAuthUserByEmail(
  admin: AdminAuth,
  email: string,
  {
    perPage = 1000,
    maxPages = 50,
  }: { perPage?: number; maxPages?: number } = {},
): Promise<User | null> {
  const target = email.trim().toLowerCase();
  if (!target) return null;

  for (let page = 1; page <= maxPages; page++) {
    const { data, error } = await admin.listUsers({ page, perPage });
    if (error) throw error;

    const users = data?.users ?? [];
    const hit = users.find((u) => (u.email ?? "").toLowerCase() === target);
    if (hit) return hit;
    if (users.length < perPage) return null;
  }

  return null;
}
