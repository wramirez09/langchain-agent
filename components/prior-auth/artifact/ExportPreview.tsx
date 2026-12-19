"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ArrowLeft, Download, LoaderCircle, Printer } from "lucide-react";
import { cn } from "@/utils/cn";
import {
  artifactFileName,
  renderArtifactPdf,
  saveBlob,
} from "@/components/pdf/downloadPdf";
import type { PartialPriorAuthArtifact } from "@/lib/priorAuth/artifactSchema";
import { BTN, PRIMARY, SECONDARY } from "./reportButtons";

type Pdf =
  | { status: "loading" }
  | { status: "ready"; blob: Blob; url: string }
  | { status: "error" };

/**
 * Export PDF's preview: the report as the file it will be saved as, full
 * screen over the app, with Back to report, Print and Download PDF.
 *
 * The page area is the browser's own view of the real PDF (a blob: frame,
 * which the app's CSP allows for this), so the preview, the print and the
 * download are one file. Where the browser can't show a PDF in the page
 * (most phones), it says so and Download still works.
 *
 * `artifact` is fixed while the preview is open: ReportActions takes it,
 * with the reviewer's checkbox ticks applied, when Export PDF is clicked.
 * Null closes the preview, and focus goes back to `returnFocusRef`: the
 * button that opened it is not a Radix trigger, so Radix can't find it.
 */
export function ExportPreview({
  artifact,
  onClose,
  returnFocusRef,
}: {
  artifact: PartialPriorAuthArtifact | null;
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  return (
    <DialogPrimitive.Root
      open={artifact !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          className="fixed inset-0 z-50 flex flex-col bg-slate-200 text-foreground focus:outline-none dark:bg-slate-900"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocusRef?.current?.focus();
          }}
        >
          {artifact ? <Preview artifact={artifact} /> : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Preview({ artifact }: { artifact: PartialPriorAuthArtifact }) {
  const [pdf, setPdf] = useState<Pdf>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [frameLoaded, setFrameLoaded] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);

  // Mounted while the preview is open: make the file, and let it go on close.
  useEffect(() => {
    let live = true;
    let url: string | undefined;
    renderArtifactPdf(artifact).then(
      (blob) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        setPdf({ status: "ready", blob, url });
      },
      (err: unknown) => {
        if (!live) return;
        console.error("PDF preview failed:", err);
        setPdf({ status: "error" });
      },
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [artifact, attempt]);

  const ready = pdf.status === "ready" ? pdf : null;
  // False on most phones, which offer the file instead of showing it.
  const inline =
    typeof navigator === "undefined" || navigator.pdfViewerEnabled !== false;

  const retry = () => {
    setPdf({ status: "loading" });
    setFrameLoaded(false);
    setAttempt((n) => n + 1);
  };

  const download = () => {
    if (ready) saveBlob(ready.blob, artifactFileName(artifact.title));
  };

  const print = () => {
    if (!ready) return;
    try {
      const view = frameRef.current?.contentWindow;
      if (!inline || !view) throw new Error("No PDF view in the page");
      view.focus();
      view.print();
    } catch {
      // Some PDF views refuse a print from the page (Firefox's runs apart
      // from it); the file in a tab of its own prints from there.
      window.open(ready.url, "_blank", "noopener");
    }
  };

  return (
    <>
      <header className="flex min-h-[64px] shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-border bg-card px-6 py-3">
        <div className="flex min-w-0 items-center gap-4">
          <DialogPrimitive.Close className={cn(BTN, SECONDARY)}>
            <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
            Back to report
          </DialogPrimitive.Close>
          <div className="flex min-w-0 flex-col">
            <DialogPrimitive.Title className="text-sm font-semibold text-foreground">
              Export PDF
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="text-xs text-muted-foreground">
              Preview of the report as it will be saved
            </DialogPrimitive.Description>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={print}
            disabled={!ready || (inline && !frameLoaded)}
            className={cn(BTN, SECONDARY)}
          >
            <Printer
              size={14}
              strokeWidth={2}
              aria-hidden="true"
              className="text-muted-foreground"
            />
            Print
          </button>
          <button
            type="button"
            onClick={download}
            disabled={!ready}
            className={cn(BTN, PRIMARY)}
          >
            <Download size={14} strokeWidth={2} aria-hidden="true" />
            Download PDF
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {ready && inline ? (
          <iframe
            ref={frameRef}
            title="PDF preview"
            // The header has Print and Download, so the viewer's own
            // toolbar would only repeat them.
            src={`${ready.url}#toolbar=0&navpanes=0`}
            onLoad={() => setFrameLoaded(true)}
            className="h-full w-full border-0"
          />
        ) : (
          <div className="flex flex-1 justify-center overflow-auto px-4 pb-12 pt-8">
            <div className="flex aspect-[8.5/11] w-[816px] max-w-full flex-col items-center justify-center gap-3 rounded bg-card p-8 text-center shadow-md">
              {pdf.status === "loading" ? (
                <p
                  role="status"
                  className="flex items-center gap-2 text-sm text-muted-foreground"
                >
                  <LoaderCircle
                    size={16}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                  Preparing the PDF…
                </p>
              ) : pdf.status === "error" ? (
                <>
                  <p role="alert" className="text-sm text-foreground">
                    Couldn&rsquo;t prepare the PDF.
                  </p>
                  <button
                    type="button"
                    onClick={retry}
                    className={cn(BTN, SECONDARY)}
                  >
                    Try again
                  </button>
                </>
              ) : (
                <p className="max-w-sm text-sm text-muted-foreground">
                  This browser can&rsquo;t show the PDF here. Download PDF saves
                  it to open in your PDF app.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
