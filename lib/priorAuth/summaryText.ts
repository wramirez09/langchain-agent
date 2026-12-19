import type {
  Determination,
  PartialPriorAuthArtifact,
} from "@/lib/priorAuth/artifactSchema";
import {
  DETERMINATION_LABEL,
  determinationText,
} from "@/lib/priorAuth/artifactPresentation";
import { cleanItems } from "@/lib/priorAuth/reviewItems";

/** The same caveat the report card and the PDF close on. */
export const VERIFY_LINE =
  "Always verify with payer portal guidelines prior to submission.";

/**
 * The report's Summary section as plain text, for the "Copy Summary" action:
 * clinicians paste it into payer portals and EHR fields, which take plain
 * text, so no markdown. The full report already has its own copy path
 * (`renderPriorAuthMarkdown`).
 *
 * Pass the artifact the screen shows (already through `redactArtifact`), so
 * what lands on the clipboard is what the user just read. Returns "" when
 * there is nothing to copy yet.
 */
export function renderSummaryText(a: PartialPriorAuthArtifact): string {
  const s = a.summary;

  const det = s?.determination as Determination | undefined;
  const phrase = s?.determinationLabel?.trim() ?? "";
  const determination =
    det && DETERMINATION_LABEL[det]
      ? determinationText({ determination: det, determinationLabel: phrase })
      : phrase;
  const rationale = s?.rationale?.trim() ?? "";
  const items = cleanItems(s?.missingItems);

  // A title alone is not a summary.
  if (!determination && !rationale && items.length === 0) return "";

  const blocks: string[][] = [];
  const head = [
    a.title?.trim(),
    determination && `Determination: ${determination}`,
  ];
  blocks.push(head.filter((l): l is string => Boolean(l)));
  if (rationale) blocks.push([rationale]);
  if (items.length > 0) {
    blocks.push(["To strengthen the request:", ...items.map((t) => `- ${t}`)]);
  }
  blocks.push([VERIFY_LINE]);

  return blocks
    .filter((b) => b.length > 0)
    .map((b) => b.join("\n"))
    .join("\n\n");
}
