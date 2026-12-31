import { NextResponse } from "next/server";

import { createClient } from "@/utils/server";
import { getEntitlement } from "@/lib/billing/entitlement";
import { createUpgradeCheckout } from "@/lib/billing/upgradeCheckout";

/**
 * POST /api/stripe/upgrade — Stripe Checkout for the signed-in user.
 *
 * For free-plan users (and canceled subscribers coming back). A user who is
 * already paid gets 409 rather than a second subscription; comp accounts get
 * 409 too, since they are unlimited already.
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { plan, degraded } = await getEntitlement(user.id);
  if (degraded) {
    // Can't tell whether they already pay; don't risk a second subscription.
    return NextResponse.json(
      { error: "Could not check your plan. Please try again shortly." },
      { status: 503 },
    );
  }
  if (plan !== "free") {
    return NextResponse.json(
      {
        error:
          plan === "paid"
            ? "You already have an active subscription."
            : "Your account already has unlimited access.",
      },
      { status: 409 },
    );
  }

  try {
    const url = await createUpgradeCheckout({ id: user.id, email: user.email });
    return NextResponse.json({ url });
  } catch (err) {
    console.error("[stripe/upgrade] checkout failed:", (err as Error).message);
    return NextResponse.json(
      { error: "Could not start checkout. Please try again." },
      { status: 500 },
    );
  }
}
