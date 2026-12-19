"use client";

import { toast } from "sonner";
import { Copy, FileDown, MessageSquarePlus } from "lucide-react";
import { cn } from "@/utils/cn";
import { useShowAppView } from "@/components/providers/AppViewContext";
import { renderSummaryText } from "@/lib/priorAuth/summaryText";
import type { PartialPriorAuthArtifact } from "@/lib/priorAuth/artifactSchema";
import { BTN, PRIMARY, SECONDARY } from "./reportButtons";

/**
 * The report's own actions, under its header on the Report tab: open it as a
 * PDF, copy its summary, or go back to the conversation with a question.
 *
 * Export PDF opens the app's existing Export view, which previews the latest
 * report as a PDF (with the reviewer's documentation ticks applied) in the
 * browser's PDF viewer, where it can be saved or printed. Outside the app
 * shell there is no Export view to open, so the button isn't shown.
 *
 * `artifact` is the one on screen (already through `redactArtifact`).
 */
export function ReportActions({
  artifact,
  streaming = false,
  onAskFollowUp,
}: {
  artifact: PartialPriorAuthArtifact;
  streaming?: boolean;
  onAskFollowUp?: () => void;
}) {
  const showView = useShowAppView();
  const summary = renderSummaryText(artifact);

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
      {showView ? (
        <button
          type="button"
          onClick={() => showView("export")}
          disabled={streaming}
          className={cn(BTN, PRIMARY)}
        >
          <FileDown size={14} strokeWidth={1.75} aria-hidden="true" />
          Export PDF
        </button>
      ) : null}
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
