import { NextResponse } from "next/server";

import { createClient } from "@/utils/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";

/**
 * POST /api/auth/complete-signup — finish a free-plan signup.
 *
 * Called by the password form once a user who came in through
 * `/api/auth/free-signup` has a session and has set a password. Writes the
 * `profiles` row the Stripe webhook writes for paid signups, so terms
 * acceptance is persisted for free users too (the sign-up page accepts the
 * terms in the browser and records nothing itself; until now `term_of_agreement` was only ever set from Stripe
 * customer metadata).
 *
 * Idempotent, and only ever sets fields: it never touches the Stripe columns,
 * so a paid user who lands here (e.g. by requesting a sign-up link for an
 * address that already subscribes) keeps their subscription linkage.
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const fullName = typeof meta.full_name === "string" ? meta.full_name : null;
  const termsAccepted = typeof meta.terms_accepted_at === "string";

  const row: Record<string, unknown> = {
    id: user.id,
    email: user.email,
    updated_at: new Date().toISOString(),
  };
  if (fullName) row.full_name = fullName;
  if (termsAccepted) row.term_of_agreement = true;

  const { error } = await supabaseAdmin
    .from("profiles")
    .upsert(row, { onConflict: "id" });
  if (error) {
    console.error("[complete-signup] profile upsert failed:", error.message);
    return NextResponse.json(
      { error: "Could not save your profile." },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true });
}
