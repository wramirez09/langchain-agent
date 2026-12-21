import { redirect } from "next/navigation";
import { createClient } from "@/utils/server";
import { FREE_OFFER } from "@/lib/billing/freeLimits";
import { ClosingCta } from "@/components/landing/ClosingCta";
import { Faq, type FaqItem } from "@/components/landing/Faq";
import { Features } from "@/components/landing/Features";
import { Hero } from "@/components/landing/Hero";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { LandingHeader } from "@/components/landing/LandingHeader";
import { Pricing } from "@/components/landing/Pricing";
import { Problem } from "@/components/landing/Problem";

function faqItems(): FaqItem[] {
  return [
    {
      q: "Is the free plan really free?",
      a: `Yes. You get ${FREE_OFFER} from signup. No credit card is required, and you won’t be charged when the free period ends.`,
    },
    {
      q: "What counts as a query?",
      a: "Each screening, follow-up question or API/MCP lookup uses one query when it starts. Your account shares one allowance across the app, API and MCP.",
    },
    {
      q: "What happens when I reach the limit?",
      a: "Your allowance renews on your monthly signup anniversary for five months. Unused queries don’t roll over. After the fifth month, upgrade to Pro to keep running queries.",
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

  // The root layout pins the body to 100dvh and wraps pages in an
  // overflow-hidden box, so the landing page is its own scroll container;
  // the sticky header lives inside it. TopBar and Footer skip `/`.
  return (
    <div className="nd-landing h-full overflow-y-auto overflow-x-hidden motion-safe:scroll-smooth">
      <LandingHeader />
      <main>
        <Hero />
        <Problem />
        <HowItWorks />
        <Features />
        <Pricing />
        <Faq items={faqItems()} />
        <ClosingCta />
      </main>
      <LandingFooter />
    </div>
  );
}
