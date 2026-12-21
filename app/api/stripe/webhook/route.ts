// app/api/stripe/webhook/route.ts
import { NextResponse } from "next/server";
import Stripe from "stripe";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getStripe } from "@/lib/stripe";
import {
    checkoutAppMetadata,
    findAuthUserByEmail,
    SIGNUP_CHECKOUT_CUSTOMER_KEY,
    wasCreatedByCheckout,
} from "@/lib/billing/checkoutAccount";
import { findProfileIdByEmail } from "@/lib/billing/profileByEmail";



export async function POST(req: Request) {
    const stripe = getStripe();
    const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET!;

    const body = await req.text();
    const sig = req.headers.get("stripe-signature");

    let event: Stripe.Event;

    try {
        event = stripe.webhooks.constructEvent(body, sig!, endpointSecret);
    } catch (err: any) {
        console.error("❌ Invalid Stripe signature:", err.message);
        return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
    }

    try {
        /* ------------------------------------------------------------
         * Helper: Normalize subscription items + dates
         * (uses your original working pattern)
         * ------------------------------------------------------------ */
        const normalizeSubscription = (subs: Stripe.Subscription) => {
            let licensedItemId: string | null = null;
            let meteredItemId: string | null = null;

            // API access is derived from the plan's Stripe *product metadata*
            // (`api_access: "true"`, optional `api_tier`), so tiers can be
            // configured entirely in Stripe. Requires `product` to be expanded
            // (checkout path). When products aren't expanded we return null and
            // the caller omits the field, leaving the stored value unchanged.
            let sawExpandedProduct = false;
            let apiGranted = false;
            let apiTier: string | null = null;

            for (const item of subs.items.data) {
                const usageType = item.price.recurring?.usage_type;
                if (usageType === "metered") meteredItemId = item.id;
                else licensedItemId = item.id;

                const product = (item.price as unknown as { product?: unknown }).product;
                if (product && typeof product === "object" && "metadata" in product) {
                    sawExpandedProduct = true;
                    const md = (product as { metadata?: Record<string, string> }).metadata ?? {};
                    if (md.api_access === "true") apiGranted = true;
                    if (md.api_tier) apiTier = md.api_tier;
                }
            }

            const currentPeriodStart = (subs as any).current_period_start
                ? new Date((subs as any).current_period_start * 1000).toISOString()
                : null;

            const currentPeriodEnd = (subs as any).current_period_end
                ? new Date((subs as any).current_period_end * 1000).toISOString()
                : null;

            return {
                status: subs.status,
                licensedItemId,
                meteredItemId,
                current_period_start: currentPeriodStart,
                current_period_end: currentPeriodEnd,
                // null => undeterminable (products not expanded); caller omits it.
                api_access: sawExpandedProduct ? apiGranted : null,
                tier: apiTier,
            };
        };

        /* ------------------------------------------------------------
         * Helper: resolve the app user behind a Stripe customer
         *
         * A subscription created in the Stripe Dashboard usually belongs to
         * someone who already signed up — often with an auth user but no
         * `profiles` row yet — so for those we fall back to the email.
         *
         * A signup checkout never does (`linkByEmail` false). Its email is
         * whatever the buyer typed and Stripe does not verify it, so matching
         * on it let anyone attach a subscription to someone else's account
         * and overwrite its Stripe ids. A checkout resolves only through its
         * own customer id; otherwise the caller creates a new user.
         * ------------------------------------------------------------ */
        const resolveUserId = async (
            stripeCustomerId: string,
            email: string | null,
            linkByEmail: boolean,
            userIdHint: string | null,
        ): Promise<string | null> => {
            // An in-app upgrade (lib/billing/upgradeCheckout) names the user
            // outright. Trust it only if that auth user exists — the id came
            // from our own server, but a stale or foreign id must not mint a
            // profile for a user that isn't there.
            if (userIdHint) {
                const { data: hinted } = await supabaseAdmin.auth.admin.getUserById(userIdHint);
                if (hinted?.user?.id) return hinted.user.id;
            }

            const { data: byCustomer } = await supabaseAdmin
                .from("profiles")
                .select("id")
                .eq("stripe_customer_id", stripeCustomerId)
                .maybeSingle();
            if (byCustomer?.id) return byCustomer.id;

            if (!email || !linkByEmail) return null;

            // Exact match only: `email` is whatever the buyer typed into
            // Checkout, and as a LIKE pattern its `_` or `%` would match
            // someone else's profile.
            const byEmail = await findProfileIdByEmail(supabaseAdmin, email);
            if (byEmail) return byEmail;

            // Auth user may exist without a profiles row. There is no
            // admin-API lookup by email, so page through every user. This
            // used to stop after 2000 users, and an existing user past that
            // point fell through to createUser(), which fails with "already
            // registered" on every Stripe retry, so the subscription was never
            // provisioned. A listUsers error now throws (500, Stripe retries)
            // instead of being read as "no such user".
            const authUser = await findAuthUserByEmail(
                supabaseAdmin.auth.admin,
                email,
            );
            return authUser?.id ?? null;
        };

        /* ------------------------------------------------------------
         * Helper: write a subscription through to Supabase
         *
         * Shared by the Checkout and Dashboard paths so both provision
         * identically — previously only Checkout did, which meant every
         * invoice-billed or sales-assisted subscription silently never
         * granted access.
         * ------------------------------------------------------------ */
        // The hints are named, not positional: two nullable strings side by
        // side were swapped once in a merge, which passed a checkout session
        // id as the user id and dropped the setup-password tag.
        const provisionSubscription = async (
            stripeCustomerId: string,
            subs: Stripe.Subscription,
            {
                emailHint = null,
                userIdHint = null,
                checkoutSessionId = null,
            }: {
                emailHint?: string | null;
                userIdHint?: string | null;
                checkoutSessionId?: string | null;
            } = {},
        ) => {
            const normalized = normalizeSubscription(subs);
            const isActive =
                normalized.status === "active" || normalized.status === "trialing";

            const retrieved = await stripe.customers.retrieve(stripeCustomerId);
            const customer =
                "deleted" in retrieved && retrieved.deleted
                    ? null
                    : (retrieved as Stripe.Customer);

            const email = emailHint ?? customer?.email ?? null;

            // Either signal is enough: the session id is missing when
            // subscription.created could not find its Checkout Session.
            const fromSignupCheckout =
                checkoutSessionId !== null ||
                customer?.metadata?.[SIGNUP_CHECKOUT_CUSTOMER_KEY] === "true";

            let userId = await resolveUserId(
                stripeCustomerId,
                email,
                !fromSignupCheckout,
                userIdHint ?? subs.metadata?.user_id ?? null,
            );

            if (!userId && email && fromSignupCheckout) {
                const existing = await findAuthUserByEmail(
                    supabaseAdmin.auth.admin,
                    email,
                );
                if (existing) {
                    if (
                        checkoutSessionId &&
                        wasCreatedByCheckout(existing, checkoutSessionId)
                    ) {
                        // This checkout's other event created it a moment
                        // ago (Stripe sends both, in either order).
                        userId = existing.id;
                    } else {
                        // create-checkout-session refuses an email that
                        // already has an account, so this means one was
                        // created while checkout was open. Leave it alone:
                        // log ids only (no email) for a manual refund, and
                        // return 200 so Stripe does not retry a createUser()
                        // that can never succeed.
                        console.error(
                            "❌ Signup checkout for an email that already has an account; not provisioned",
                            {
                                stripeCustomerId,
                                subscriptionId: subs.id,
                                checkoutSessionId,
                            },
                        );
                        return null;
                    }
                }
            }

            if (!userId) {
                if (!email) return null;

                // Tag the user with the session that created it. That tag is
                // what lets /api/stripe/setup-password set a password; an
                // account that predates the checkout never carries it.
                const { data, error } = await supabaseAdmin.auth.admin.createUser({
                    email,
                    email_confirm: true,
                    ...(checkoutSessionId
                        ? { app_metadata: checkoutAppMetadata(checkoutSessionId) }
                        : {}),
                });
                if (error) throw error;
                userId = data.user.id;
            }

            const termsAccepted =
                customer?.metadata?.terms_accepted === "true" ? true : null;

            // Upsert, not insert: the auth user may predate this subscription
            // and already own a profiles row.
            await supabaseAdmin.from("profiles").upsert(
                {
                    id: userId,
                    email,
                    stripe_customer_id: stripeCustomerId,
                    stripe_subscription_id: subs.id,
                    is_active: isActive,
                    ...(termsAccepted !== null
                        ? { term_of_agreement: termsAccepted }
                        : {}),
                    updated_at: new Date().toISOString(),
                },
                { onConflict: "id" },
            );

            await supabaseAdmin.from("subscriptions").upsert(
                {
                    user_id: userId,
                    stripe_customer_id: stripeCustomerId,
                    stripe_subscription_id: subs.id,
                    subscription_item_id: normalized.licensedItemId,
                    metered_item_id: normalized.meteredItemId,
                    status: normalized.status,
                    current_period_start: normalized.current_period_start,
                    current_period_end: normalized.current_period_end,
                    ...(normalized.api_access !== null
                        ? { api_access: normalized.api_access, tier: normalized.tier }
                        : {}),
                    updated_at: new Date().toISOString(),
                },
                { onConflict: "stripe_subscription_id" },
            );

            return userId;
        };

        /* ------------------------------------------------------------
         * 1️⃣ CHECKOUT SESSION COMPLETED
         * ------------------------------------------------------------ */
        if (event.type === "checkout.session.completed") {
            const session = event.data.object as Stripe.Checkout.Session;

            const stripeCustomerId = session.customer as string;
            const stripeSubscriptionId = session.subscription as string;

            if (!stripeCustomerId || !stripeSubscriptionId) {
                return NextResponse.json({ received: true });
            }

            /* --- Fetch subscription ---------------------------------- */
            const subs = await stripe.subscriptions.retrieve(
                stripeSubscriptionId,
                { expand: ["items.data.price.product"] }
            );

            await provisionSubscription(stripeCustomerId, subs, {
                emailHint:
                    session.customer_details?.email ?? session.customer_email ?? null,
                userIdHint:
                    session.client_reference_id ?? session.metadata?.user_id ?? null,
                checkoutSessionId: session.id,
            });
        }

        /* ------------------------------------------------------------
         * 1️⃣b SUBSCRIPTION CREATED (outside Checkout)
         *
         * Dashboard-created, invoice-billed and sales-assisted subscriptions
         * never emit checkout.session.completed. Without this branch they were
         * never provisioned: `.updated`/`.deleted` below only UPDATE a row
         * matched on stripe_subscription_id, which silently matches nothing.
         * ------------------------------------------------------------ */
        if (event.type === "customer.subscription.created") {
            const created = event.data.object as Stripe.Subscription;
            const stripeCustomerId = created.customer as string;

            if (stripeCustomerId) {
                // Re-fetch with products expanded so api_access/tier are
                // derivable — the event payload does not include them.
                const subs = await stripe.subscriptions.retrieve(created.id, {
                    expand: ["items.data.price.product"],
                });
                // A Checkout subscription emits this event too, and Stripe
                // does not order it against checkout.session.completed. If
                // this branch creates the user, it must carry the same tag,
                // or setup-password refuses the buyer. No session means the
                // subscription came from outside Checkout: no tag.
                const { data: checkoutSessions } =
                    await stripe.checkout.sessions.list({
                        subscription: created.id,
                        limit: 1,
                    });
                // No user hint here: provisionSubscription already falls back
                // to the subscription's own metadata.user_id.
                await provisionSubscription(stripeCustomerId, subs, {
                    checkoutSessionId: checkoutSessions[0]?.id ?? null,
                });
            }
        }

        /* ------------------------------------------------------------
         * 2️⃣ SUBSCRIPTION UPDATED / DELETED
         * ------------------------------------------------------------ */
        if (
            event.type === "customer.subscription.updated" ||
            event.type === "customer.subscription.deleted"
        ) {
            const subs = event.data.object as Stripe.Subscription;
            const normalized = normalizeSubscription(subs);

            await supabaseAdmin
                .from("subscriptions")
                .update({
                    status: normalized.status,
                    subscription_item_id: normalized.licensedItemId,
                    metered_item_id: normalized.meteredItemId,
                    current_period_start: normalized.current_period_start,
                    current_period_end: normalized.current_period_end,
                    updated_at: new Date().toISOString(),
                })
                .eq("stripe_subscription_id", subs.id);

            if (event.type === "customer.subscription.deleted") {
                await supabaseAdmin
                    .from("profiles")
                    .update({ is_active: false })
                    .eq("stripe_subscription_id", subs.id);
            }
        }

        /* ------------------------------------------------------------
         * 3️⃣ PAYMENT FAILED
         * ------------------------------------------------------------ */
        if (event.type === "invoice.payment_failed") {
            const invoice = event.data.object as Stripe.Invoice;

            await supabaseAdmin
                .from("subscriptions")
                .update({ status: "past_due" })
                .eq("stripe_subscription_id", (invoice as any).subscription);
        }

        return NextResponse.json({ received: true });
    } catch (error) {
        console.error("❌ Webhook processing error:", error);
        return NextResponse.json({ error: "Webhook failed" }, { status: 500 });
    }
}
