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
 *
 * The tag alone is not enough, because it outlives a buyer who never finishes
 * setup-password (gave up on the 404, or set a password via forgot-password).
 * `checkoutSetupEligibility` also refuses once the account has been signed in
 * to, or once it is older than `CHECKOUT_SETUP_MAX_AGE_MS`.
 */
export const CHECKOUT_SESSION_METADATA_KEY = "stripe_checkout_session_id";

/**
 * Stripe customer metadata key set by `create-checkout-session`. It marks a
 * customer as created by the public signup checkout, so the webhook can tell
 * one from a customer made by hand in the Stripe Dashboard even when it
 * cannot find the Checkout Session itself.
 */
export const SIGNUP_CHECKOUT_CUSTOMER_KEY = "signup_checkout";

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

/**
 * How long after the webhook creates the account its checkout link may still
 * set the password. Measured from the account's `created_at` (the webhook runs
 * right after payment), not the session's `created`, which can precede payment
 * by up to a day.
 */
export const CHECKOUT_SETUP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type CheckoutSetupEligibility =
  | "ok"
  | "not_checkout_account"
  | "already_signed_in"
  | "expired";

/** Whether setup-password may set a password on `user` for this session. */
export function checkoutSetupEligibility(
  user: Pick<User, "app_metadata" | "created_at" | "last_sign_in_at">,
  checkoutSessionId: string,
  now: number = Date.now(),
): CheckoutSetupEligibility {
  if (!wasCreatedByCheckout(user, checkoutSessionId)) {
    return "not_checkout_account";
  }
  // Someone has already signed in (password set via reset, or a magic link),
  // so the account is in use: the checkout link must not override it.
  if (user.last_sign_in_at) return "already_signed_in";

  const createdAt = Date.parse(user.created_at);
  if (
    !Number.isFinite(createdAt) ||
    now - createdAt > CHECKOUT_SETUP_MAX_AGE_MS
  ) {
    return "expired";
  }
  return "ok";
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
