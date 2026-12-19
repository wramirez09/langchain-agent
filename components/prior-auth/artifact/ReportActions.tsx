"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Copy, FileDown, LoaderCircle, MessageSquarePlus } from "lucide-react";
import { cn } from "@/utils/cn";
import { useOptionalPriorAuthDocChecks } from "@/components/providers/PriorAuthProvider";
// Light: the renderer and the PDF document load inside it, on click.
import { downloadArtifactPdf } from "@/components/pdf/downloadPdf";
import { applyDocChecks } from "@/lib/priorAuth/docChecks";
import { renderSummaryText } from "@/lib/priorAuth/summaryText";
import type { PartialPriorAuthArtifact } from "@/lib/priorAuth/artifactSchema";

// Icons are sized with lucide's `size` prop: Tailwind 3.3 has no `size-*`.
const BTN =
  "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";
const PRIMARY = "bg-blue-600 text-white shadow-sm hover:bg-blue-700";
const SECONDARY =
  "border border-border bg-card text-foreground shadow-sm hover:bg-accent";

/**
 * The report's own actions, under its header on the Report tab: download it,
 * copy its summary, or go back to the conversation with a question.
 *
 * `artifact` is the one on screen (already through `redactArtifact`). The
 * PDF gets the reviewer's documentation checkbox overrides, keyed the same
 * way the on-screen checkboxes are, so the file matches what they ticked.
 */
export function ReportActions({
  artifact,
  messageId,
  streaming = false,
  onAskFollowUp,
}: {
  artifact: PartialPriorAuthArtifact;
  messageId?: string;
  streaming?: boolean;
  onAskFollowUp?: () => void;
}) {
  const docChecks = useOptionalPriorAuthDocChecks();
  const [exporting, setExporting] = useState(false);
  const summary = renderSummaryText(artifact);

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const overrides = messageId ? docChecks?.docChecks[messageId] : undefined;
      await downloadArtifactPdf(applyDocChecks(artifact, overrides));
    } catch (err) {
      console.error("PDF export failed:", err);
      toast.error("Could not export the PDF");
    } finally {
      setExporting(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(summary);
      toast.success("Summary copied");
    } catch {
      toast.error("Could not copy the summary");
    }
  };

  return (
    <div className="mt-3.5 flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={handleExport}
        disabled={streaming || exporting}
        className={cn(BTN, PRIMARY)}
      >
        {exporting ? (
          <LoaderCircle
            size={14}
            className="animate-spin"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        ) : (
          <FileDown size={14} strokeWidth={1.75} aria-hidden="true" />
        )}
        {exporting ? "Exporting…" : "Export PDF"}
      </button>
      <button
        type="button"
        onClick={handleCopy}
        disabled={streaming || !summary}
        className={cn(BTN, SECONDARY)}
      >
        <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
        Copy Summary
      </button>
      {onAskFollowUp ? (
        <button
          type="button"
          onClick={onAskFollowUp}
          disabled={streaming}
          className={cn(BTN, SECONDARY)}
        >
          <MessageSquarePlus size={14} strokeWidth={1.75} aria-hidden="true" />
          Ask a Follow-up
        </button>
      ) : null}
    </div>
  );
}
