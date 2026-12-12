import Link from "next/link";
import { cn } from "@/utils/cn";
import {
  LINKS,
  ListTick,
  SectionIntro,
  border,
  btnPrimary,
  btnSecondary,
  muted,
  plural,
  text,
  type FreeLimits,
} from "./shared";

type Plan = {
  kicker: string;
  name: string;
  blurb: string;
  price: React.ReactNode;
  note: React.ReactNode;
  noteDot: string;
  features: string[];
  cta: { label: string; href: string; external?: boolean };
  featured?: boolean;
};

function PlanCard({ plan }: { plan: Plan }) {
  const ctaClass = cn(
    plan.featured ? btnPrimary : cn(btnSecondary, "font-semibold"),
    "mt-auto flex h-12 text-[15px]",
  );
  return (
    <div
      className={cn(
        "relative flex flex-col rounded-[18px] border px-7 py-10 sm:px-[34px]",
        plan.featured
          ? "border-[color:var(--nd-blue)] [background:var(--nd-featured-bg)] [box-shadow:0_0_0_1px_var(--nd-blue),0_12px_48px_var(--nd-glow)]"
          : cn("bg-[var(--nd-card)]", border),
      )}
    >
      {plan.featured && (
        <div className="absolute -top-[13px] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#2563eb] px-3.5 py-[5px] text-[11px] font-bold uppercase leading-[1.3] tracking-[0.08em] text-white">
          No credit card
        </div>
      )}
      <div
        className={cn(
          "mb-3 text-xs font-semibold uppercase leading-[1.2] tracking-[0.1em]",
          muted,
        )}
      >
        {plan.kicker}
      </div>
      <h3 className="m-0 mb-2 text-[22px] font-bold leading-[1.3]">
        {plan.name}
      </h3>
      <p className={cn("m-0 mb-7 text-sm leading-[1.6]", muted)}>
        {plan.blurb}
      </p>
      <div className="flex items-baseline gap-1">{plan.price}</div>
      <div
        className={cn(
          "mt-3.5 flex items-center gap-2 rounded-lg border bg-[var(--nd-surface)] px-3.5 py-2.5 text-sm leading-[1.5]",
          border,
          muted,
        )}
      >
        <span
          aria-hidden="true"
          className={cn("h-1.5 w-1.5 flex-shrink-0 rounded-full", plan.noteDot)}
        />
        <span>{plan.note}</span>
      </div>
      <div aria-hidden="true" className="my-7 h-px bg-[var(--nd-border)]" />
      <ul className="m-0 mb-9 flex list-none flex-col gap-3.5 p-0 text-sm leading-[1.5]">
        {plan.features.map((f) => (
          <li key={f} className="flex items-start gap-2.5">
            <ListTick />
            {f}
          </li>
        ))}
      </ul>
      {plan.cta.external ? (
        <a href={plan.cta.href} className={ctaClass}>
          {plan.cta.label}
        </a>
      ) : (
        <Link href={plan.cta.href} className={ctaClass}>
          {plan.cta.label}
        </Link>
      )}
    </div>
  );
}

const perMonth = (amount: string) => (
  <>
    <span className="text-5xl font-bold leading-none">{amount}</span>
    <span className={cn("text-[15px]", muted)}>/ month</span>
  </>
);

export function Pricing({ limits }: { limits: FreeLimits }) {
  const plans: Plan[] = [
    {
      kicker: "Get started",
      name: "Free",
      blurb: "Screen real requests at no cost.",
      price: perMonth("$0"),
      note: "Resets on the 1st of every month",
      noteDot: "bg-[var(--nd-blue)]",
      features: [
        `${plural(limits.screenings, "screening")} a month`,
        "Follow-up questions included",
        `${plural(limits.lookups, "API and MCP lookup")} a month`,
        "Same engine and reports as Pro",
      ],
      cta: { label: "Sign Up Free", href: LINKS.signUp },
      featured: true,
    },
    {
      kicker: "Core plan",
      name: "NoteDoctor Pro",
      blurb: "For practices that screen prior auths every day.",
      price: perMonth("$25"),
      note: (
        <>
          + <strong className={text}>$0.02</strong> per AI screening call
        </>
      ),
      noteDot: "bg-[var(--nd-blue)]",
      features: [
        "Unlimited screenings and lookups",
        "Pay only for what you run",
        "API and MCP access",
        "Cancel anytime",
      ],
      cta: { label: "Choose Pro", href: LINKS.signUp },
    },
    {
      kicker: "For health systems",
      name: "Enterprise",
      blurb: "For high-volume practices and health systems.",
      price: (
        <span className="text-[38px] font-bold leading-[48px]">Custom</span>
      ),
      note: "Volume pricing on AI calls",
      noteDot: "bg-[var(--nd-blue-mid)]",
      features: [
        "Everything in Pro",
        "Higher rate limits and usage caps",
        "Custom integration",
        "Dedicated support",
      ],
      cta: { label: "Contact Sales", href: LINKS.contact, external: true },
    },
  ];

  return (
    <section
      id="pricing"
      className="scroll-mt-[88px] bg-[var(--nd-bg2)] px-6 py-24"
    >
      <div className="mx-auto max-w-[1100px]">
        <SectionIntro
          eyebrow="Pricing"
          title="Start Free. Upgrade When You're Ready."
          lead="Every plan runs the same screening engine. Pay only when you need more than the free allowance."
        />
        <div className="mt-14 grid grid-cols-1 items-stretch gap-6 lg:grid-cols-3">
          {plans.map((plan) => (
            <PlanCard key={plan.name} plan={plan} />
          ))}
        </div>
        <p className={cn("m-0 mt-7 text-[13px] leading-[1.5]", muted)}>
          All prices in USD. Free-plan limits reset on the 1st of each month
          (UTC).
        </p>
      </div>
    </section>
  );
}
