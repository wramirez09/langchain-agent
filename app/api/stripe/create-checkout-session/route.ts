// app/api/stripe/create-checkout/route.ts
import { NextResponse } from "next/server";
import { z } from "zod";
import Stripe from "stripe";

import { resolveBaseUrl } from "@/lib/api/baseUrl";
import { SIGNUP_CHECKOUT_CUSTOMER_KEY } from "@/lib/billing/checkoutAccount";
import { emailHasAccount } from "@/lib/billing/existingAccount";
import { supabaseAdmin } from "@/lib/supabaseAdmin";



const CheckoutSessionSchema = z.object({
    email: z.string().email(),
    name: z.string().min(1),
});

export async function POST(req: Request) {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
        apiVersion: "2025-10-29.clover",
    });

    try {
        /* ------------------------------------------------------------
         * Parse & validate input
         * ------------------------------------------------------------ */
        const body = await req.json();
        const validation = CheckoutSessionSchema.safeParse(body);

        if (!validation.success) {
            return NextResponse.json({ error: "Invalid input" }, { status: 400 });
        }

        const { email, name } = validation.data;

        /* ------------------------------------------------------------
         * Refuse an email that already has an account
         *
         * A checkout never attaches to an existing account (the webhook
         * creates a new one), so paying with an email that already has
         * one would leave the buyer charged with nothing to sign in to.
         * Stop them here, before payment, and send them to sign in.
         * ------------------------------------------------------------ */
        if (await emailHasAccount(supabaseAdmin, email)) {
            return NextResponse.json(
                {
                    error: "An account with this email already exists. Sign in, or reset your password if you don't know it.",
                    code: "account_exists",
                    redirect: "/auth/login",
                },
                { status: 409 },
            );
        }

        /* ------------------------------------------------------------
         * Detect mobile client (Expo / RN)
         * ------------------------------------------------------------ */
        const userAgent = req.headers.get("user-agent") ?? "";
        const isMobileClient =
            userAgent.includes("Expo") ||
            userAgent.includes("ReactNative") ||
            req.headers.get("x-client") === "mobile";

        /* ------------------------------------------------------------
         * Create a fresh Stripe customer for every checkout
         *
         * Never look one up by email. This route is unauthenticated and
         * the email is whatever the caller typed, so reusing the customer
         * that already has it would open a checkout on someone else's
         * Stripe customer: their saved payment methods, their invoices,
         * and a webhook that resolves by stripe_customer_id straight to
         * their profile. A reused customer also never got the
         * terms_accepted metadata this request is recording.
         * ------------------------------------------------------------ */
        const customer = await stripe.customers.create({
            email,
            name,
            metadata: {
                [SIGNUP_CHECKOUT_CUSTOMER_KEY]: "true",
                terms_accepted: "true",
                terms_accepted_at: new Date().toISOString(),
            },
        });

        /* ------------------------------------------------------------
         * Base URL
         * ------------------------------------------------------------ */
        const baseUrl = resolveBaseUrl();

        /* ------------------------------------------------------------
         * Success & cancel URLs (ORIGINAL PATH)
         * ------------------------------------------------------------ */
        const successUrl = isMobileClient
            ? `${baseUrl}/auth/UpdatePassword?mobile=true&redirect=login&session_id={CHECKOUT_SESSION_ID}&email=${encodeURIComponent(
                email
            )}`
            : `${baseUrl}/auth/update-password?session_id={CHECKOUT_SESSION_ID}&email=${encodeURIComponent(
                email
            )}`;

        // `/sign-up` does not exist; the sign-up page lives under /auth.
        const cancelUrl = `${baseUrl}/auth/sign-up?cancelled=true`;

        /* ------------------------------------------------------------
         * Create Stripe Checkout Session
         * ------------------------------------------------------------ */
        const session = await stripe.checkout.sessions.create({
            mode: "subscription",
            customer: customer.id,
            payment_method_types: ["card"],

            line_items: [
                {
                    price: process.env.STRIPE_SUBSCRIPTION_PRICE_ID!,
                    quantity: 1,
                },
                {
                    price: process.env.STRIPE_METERED_PRICE_ID!,
                },
            ],

            success_url: successUrl,
            cancel_url: cancelUrl,
        });

        if (!session.url) {
            throw new Error("Stripe did not return a checkout URL");
        }

        return NextResponse.json({ url: session.url });
    } catch (error: any) {
        console.error("❌ Checkout session error:", error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
