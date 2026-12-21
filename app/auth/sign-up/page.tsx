import type { Metadata } from "next";
import { freeLimit } from "@/lib/billing/freeLimits";
import { SignUpFooter, SignUpHeader } from "@/components/landing/SignUpHeader";
import { muted } from "@/components/landing/shared";
import { SignUpForm, type SignupPlan } from "@/components/sign-up-form";
import { cn } from "@/utils/cn";

export const metadata: Metadata = {
  title: "Sign Up",
  description:
    "Create your NoteDoctor.AI account: start free with no credit card, or subscribe to Pro.",
  robots: { index: false, follow: false },
};

type Params = { plan?: string; email?: string; name?: string };

/** `?plan=paid` (or `pro`) preselects Pro; anything else starts on Free. */
function planFrom(param: string | undefined): SignupPlan {
  return param === "paid" || param === "pro" ? "paid" : "free";
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const { plan, email, name } = await searchParams;

  // Read per request, like the landing page, so the page shows the caps the
  // quota gate actually enforces.
  const limits = {
    screenings: freeLimit("screening"),
    lookups: freeLimit("lookup"),
  };

  // The root layout pins the body to 100dvh inside an overflow-hidden box, so
  // this page is its own scroll container. TopBar and Footer skip this route.
  return (
    <div className="nd-landing flex h-full flex-col overflow-y-auto overflow-x-hidden">
      <SignUpHeader />
      <main className="relative flex-[1_0_auto] overflow-hidden px-4 pb-20 pt-16 sm:px-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-40 left-1/2 h-[640px] w-[1200px] -translate-x-1/2 bg-[radial-gradient(ellipse_at_50%_30%,var(--nd-glow)_0%,transparent_70%)]"
        />
        <div className="relative mx-auto max-w-[1100px]">
          <p className="nd-eyebrow m-0 mb-3.5 text-[color:var(--nd-blue-mid)]">
            Get started
          </p>
          <h1 className="m-0 mb-3 text-[clamp(32px,4vw,48px)] font-extrabold leading-[1.12] tracking-[-0.03em]">
            Create Your Account
          </h1>
          <p
            className={cn("m-0 max-w-[560px] text-base leading-[1.65]", muted)}
          >
            Start free with no credit card, or subscribe to Pro for unlimited
            screening. You can switch plans anytime.
          </p>
          <SignUpForm
            limits={limits}
            initialPlan={planFrom(plan)}
            initialEmail={email ?? ""}
            initialName={name ?? ""}
          />
        </div>
      </main>
      <SignUpFooter />
    </div>
  );
}
