import { createElement, type ReactElement } from "react";
import type { DocumentProps } from "@react-pdf/renderer";
import type { PartialPriorAuthArtifact } from "@/lib/priorAuth/artifactSchema";

/**
 * Browser-side PDF download for the report's "Export PDF" action.
 *
 * Uses `pdf().toBlob()`, the browser API. Client bundles resolve
 * `@react-pdf/renderer` to its `browser` build, where `renderToBuffer` is a
 * stub that throws "renderToBuffer is a Node specific API", so a download
 * built on it fails before a byte is written.
 *
 * The renderer and the document are imported on demand: neither belongs in
 * the bundle of a page that may never export.
 */
export async function downloadPdf(
  document: ReactElement,
  fileName: string,
): Promise<void> {
  const { pdf } = await import("@react-pdf/renderer");
  const blob = await pdf(document as ReactElement<DocumentProps>).toBlob();
  saveBlob(blob, fileName);
}

/**
 * The report as a PDF file: what Export PDF previews, prints and saves.
 *
 * Pass the artifact the reviewer sees, with their documentation checkbox
 * overrides applied (`applyDocChecks`); the PDF document runs its own PHI
 * scrub.
 */
export async function renderArtifactPdf(
  artifact: PartialPriorAuthArtifact,
  generatedAt: string = exportDate(),
): Promise<Blob> {
  const [{ pdf }, { default: ArtifactPdfDocument }] = await Promise.all([
    import("@react-pdf/renderer"),
    import("@/components/pdf/ArtifactPdfDoc"),
  ]);
  const document = createElement(ArtifactPdfDocument, {
    artifact,
    generatedAt,
  });
  return pdf(document as ReactElement<DocumentProps>).toBlob();
}

/** Renders the report and saves it, named after its title. */
export async function downloadArtifactPdf(
  artifact: PartialPriorAuthArtifact,
  generatedAt: string = exportDate(),
): Promise<void> {
  const blob = await renderArtifactPdf(artifact, generatedAt);
  saveBlob(blob, artifactFileName(artifact.title));
}

/** "December 19, 2026" — the date line the PDF header prints. */
export function exportDate(now: Date = new Date()): string {
  return now.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/** "Prior Authorization Summary for MRI…" → "prior-authorization-summary-for-mri…-2026-12-19.pdf" */
export function artifactFileName(
  title?: string,
  now: Date = new Date(),
): string {
  const base = (title && kebab(title)) || "prior-auth-report";
  const date = now.toISOString().slice(0, 10);
  return `${base}-${date}.pdf`;
}

function kebab(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Hands `blob` to the browser as a download named `fileName`. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = window.document.createElement("a");
  a.href = url;
  a.download = fileName;
  window.document.body.appendChild(a);
  a.click();
  a.remove();
  // Some browsers start the download after click() returns; revoking the URL
  // synchronously can cancel it.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
