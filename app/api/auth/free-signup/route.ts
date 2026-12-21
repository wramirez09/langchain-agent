import { NextResponse } from "next/server";
import { z } from "zod";

import { createClient } from "@/utils/server";
import { checkSubjectLimit } from "@/lib/rateLimit";

/**
 * POST /api/auth/free-signup — start a free-plan account. No card, no Stripe.
 *
 * Sends a Supabase email link (`signInWithOtp`, creating the user if needed).
 * Clicking it is the email verification: `/auth/callback` exchanges the PKCE
 * code for a session and forwards to the password form, which then calls
 * `/api/auth/complete-signup` to write the profile.
 *
 * The name and terms acceptance ride along as user metadata, so they are
 * stored by Supabase at user creation and need no extra table here.
 *
 * Always answers `{ ok: true }` for a well-formed request, whether the email is
 * new or already registered, so the endpoint can't be used to enumerate
 * accounts. A no-card signup is an abuse vector (each account is a month of
 * free screenings), hence the per-IP limit on top of Supabase's own email
 * throttle.
 */

const BodySchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  name: z.string().trim().min(1).max(120),
  termsAccepted: z.literal(true),
});

/** Signups per client IP per hour. */
const SIGNUPS_PER_IP_PER_HOUR = 5;

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

export async function POST(req: Request) {
  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          "A name, a valid email and acceptance of the terms are required.",
      },
      { status: 400 },
    );
  }
  const { email, name } = parsed.data;

  const rl = await checkSubjectLimit(
    "free-signup",
    clientIp(req),
    SIGNUPS_PER_IP_PER_HOUR,
    3600,
  );
  if (!rl.success) {
    return NextResponse.json(
      { error: "Too many signups from this network. Try again later." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
    );
  }

  const next = encodeURIComponent("/auth/update-password?welcome=1");
  // The link must come back to the origin this request came from: signInWithOtp
  // stores the PKCE code verifier in a cookie on this origin, and
  // /auth/callback can only exchange the code where that cookie exists. A
  // configured site URL (production) would strand preview and local signups
  // on "PKCE code verifier not found". Supabase's redirect allowlist still
  // decides which origins are accepted.
  const origin = new URL(req.url).origin;
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: `${origin}/auth/callback?next=${next}`,
      data: {
        full_name: name,
        plan_selected: "free",
        terms_accepted_at: new Date().toISOString(),
      },
    },
  });

  if (error) {
    // Supabase's own email rate limit surfaces here; report it honestly.
    if (error.status === 429) {
      return NextResponse.json(
        { error: "Too many emails requested. Wait a minute and try again." },
        { status: 429 },
      );
    }
    // Supabase refuses addresses it judges undeliverable (no mail server,
    // reserved test domains). That says nothing about whether an account
    // exists, so it is safe to report — and the user can fix it.
    if (error.code === "email_address_invalid") {
      return NextResponse.json(
        {
          error:
            "That email address can't receive mail. Use an address you can open.",
        },
        { status: 400 },
      );
    }
    console.error("[free-signup] signInWithOtp failed:", error.message);
    return NextResponse.json(
      { error: "Could not send the sign-up email. Please try again." },
      { status: 502 },
    );
  }

  return NextResponse.json({ ok: true });
}
