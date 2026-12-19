"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { Copy, FileDown, MessageSquarePlus } from "lucide-react";
import { cn } from "@/utils/cn";
import { useOptionalPriorAuthDocChecks } from "@/components/providers/PriorAuthProvider";
import { applyDocChecks } from "@/lib/priorAuth/docChecks";
import { renderSummaryText } from "@/lib/priorAuth/summaryText";
import type { PartialPriorAuthArtifact } from "@/lib/priorAuth/artifactSchema";
// Light: the PDF renderer and document load inside it, once it opens.
import { ExportPreview } from "./ExportPreview";
import { BTN, PRIMARY, SECONDARY } from "./reportButtons";

/**
 * The report's own actions, under its header on the Report tab: preview and
 * save it as a PDF, copy its summary, or go back to the conversation with a
 * question.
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
  // What the export preview shows, taken when it opens; null while closed.
  const [exported, setExported] = useState<PartialPriorAuthArtifact | null>(
    null,
  );
  const exportRef = useRef<HTMLButtonElement>(null);
  const summary = renderSummaryText(artifact);

  const handleExport = () => {
    const overrides = messageId ? docChecks?.docChecks[messageId] : undefined;
    setExported(applyDocChecks(artifact, overrides));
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
        ref={exportRef}
        type="button"
        onClick={handleExport}
        disabled={streaming}
        aria-haspopup="dialog"
        className={cn(BTN, PRIMARY)}
      >
        <FileDown size={14} strokeWidth={1.75} aria-hidden="true" />
        Export PDF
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
      <ExportPreview
        artifact={exported}
        onClose={() => setExported(null)}
        returnFocusRef={exportRef}
      />
    </div>
  );
}
