import { getStripe } from "@/lib/stripe";
import { resolveBaseUrl } from "@/lib/api/baseUrl";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

/**
 * Stripe Checkout for a user who already has an account: a free-plan user
 * upgrading, or a canceled subscriber coming back.
 *
 * Differs from the signup checkout (`/api/stripe/create-checkout-session`) in
 * three ways:
 * - it never creates a Supabase user, and returns to `/agents`, not the
 *   password-setup page (the user already has a password and a session);
 * - it carries `client_reference_id` + `metadata.user_id`, so the webhook
 *   links the subscription to this exact user instead of guessing by email;
 * - it reuses the customer on the profile when there is one, so a returning
 *   subscriber keeps one Stripe customer and their invoice history.
 *
 * Same two line items as signup: the licensed base price and the metered
 * usage price.
 */
export async function createUpgradeCheckout(user: {
  id: string;
  email?: string | null;
}): Promise<string> {
  if (!user.email) throw new Error("This account has no email address.");
  const stripe = getStripe();

  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("stripe_customer_id, full_name")
    .eq("id", user.id)
    .maybeSingle();

  let customerId = (profile as { stripe_customer_id?: string | null } | null)
    ?.stripe_customer_id;

  if (customerId) {
    // A customer from the other Stripe environment (shared DB) or a deleted
    // one can't be checked out against; fall back to a fresh customer.
    try {
      const c = await stripe.customers.retrieve(customerId);
      if ("deleted" in c && c.deleted) customerId = null;
    } catch {
      customerId = null;
    }
  }

  if (!customerId) {
    const existing = await stripe.customers.list({
      email: user.email,
      limit: 1,
    });
    customerId =
      existing.data[0]?.id ??
      (
        await stripe.customers.create({
          email: user.email,
          name:
            (profile as { full_name?: string | null } | null)?.full_name ??
            undefined,
          metadata: { user_id: user.id },
        })
      ).id;
  }

  const baseUrl = resolveBaseUrl();
  // One open Checkout per user, customer and UTC day. Every Upgrade/Billing
  // button lands here, and the plan only flips to paid once the webhook
  // arrives, so without this two tabs (or a back-and-retry) could each be paid
  // and leave the user with two subscriptions. Stripe returns the same session
  // for a repeated key with identical parameters.
  const day = new Date().toISOString().slice(0, 10);
  const idempotencyKey = `upgrade:${user.id}:${customerId}:${day}`;
  const session = await stripe.checkout.sessions.create(
    {
      mode: "subscription",
      customer: customerId,
      client_reference_id: user.id,
      metadata: { user_id: user.id },
      subscription_data: { metadata: { user_id: user.id } },
      payment_method_types: ["card"],
      line_items: [
        { price: process.env.STRIPE_SUBSCRIPTION_PRICE_ID!, quantity: 1 },
        { price: process.env.STRIPE_METERED_PRICE_ID! },
      ],
      success_url: `${baseUrl}/agents?upgraded=1`,
      cancel_url: `${baseUrl}/agents?upgrade=cancelled`,
    },
    { idempotencyKey },
  );

  if (!session.url) throw new Error("Stripe did not return a checkout URL");
  return session.url;
}
