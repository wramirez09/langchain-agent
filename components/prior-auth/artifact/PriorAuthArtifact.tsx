"use client";

import React, { useEffect, useRef, useState } from "react";
import { cn } from "@/utils/cn";
import { parseArtifactText } from "@/lib/priorAuth/extractArtifact";
import { redactArtifact } from "@/lib/priorAuth/redactArtifact";
import type { Determination } from "@/lib/priorAuth/artifactSchema";
import {
  ARTIFACT_SECTIONS,
  has,
  type ArtifactSectionId,
} from "@/lib/priorAuth/artifactSections";
import { ArtifactSkeleton, SectionSkeleton } from "./ArtifactSkeleton";
import {
  Header,
  RequestOverviewCard,
  ClinicalContextCard,
  PaRequiredCard,
  MedicarePoliciesCard,
  CriteriaCard,
  CodesCard,
  DocumentationCard,
  LimitationsCard,
  SummaryCard,
  DisclaimerBlock,
  ArtifactReviewProvider,
} from "./ArtifactSections";
import type { ArtifactReview } from "@/lib/priorAuth/review/types";
import { cleanItems } from "@/lib/priorAuth/reviewItems";
import { PhiNoticeToast } from "./PhiNoticeToast";
import { ReportActions } from "./ReportActions";

// Moved to lib so non-client modules (PDF export) can share it; re-exported
// here so existing imports keep working.
export { looksLikeArtifact } from "@/lib/priorAuth/extractArtifact";

const DET_SHORT: Record<Determination, string> = {
  meets_criteria: "Meets criteria",
  conditional: "Conditional",
  more_info_needed: "More info needed",
  likely_denial: "Likely denial",
  not_supported: "Not supported",
};

export function PriorAuthArtifact({
  raw,
  streaming = false,
  withNav = false,
  messageId,
  withActions = false,
  onAskFollowUp,
  onAddMissingDetails,
}: {
  raw: string;
  streaming?: boolean;
  /** Output-tab only: render the sticky left-side TOC + scroll-spy. */
  withNav?: boolean;
  /**
   * Id of the chat message this artifact came from. Enables persistent,
   * per-message documentation checkbox toggles that flow into the PDF export.
   */
  messageId?: string;
  /** Output-tab only: Export PDF / Copy Summary / Ask a Follow-up row. */
  withActions?: boolean;
  /** Shows "Ask a Follow-up" in the action row. */
  onAskFollowUp?: () => void;
  /** Shows "Add Missing Details" in the nav's Determination box. */
  onAddMissingDetails?: () => void;
}) {
  const parsed = parseArtifactText(raw);
  // The model can copy a patient's name from the request into any field, so
  // every render -- streaming partials included -- goes through the same scrub
  // as the MCP report before anything reaches the screen.
  const data =
    parsed && typeof parsed === "object"
      ? redactArtifact(parsed, { notice: false }).artifact
      : parsed;

  if (!data || typeof data !== "object") {
    return streaming ? <ArtifactSkeleton /> : null;
  }

  const summaryDone = has(data.summary) && has(data.summary?.rationale);

  // Order, ids, and presence conditions come from the shared manifest so the
  // PDF numbers its sections identically. Numbering is derived from what's
  // present (stable because the JSON streams top-down in this order).
  const renderers: Record<ArtifactSectionId, (i: number) => React.ReactNode> = {
    overview: (i) => <RequestOverviewCard id="overview" index={i} ov={data.requestOverview} />,
    context: (i) => <ClinicalContextCard id="context" index={i} ov={data.requestOverview} />,
    authorization: (i) => (
      <PaRequiredCard
        id="authorization"
        index={i}
        value={data.priorAuthRequired}
        rationale={data.priorAuthRationale}
      />
    ),
    medicare: (i) => (
      <MedicarePoliciesCard id="medicare" index={i} policies={data.medicarePolicies} />
    ),
    criteria: (i) => (
      <CriteriaCard id="criteria" index={i} criteria={data.medicalNecessityCriteria} />
    ),
    codes: (i) => <CodesCard id="codes" index={i} codes={data.relevantCodes} />,
    documentation: (i) => (
      <DocumentationCard
        id="documentation"
        index={i}
        groups={data.requiredDocumentation}
        messageId={messageId}
      />
    ),
    limitations: (i) => <LimitationsCard id="limitations" index={i} items={data.limitations} />,
    summary: (i) => <SummaryCard id="summary" index={i} summary={data.summary} />,
  };

  const builders = ARTIFACT_SECTIONS.filter((s) => s.present(data)).map((s) => ({
    id: s.id,
    nav: s.nav,
    render: renderers[s.id],
  }));

  const doc = (
    <div className="min-w-0">
      {/* Renders nothing; announces `phiNotice` once per run. Mounted inside
          the document so it is torn down with the artifact it belongs to. */}
      <PhiNoticeToast notice={data.phiNotice} messageId={messageId} />
      <Header
        data={data}
        actions={
          withActions ? (
            <ReportActions
              artifact={data}
              messageId={messageId}
              streaming={streaming}
              onAskFollowUp={onAskFollowUp}
            />
          ) : null
        }
      />
      <div className="flex flex-col gap-[18px]">
        {builders.map((b, i) => (
          <React.Fragment key={b.id}>{b.render(i + 1)}</React.Fragment>
        ))}
        {streaming && !summaryDone && <SectionSkeleton lines={2} />}
      </div>
      {has(data.disclaimer) && <div className="mt-[18px]"><DisclaimerBlock disclaimer={data.disclaimer} /></div>}
    </div>
  );

  const det = data.summary?.determination as Determination | undefined;
  // Counted only once the stream is done: mid-stream the list is still
  // growing, and a number that ticks up reads as noise.
  const missingCount = streaming ? 0 : cleanItems(data.summary?.missingItems).length;
  const body = withNav ? (
    <ArtifactWithNav
      navItems={builders.map((b) => ({ id: b.id, nav: b.nav }))}
      determination={det}
      missingCount={missingCount}
      onAddMissingDetails={onAddMissingDetails}
    >
      {doc}
    </ArtifactWithNav>
  ) : (
    doc
  );

  // Findings reach the individual cards through context rather than being
  // threaded down as props — the cards take indexed-access artifact slices, so
  // adding a review prop to each would touch every signature.
  return (
    <ArtifactReviewProvider review={data.review as ArtifactReview | undefined}>
      {body}
    </ArtifactReviewProvider>
  );
}

function ArtifactWithNav({
  navItems,
  determination,
  missingCount = 0,
  onAddMissingDetails,
  children,
}: {
  navItems: Array<{ id: string; nav: string }>;
  determination?: Determination;
  /** `summary.missingItems` count; 0 hides the line and the button. */
  missingCount?: number;
  onAddMissingDetails?: () => void;
  children: React.ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const key = navItems.map((n) => n.id).join(",");

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const els = root.querySelectorAll<HTMLElement>("section[id]");
    if (!els.length) return;
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) setActiveId(e.target.id);
        });
      },
      { rootMargin: "-15% 0px -75% 0px", threshold: 0 },
    );
    els.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [key]);

  return (
    <div
      ref={rootRef}
      className="grid grid-cols-1 items-start gap-7 lg:grid-cols-[236px_minmax(0,1fr)]"
    >
      <aside className="sticky top-4 hidden lg:block">
        <div className="px-3 pb-2.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
          On this page
        </div>
        <nav className="flex flex-col gap-px">
          {navItems.map((n, i) => {
            // Before any section has intersected (fresh mount / scrolled to
            // top), default the highlight to the first section — Request
            // Overview when present.
            const active = (activeId ?? navItems[0]?.id) === n.id;
            return (
              <a
                key={n.id}
                href={`#${n.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  setActiveId(n.id);
                  const el = rootRef.current?.ownerDocument.getElementById(n.id);
                  if (!el) return;
                  el.scrollIntoView({ behavior: "smooth", block: "start" });
                  // Replay the highlight pulse on every click (force reflow so
                  // the animation re-triggers even on the same target).
                  el.classList.remove("nd-flash");
                  void el.offsetWidth;
                  el.classList.add("nd-flash");
                }}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors",
                  active
                    ? "bg-card text-primary shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_28px_-18px_rgba(16,24,40,0.18)]"
                    : "text-muted-foreground hover:bg-card hover:text-foreground",
                )}
              >
                <span
                  className={cn(
                    "w-[18px] flex-none text-center text-[11px] font-semibold tabular-nums",
                    active ? "text-primary" : "text-faint",
                  )}
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                {n.nav}
              </a>
            );
          })}
        </nav>
        {determination ? (
          <div className="mt-4 rounded-[11px] border border-primary/20 bg-primary/10 px-3.5 py-3">
            <div className="mb-1 text-xs text-muted-foreground">Determination</div>
            <div className="text-sm font-bold text-primary">
              {DET_SHORT[determination] ?? determination}
            </div>
            {missingCount > 0 ? (
              <p className="mt-1.5 text-xs leading-snug text-foreground-soft">
                {missingCount === 1
                  ? "1 detail is missing from the request."
                  : `${missingCount} details are missing from the request.`}
              </p>
            ) : null}
            {missingCount > 0 && onAddMissingDetails ? (
              <button
                type="button"
                onClick={onAddMissingDetails}
                className="mt-2.5 inline-flex h-8 w-full items-center justify-center rounded-lg border border-border bg-card text-xs font-medium text-foreground shadow-sm transition-colors hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Add Missing Details
              </button>
            ) : null}
          </div>
        ) : null}
      </aside>
      {children}
    </div>
  );
}
