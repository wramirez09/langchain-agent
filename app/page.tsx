import { redirect } from "next/navigation";
import { createClient } from "@/utils/server";
import { followupLimit, freeLimit } from "@/lib/billing/freeLimits";
import { ClosingCta } from "@/components/landing/ClosingCta";
import { Developers } from "@/components/landing/Developers";
import { Faq, type FaqItem } from "@/components/landing/Faq";
import { Features } from "@/components/landing/Features";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { Pricing } from "@/components/landing/Pricing";
import { Problem } from "@/components/landing/Problem";
import { plural, type FreeLimits } from "@/components/landing/shared";

function faqItems({ screenings, lookups, followups }: FreeLimits): FaqItem[] {
  return [
    {
      q: "Is the free plan really free?",
      a: `Yes. Sign up with your email — no credit card. You get ${plural(screenings, "screening")} and ${plural(lookups, "API and MCP lookup")} every month, and the count resets on the 1st.`,
    },
    {
      q: "What counts as a screening?",
      a: `A screening is the first message of a case. Follow-up questions about the same case don't use another screening, up to ${followups} per case.`,
    },
    {
      q: "What happens when I reach the limit?",
      a: "New screenings pause until your allowance resets on the 1st of the month. You can upgrade to Pro from your dashboard at any time for unlimited screenings.",
    },
    {
      q: "Does patient information leave my browser?",
      a: "Raw note text doesn't. NoteDoctor.AI removes names, dates, record numbers and other identifiers on your device and shows you what it removed before anything is sent. Redaction is rule-based, so check the highlighted text before you confirm.",
    },
    {
      q: "Which payers and guidelines are covered?",
      a: "Medicare National and Local Coverage Determinations (NCDs and LCDs), plus commercial payer guidelines. Medicare reports link to the source policy in the CMS Medicare Coverage Database.",
    },
    {
      q: "Can I use NoteDoctor.AI from Claude or Cursor?",
      a: "Yes. Connect the MCP server once and ask coverage questions in Claude Code, Claude Desktop, Cursor or any MCP client. It uses the same monthly allowance as the web app.",
    },
  ];
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  // Supabase sends an auth link (password reset, invite) to the Site URL —
  // this page — instead of /auth/callback whenever the requested redirect
  // isn't on the project's Redirect URLs allowlist. The PKCE code would be
  // dropped here and the link dead-ends, so hand it to the callback, which
  // exchanges it for a session and continues to the password form.
  const { code } = await searchParams;
  if (code) redirect(`/auth/callback?code=${encodeURIComponent(code)}`);

  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (session) redirect("/agents");

  // Read per request from the env (FREE_SCREENINGS_PER_MONTH, …), so the page
  // always shows the caps the quota gate actually enforces.
  const limits: FreeLimits = {
    screenings: freeLimit("screening"),
    lookups: freeLimit("lookup"),
    followups: followupLimit(),
  };

  // The root layout pins the body to 100dvh and wraps pages in an
  // overflow-hidden box, so the landing page is its own scroll container;
  // the sticky header lives inside it. TopBar and Footer skip `/`.
  return (
    <div className="nd-landing h-full overflow-y-auto overflow-x-hidden motion-safe:scroll-smooth">
      <LandingHeader />
      <main>
        <Hero screenings={limits.screenings} />
        <Problem />
        <HowItWorks />
        <Features />
        <Developers />
        <Pricing limits={limits} />
        <Faq items={faqItems(limits)} />
        <ClosingCta />
      </main>
      <LandingFooter />
    </div>
  );
}
