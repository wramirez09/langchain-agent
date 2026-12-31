"use client";

import React, { useEffect, useRef, useState } from "react";
import { cn } from "@/utils/cn";
import { parseArtifactText } from "@/lib/priorAuth/extractArtifact";
import { redactArtifact } from "@/lib/priorAuth/redactArtifact";
import { showOnce } from "@/lib/priorAuth/showOnce";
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
import { PhiNoticeToast } from "./PhiNoticeToast";
import { ReportActions } from "./ReportActions";

// Moved to lib so non-client modules (PDF export) can share it; re-exported
// here so existing imports keep working.
export { looksLikeArtifact } from "@/lib/priorAuth/extractArtifact";

export function PriorAuthArtifact({
  raw,
  streaming = false,
  withNav = false,
  messageId,
  withActions = false,
  onAskFollowUp,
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

  // What the cards render: no passage twice. The actions keep the full report.
  const shown = showOnce(data);

  const summaryDone = has(data.summary) && has(data.summary?.rationale);

  // Order, ids, and presence conditions come from the shared manifest so the
  // PDF numbers its sections identically. Numbering is derived from what's
  // present (stable because the JSON streams top-down in this order).
  const renderers: Record<ArtifactSectionId, (i: number) => React.ReactNode> = {
    overview: (i) => <RequestOverviewCard id="overview" index={i} ov={shown.requestOverview} />,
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
      <MedicarePoliciesCard id="medicare" index={i} policies={shown.medicarePolicies} />
    ),
    criteria: (i) => (
      <CriteriaCard id="criteria" index={i} criteria={shown.medicalNecessityCriteria} />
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

  const body = withNav ? (
    <ArtifactWithNav navItems={builders.map((b) => ({ id: b.id, nav: b.nav }))}>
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

// The determination is on the report itself (its status pill), so the nav
// carries only the section list.
function ArtifactWithNav({
  navItems,
  children,
}: {
  navItems: Array<{ id: string; nav: string }>;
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
      </aside>
      {children}
    </div>
  );
}
