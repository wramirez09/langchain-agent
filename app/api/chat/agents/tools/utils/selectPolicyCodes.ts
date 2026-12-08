import { contentTokens } from "@/lib/priorAuth/backfillCodes";
import type { ExtractedPolicyDetails } from "./policyDetailTypes";

/**
 * Trim a Medicare document's ICD-10 list to the codes that fit the request.
 *
 * A billing article's covered-code list can run past a thousand rows (article
 * 56729 has 1,060). Handing all of them to the model costs ~60KB of context
 * and buries the handful that match. So when the list is longer than `max`, we
 * keep the best-scoring codes against the request and say how many we left
 * out. Short lists pass through untouched.
 *
 * Scoring, highest first:
 *  - the user supplied this exact code;
 *  - the code shares a category (first three characters) with a supplied code;
 *  - shared content words with the diagnosis (weight 2) and treatment (weight 1).
 *
 * A code that scores zero is never used as filler. An unrelated code in the
 * report reads as a recommendation; an honest "none of the N codes matched"
 * note does not.
 */

export const MAX_ICD10_CODES = 25;

export interface CodeSelectionHint {
  diagnosis?: string;
  treatment?: string;
  icd10?: string[];
}

type Code = ExtractedPolicyDetails["icd10Codes"][number];

function normalizeCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** contentTokens plus a light plural fold, so "fractures" meets "fracture". */
function tokens(text: string | undefined): Set<string> {
  const out = new Set<string>();
  for (const t of contentTokens(text ?? "")) {
    out.add(t.length > 4 && t.endsWith("s") ? t.slice(0, -1) : t);
  }
  return out;
}

function overlap(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const t of a) if (b.has(t)) n++;
  return n;
}

export function selectPolicyCodes(
  details: ExtractedPolicyDetails,
  hint: CodeSelectionHint = {},
  max: number = MAX_ICD10_CODES,
): ExtractedPolicyDetails {
  const all = details.icd10Codes ?? [];
  if (all.length <= max) return details;

  const supplied = new Set((hint.icd10 ?? []).map(normalizeCode).filter(Boolean));
  const categories = new Set([...supplied].map((c) => c.slice(0, 3)));
  const diagnosisTokens = tokens(hint.diagnosis);
  const treatmentTokens = tokens(hint.treatment);
  const hasHint =
    supplied.size > 0 || diagnosisTokens.size > 0 || treatmentTokens.size > 0;

  if (!hasHint) {
    return {
      ...details,
      icd10Codes: all.slice(0, max),
      icd10CodesNote:
        `Showing the first ${max} of ${all.length} covered ICD-10 codes in CMS order; ` +
        `no diagnosis was given to rank them.`,
    };
  }

  // NCD and LCD codes are regex-lifted from policy text and carry no
  // descriptor, so word overlap would score every one of them zero and the
  // list would come back empty. Without descriptors we cannot rank; keep the
  // head of the list rather than drop codes the policy itself names.
  if (supplied.size === 0 && !all.some((c) => c.description?.trim())) {
    return {
      ...details,
      icd10Codes: all.slice(0, max),
      icd10CodesNote:
        `Showing the first ${max} of ${all.length} ICD-10 codes named in the policy text; ` +
        `they carry no descriptions, so they could not be ranked against the diagnosis.`,
    };
  }

  const scored = all
    .map((code: Code, index) => {
      const key = normalizeCode(code.code);
      const descTokens = tokens(code.description);
      const score =
        (supplied.has(key) ? 100 : 0) +
        (categories.has(key.slice(0, 3)) ? 10 : 0) +
        2 * overlap(diagnosisTokens, descTokens) +
        overlap(treatmentTokens, descTokens);
      return { code, index, score };
    })
    .filter((s) => s.score > 0)
    // Stable on ties: CMS order groups related codes together.
    .sort((a, b) => b.score - a.score || a.index - b.index);

  const kept = scored.slice(0, max).map((s) => s.code);
  const icd10CodesNote =
    kept.length === 0
      ? `None of the ${all.length} covered ICD-10 codes in this document matched the ` +
        `request's diagnosis; this document may not cover the requested condition.`
      : `Showing ${kept.length} of ${all.length} covered ICD-10 codes, ` +
        `ranked by relevance to the request's diagnosis.`;

  return { ...details, icd10Codes: kept, icd10CodesNote };
}
