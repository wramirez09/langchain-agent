import type { SupabaseClient } from "@supabase/supabase-js";

import { findAuthUserByEmail } from "./checkoutAccount";
import { findProfileIdByEmail } from "./profileByEmail";

/**
 * True when an account already uses this email, as a `profiles` row or as an
 * auth user without one.
 *
 * A Stripe Checkout never attaches to an existing account by email: anyone
 * can type anyone's address into the signup form, and Stripe does not verify
 * it. So `create-checkout-session` uses this to refuse such an email before
 * anyone pays.
 *
 * The cheap profiles lookup runs first. The auth scan pages through every
 * user and only runs when there is no profile. Errors propagate: a caller
 * that cannot tell must not assume "no account".
 */
export async function emailHasAccount(
  supabase: Pick<SupabaseClient, "from" | "auth">,
  email: string,
): Promise<boolean> {
  if (await findProfileIdByEmail(supabase, email)) return true;
  return (await findAuthUserByEmail(supabase.auth.admin, email)) !== null;
}
