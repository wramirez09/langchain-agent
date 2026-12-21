"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check, FileText, Info, Lock, Mail, Sparkles } from "lucide-react";
import { LegalDocumentModal } from "@/components/LegalDocumentModal";
import {
  accent,
  border,
  linkFocus,
  muted,
  plural,
  text,
  type FreeLimits,
} from "@/components/landing/shared";
import {
  AI_SUBSCRIPTION_AGREEMENT,
  PRIVACY_POLICY,
  TERMS_OF_SERVICE,
} from "@/lib/legalDocuments";
import { cn } from "@/utils/cn";

/**
 * The whole sign-up: pick a plan, enter a name and email, accept the three
 * agreements, then either
 * - Free: POST /api/auth/free-signup, which emails a link that verifies the
 *   address and leads to the password form; or
 * - Pro: POST /api/stripe/create-checkout-session and go to Stripe Checkout.
 *
 * The password is set at the end of either flow, never here. Acceptance is
 * stored by those two endpoints (user metadata for Free, checkout session
 * metadata for Pro), so there is no separate terms call.
 */

export type SignupPlan = "free" | "paid";

type Limits = Pick<FreeLimits, "screenings" | "lookups">;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const AGREEMENTS = [
  {
    id: "terms",
    title: "Terms of Service",
    description: "Review our terms and conditions",
    content: TERMS_OF_SERVICE,
    icon: FileText,
  },
  {
    id: "privacy",
    title: "Privacy Policy",
    description: "Learn how we protect your data",
    content: PRIVACY_POLICY,
    icon: Lock,
  },
  {
    id: "ai",
    title: "AI Subscription Agreement",
    description: "Review our AI service terms and conditions",
    content: AI_SUBSCRIPTION_AGREEMENT,
    icon: Sparkles,
  },
] as const;

const NEXT_STEPS_TAIL = [
  {
    title: "Set your password",
    text: "Choose a password to finish your account.",
  },
  {
    title: "Screen your first request",
    text: "Attach a note, or enter the codes, payer and state.",
  },
];

function planSummary(plan: SignupPlan, limits: Limits) {
  if (plan === "free") {
    return {
      name: "Free",
      price: "$0",
      priceNote: "No credit card required",
      items: [
        `${plural(limits.screenings, "screening")} a month`,
        `${plural(limits.lookups, "API and MCP lookup")} a month`,
        "Follow-up questions included",
        "Upgrade to Pro anytime",
      ],
      steps: [
        {
          title: "Verify your email",
          text: "We email you a link. Open it in this browser.",
        },
        ...NEXT_STEPS_TAIL,
      ],
    };
  }
  return {
    name: "NoteDoctor Pro",
    price: "$25",
    priceNote: "+ $0.02 per AI screening call",
    items: [
      "Unlimited screenings and lookups",
      "Pay only for what you run",
      "API and MCP access",
      "Cancel anytime",
    ],
    steps: [
      {
        title: "Pay on Stripe",
        text: "Secure checkout. Your card details go to Stripe, not to us.",
      },
      ...NEXT_STEPS_TAIL,
    ],
  };
}

const eyebrow = "nd-eyebrow m-0 text-[#60a5fa]";
const panelMuted = "text-[rgba(240,244,255,0.66)]";

/** Always-dark summary panel; it follows the selected plan. */
function PlanSummary({ plan, limits }: { plan: SignupPlan; limits: Limits }) {
  const s = planSummary(plan, limits);
  return (
    <aside
      aria-label="Plan summary"
      className="relative box-border min-w-0 max-w-[440px] flex-[1_1_340px] overflow-hidden rounded-2xl border border-[rgba(255,255,255,0.08)] bg-[linear-gradient(160deg,#0d1a3a_0%,#0b0f19_100%)] p-6 text-[#f0f4ff] [box-shadow:var(--nd-panel-shadow)] sm:p-8"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-[100px] -top-[120px] h-[320px] w-[380px] bg-[radial-gradient(ellipse_at_50%_50%,rgba(59,130,246,0.22)_0%,transparent_70%)]"
      />
      <div className="relative">
        <p className={eyebrow}>Your plan</p>
        <div className="mt-3.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="text-xl font-bold leading-[1.3]">{s.name}</span>
          <span className="flex items-baseline gap-1">
            <span className="text-[30px] font-extrabold leading-[1.2] tracking-[-0.02em]">
              {s.price}
            </span>
            <span className="text-[13px] text-[rgba(240,244,255,0.6)]">
              / month
            </span>
          </span>
        </div>
        <p className={cn("m-0 mt-1.5 text-[13px] leading-[1.5]", panelMuted)}>
          {s.priceNote}
        </p>
        <ul className="m-0 mt-5 flex list-none flex-col gap-3 p-0 text-sm leading-[1.5]">
          {s.items.map((item) => (
            <li key={item} className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="mt-px inline-flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-full bg-[rgba(74,222,128,0.14)] text-[#4ade80]"
              >
                <Check size={10} strokeWidth={2.5} />
              </span>
              {item}
            </li>
          ))}
        </ul>
        <div
          aria-hidden="true"
          className="my-6 h-px bg-[rgba(255,255,255,0.08)]"
        />
        <p className={cn(eyebrow, "mb-4")}>What happens next</p>
        <ol className="m-0 flex list-none flex-col gap-[18px] p-0">
          {s.steps.map((step, i) => (
            <li key={step.title} className="flex items-start gap-3.5">
              <span
                aria-hidden="true"
                className="box-border flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg border border-[rgba(59,130,246,0.3)] bg-[rgba(59,130,246,0.14)] text-xs font-bold text-[#93c5fd]"
              >
                {i + 1}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-semibold leading-[1.5]">
                  {step.title}
                </span>
                <span className={cn("text-[13px] leading-[1.55]", panelMuted)}>
                  {step.text}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </aside>
  );
}

function PlanOption({
  value,
  checked,
  onSelect,
  title,
  badge,
  badgeClass,
  price,
  note,
}: {
  value: SignupPlan;
  checked: boolean;
  onSelect: (plan: SignupPlan) => void;
  title: string;
  badge: string;
  badgeClass: string;
  price: string;
  note: string;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer flex-col gap-1.5 rounded-xl border-[1.5px] p-[18px] transition-colors",
        checked
          ? "border-[#2563eb] bg-[var(--nd-sel-bg)] [box-shadow:0_0_0_3px_var(--nd-ring)]"
          : "border-[color:var(--nd-field-border)] bg-transparent",
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2.5">
          <input
            type="radio"
            name="plan"
            value={value}
            checked={checked}
            onChange={() => onSelect(value)}
            className="m-0 h-[18px] w-[18px] accent-[#2563eb] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563eb]"
          />
          <span className="text-[15px] font-bold leading-[1.5]">{title}</span>
        </span>
        <span
          className={cn(
            "whitespace-nowrap rounded-full px-[9px] py-0.5 text-[11.5px] font-bold leading-[1.6]",
            badgeClass,
          )}
        >
          {badge}
        </span>
      </span>
      <span className="flex items-baseline gap-1 pl-7">
        <span className="text-[26px] font-extrabold leading-[1.2] tracking-[-0.02em]">
          {price}
        </span>
        <span className={cn("text-[13px]", muted)}>/ month</span>
      </span>
      <span className={cn("pl-7 text-[13px] leading-[1.5]", muted)}>
        {note}
      </span>
    </label>
  );
}

const inputClass = cn(
  "box-border h-12 w-full rounded-[10px] border border-[color:var(--nd-field-border)] bg-[var(--nd-input-bg)] px-3.5 text-[15px]",
  text,
  "placeholder:text-[color:var(--nd-muted)]",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#2563eb]",
);

/** What the line under the submit button says: what's missing, else what's next. */
export function submitNote(
  plan: SignupPlan,
  state: { allAccepted: boolean; hasName: boolean; validEmail: boolean },
): string {
  if (!state.allAccepted) return "Accept all three agreements to continue.";
  if (!state.hasName && !state.validEmail)
    return "Enter your name and work email to continue.";
  if (!state.hasName) return "Enter your name to continue.";
  if (!state.validEmail) return "Enter a valid work email to continue.";
  return plan === "free"
    ? "No payment method required. We'll email you a link to finish creating your account."
    : "You'll pay on Stripe's secure checkout. By continuing, you authorize NoteDoctor.AI to charge your payment method for the subscription fees.";
}

export function SignUpForm({
  limits,
  initialPlan = "free",
  initialEmail = "",
  initialName = "",
  goToCheckout = (url: string) => window.location.assign(url),
}: {
  limits: Limits;
  initialPlan?: SignupPlan;
  initialEmail?: string;
  initialName?: string;
  /** Leaves for Stripe Checkout. A prop so tests can observe it. */
  goToCheckout?: (url: string) => void;
}) {
  const [plan, setPlan] = useState<SignupPlan>(initialPlan);
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [accepted, setAccepted] = useState([false, false, false]);
  const [openDoc, setOpenDoc] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<React.ReactNode>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const sentHeading = useRef<HTMLHeadingElement>(null);

  const isFree = plan === "free";
  const count = accepted.filter(Boolean).length;
  const allAccepted = count === AGREEMENTS.length;
  const hasName = name.trim().length > 0;
  const validEmail = EMAIL_RE.test(email.trim());
  const canSubmit = allAccepted && hasName && validEmail && !submitting;
  const note = submitNote(plan, { allAccepted, hasName, validEmail });

  // Move focus to the confirmation so screen readers announce the swap.
  useEffect(() => {
    if (sentTo) sentHeading.current?.focus();
  }, [sentTo]);

  const choosePlan = (next: SignupPlan) => {
    setPlan(next);
    setError(null);
  };

  const setAcceptedAt = (i: number, value: boolean) =>
    setAccepted((prev) => prev.map((v, j) => (j === i ? value : v)));

  const startFree = async (cleanEmail: string, cleanName: string) => {
    const response = await fetch("/api/auth/free-signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: cleanEmail,
        name: cleanName,
        termsAccepted: true,
      }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || "Could not start your free account.");
    }
    setSentTo(cleanEmail);
  };

  const startCheckout = async (cleanEmail: string, cleanName: string) => {
    const response = await fetch("/api/stripe/create-checkout-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: cleanEmail, name: cleanName }),
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 409 && data?.code === "account_exists") {
      setError(
        <>
          An account with this email already exists.{" "}
          <Link href="/auth/login" className="underline">Sign in</Link> or{" "}
          <Link href="/auth/forgot-password" className="underline">
            reset your password
          </Link>.
        </>,
      );
      return;
    }
    if (!response.ok || !data.url) {
      throw new Error("Could not start checkout. Please try again.");
    }
    goToCheckout(data.url);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      if (isFree) await startFree(email.trim(), name.trim());
      else await startCheckout(email.trim(), name.trim());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong. Try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  let submitLabel = isFree ? "Create Free Account" : "Continue to Checkout";
  if (submitting)
    submitLabel = isFree ? "Creating your account…" : "Opening checkout…";

  return (
    <div className="mt-10 flex flex-wrap items-start gap-8">
      <div
        className={cn(
          "box-border min-w-0 flex-[1_1_520px] rounded-2xl border bg-[var(--nd-card)] p-6 [box-shadow:var(--nd-card-shadow)] sm:p-10",
          border,
        )}
      >
        {sentTo ? (
          <div role="status" className="flex flex-col items-start gap-[18px]">
            <span
              aria-hidden="true"
              className="box-border flex h-14 w-14 items-center justify-center rounded-full border border-[color:var(--nd-ok-border)] bg-[var(--nd-ok-dim)] text-[color:var(--nd-ok)]"
            >
              <Mail size={26} strokeWidth={1.8} />
            </span>
            <h2
              ref={sentHeading}
              tabIndex={-1}
              className="m-0 text-[28px] font-extrabold leading-[1.2] tracking-[-0.02em] outline-none"
            >
              Check Your Email
            </h2>
            <p
              className={cn(
                "m-0 max-w-[460px] text-[15px] leading-[1.65]",
                muted,
              )}
            >
              We sent a link to <strong className={text}>{sentTo}</strong>. Open
              it to verify your address and set your password.
            </p>
            <div
              className={cn(
                "flex items-start gap-2.5 rounded-[10px] border border-[color:var(--nd-blue-border)] bg-[var(--nd-blue-dim)] px-4 py-3.5 text-[13.5px] leading-[1.6]",
                text,
              )}
            >
              <Info
                aria-hidden="true"
                size={18}
                strokeWidth={1.8}
                className={cn("mt-0.5 flex-shrink-0", accent)}
              />
              <span>
                Open the link in this browser. It won&apos;t work on another
                device or browser.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSentTo(null)}
              className={cn(
                "h-11 cursor-pointer rounded-[9px] border bg-[var(--nd-surface)] px-[18px] text-sm font-semibold",
                border,
                text,
                linkFocus,
              )}
            >
              Use a different email
            </button>
            <p className={cn("m-0 text-[13px] leading-[1.55]", muted)}>
              Didn&apos;t get it? Check your spam folder, then try again in a
              minute.
            </p>
          </div>
        ) : (
          <form
            aria-label="Create your account"
            onSubmit={handleSubmit}
            noValidate
            className="m-0 flex flex-col gap-7"
          >
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend
                className={cn(
                  "mb-3 p-0 text-sm font-semibold leading-[1.5]",
                  text,
                )}
              >
                Choose a plan
              </legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <PlanOption
                  value="free"
                  checked={isFree}
                  onSelect={choosePlan}
                  title="Free"
                  badge="No credit card"
                  badgeClass="bg-[var(--nd-ok-dim)] text-[color:var(--nd-ok)]"
                  price="$0"
                  note={`${plural(limits.screenings, "screening")} a month`}
                />
                <PlanOption
                  value="paid"
                  checked={!isFree}
                  onSelect={choosePlan}
                  title="Pro"
                  badge="Unlimited"
                  badgeClass={cn("bg-[var(--nd-blue-dim)]", accent)}
                  price="$25"
                  note="+ $0.02 per AI screening call"
                />
              </div>
            </fieldset>

            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <label
                  htmlFor="su-name"
                  className="text-sm font-semibold leading-[1.5]"
                >
                  Display name
                </label>
                <input
                  id="su-name"
                  type="text"
                  autoComplete="name"
                  placeholder="Jane Smith"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className={inputClass}
                />
              </div>
              <div className="flex flex-col gap-2">
                <label
                  htmlFor="su-email"
                  className="text-sm font-semibold leading-[1.5]"
                >
                  Work email
                </label>
                <input
                  id="su-email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@yourpractice.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className={inputClass}
                />
              </div>
            </div>

            <div role="group" aria-labelledby="su-agreements">
              <div className="mb-1 flex items-baseline justify-between gap-3">
                <span
                  id="su-agreements"
                  className="text-sm font-semibold leading-[1.5]"
                >
                  Agreements
                </span>
                <span className={cn("text-[12.5px] font-medium", muted)}>
                  {count} of {AGREEMENTS.length} accepted
                </span>
              </div>
              <p className={cn("m-0 mb-3 text-[13px] leading-[1.55]", muted)}>
                Open each document and accept it at the bottom.
              </p>
              <div
                className={cn(
                  "flex flex-col overflow-hidden rounded-xl border",
                  border,
                )}
              >
                {AGREEMENTS.map((doc, i) => {
                  const Icon = doc.icon;
                  const done = accepted[i];
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => setOpenDoc(i)}
                      className={cn(
                        "flex w-full cursor-pointer items-center gap-3.5 border-0 bg-transparent px-4 py-3.5 text-left transition-colors hover:bg-[var(--nd-surface)]",
                        "focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#2563eb]",
                        i < AGREEMENTS.length - 1 && cn("border-b", border),
                        text,
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "box-border flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] border border-[color:var(--nd-blue-border)] bg-[var(--nd-blue-dim)]",
                          accent,
                        )}
                      >
                        <Icon size={18} strokeWidth={1.8} />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="text-sm font-semibold leading-[1.5]">
                          {doc.title}
                        </span>
                        <span
                          className={cn("text-[12.5px] leading-[1.55]", muted)}
                        >
                          {doc.description}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "flex-shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold leading-[1.5]",
                          done
                            ? "bg-[var(--nd-ok-dim)] text-[color:var(--nd-ok)]"
                            : cn("bg-[var(--nd-blue-dim)]", accent),
                        )}
                      >
                        {done ? "✓ Accepted" : "Review →"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <button
                type="submit"
                disabled={!canSubmit}
                aria-busy={submitting}
                className={cn(
                  "h-[52px] rounded-[9px] border-0 bg-[#2563eb] text-[15px] font-semibold text-white transition-colors",
                  linkFocus,
                  canSubmit
                    ? "cursor-pointer [box-shadow:var(--nd-btn-glow)] hover:bg-[#1d4ed8]"
                    : "cursor-not-allowed opacity-50",
                )}
              >
                {submitLabel}
              </button>
              {error && (
                <p
                  role="alert"
                  className="m-0 text-center text-[13px] font-medium leading-[1.55] text-[color:var(--nd-app-danger)]"
                >
                  {error}
                </p>
              )}
              <p
                aria-live="polite"
                className={cn(
                  "m-0 text-center text-[12.5px] leading-[1.55]",
                  muted,
                )}
              >
                {note}
              </p>
            </div>
          </form>
        )}
      </div>

      <PlanSummary plan={plan} limits={limits} />

      {AGREEMENTS.map((doc, i) => (
        <LegalDocumentModal
          key={`${doc.id}-${openDoc === i}`}
          isOpen={openDoc === i}
          onClose={() => setOpenDoc(null)}
          title={doc.title}
          content={doc.content}
          accepted={accepted[i]}
          onAcceptedChange={(value) => setAcceptedAt(i, value)}
          checkboxId={`${doc.id}-agreement`}
          checkboxLabel={`I have read and agree to the ${doc.title}`}
        />
      ))}
    </div>
  );
}
