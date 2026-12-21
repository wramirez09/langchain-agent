import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { createClient } from "@/app/utils/server";
import { getStripe } from "@/lib/stripe";
import {
  CHECKOUT_SESSION_METADATA_KEY,
  checkoutSetupEligibility,
  findAuthUserByEmail,
} from "@/lib/billing/checkoutAccount";

export async function POST(req: Request) {
  try {
    const { email, password, session_id } = await req.json();

    if (!email || !password) {
      return NextResponse.json(
        { error: "Email and password are required" },
        { status: 400 },
      );
    }

    // Proof of purchase gate. This endpoint sets a password via the admin
    // API, so without a check anyone could POST an email + password and seize
    // that account. Require the Stripe Checkout session issued at signup,
    // verify it is paid, and confirm it belongs to this email. Password
    // *resets* don't come through here — they use the recovery session and
    // supabase.auth.updateUser() client-side.
    if (!session_id) {
      return NextResponse.json(
        { error: "Missing checkout session." },
        { status: 400 },
      );
    }

    let sessionEmail: string | null = null;
    try {
      const stripe = getStripe();
      const session = await stripe.checkout.sessions.retrieve(session_id);
      const paid =
        session.payment_status === "paid" ||
        session.payment_status === "no_payment_required" ||
        session.status === "complete";
      sessionEmail =
        session.customer_details?.email ?? session.customer_email ?? null;
      if (!paid || !sessionEmail) {
        return NextResponse.json(
          { error: "Checkout session is not valid." },
          { status: 403 },
        );
      }
    } catch {
      return NextResponse.json(
        { error: "Checkout session could not be verified." },
        { status: 403 },
      );
    }

    if (sessionEmail.toLowerCase() !== String(email).toLowerCase()) {
      return NextResponse.json(
        { error: "Email does not match the checkout session." },
        { status: 403 },
      );
    }

    // The webhook creates the user; it may not have run yet.
    const user = await findAuthUserByEmail(
      supabaseAdmin.auth.admin,
      String(email),
    );
    if (!user) {
      return NextResponse.json(
        { error: "User not found. Try again in a few seconds." },
        { status: 404 },
      );
    }

    // A paid session with a matching email is not proof of owning that
    // address: Stripe never verifies it. Only set a password on an account
    // this checkout created, that nobody has signed in to yet, while the link
    // is fresh. Anyone else — an existing user re-subscribing, someone who paid
    // with another person's email, or a stale link from browser history — must
    // sign in or use password reset, which proves control of the inbox.
    const eligibility = checkoutSetupEligibility(user, session_id);
    if (eligibility === "expired") {
      return NextResponse.json(
        {
          error:
            "This setup link has expired. Sign in, or reset your password to finish setting up your account.",
          code: "setup_link_expired",
          redirect: "/auth/login",
        },
        { status: 410 },
      );
    }
    if (eligibility !== "ok") {
      return NextResponse.json(
        {
          error:
            "An account with this email already exists. Sign in, or reset your password if you don't know it.",
          code: "account_exists",
          redirect: "/auth/login",
        },
        { status: 409 },
      );
    }

    // Set the password and consume the checkout tag in the same write, so the
    // session_id link (which sits in browser history) cannot set it again.
    const { error: updateError } =
      await supabaseAdmin.auth.admin.updateUserById(user.id, {
        password,
        email_confirm: true,
        app_metadata: { [CHECKOUT_SESSION_METADATA_KEY]: null },
      });
    if (updateError) throw updateError;

    // Mark profile active
    await supabaseAdmin.from("profiles").upsert({
      id: user.id,
      email,
      is_active: true,
      updated_at: new Date().toISOString(),
    });

    // Sign user in and set auth cookie
    const supabase = await createClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (signInError) throw signInError;

    return NextResponse.json({ success: true, redirect: "/auth/login" });
  } catch (err: any) {
    console.error("Setup password API error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to set up password" },
      { status: 500 },
    );
  }
}
