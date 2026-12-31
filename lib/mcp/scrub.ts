import { normalizeNoteText } from "@/lib/phi/normalize";
import { redactPhi } from "@/lib/phi/redact";
import type { PhiCategory } from "@/lib/phi/types";

/**
 * De-identify the free text of a lookup before it reaches a retrieval tool.
 *
 * `run_prior_auth_screening` goes through `runAgent`, which redacts its user
 * turns. The lookup tools skip `runAgent`, and their text leaves this server:
 * `embedQuery` sends it to OpenAI for every search, and
 * `medicare_multi_search` also puts `treatment`, `diagnosis` or `query` into
 * the article and service-code selector prompts. It lands in cache keys, the
 * guideline RPC and the echoed `query` too. One pass here covers all of them.
 *
 * Same model-bound rules as every other path (`redactPhi`), so a "Parkinson"
 * that may be the diagnosis stays. Rule-based, not a guarantee.
 */

/**
 * The caller-typed text fields across the lookup schemas. Codes and `state`
 * are included because they are plain strings a caller can put anything in.
 * Document ids and `policyUrls` are not: they must match exactly to resolve.
 */
const TEXT_FIELDS = [
  "query",
  "treatment",
  "diagnosis",
  "payer",
  "domain",
  "state",
  "cpt",
  "icd10",
] as const;

type Counts = Partial<Record<PhiCategory, number>>;

/**
 * Remove identifiers from one value. They are dropped rather than replaced
 * with "[NAME]", because the search would treat that placeholder as a term.
 * When nothing else is left the placeholders stay, so the value is not empty.
 */
function scrubText(text: string, counts: Counts): string {
  const source = normalizeNoteText(text);
  const result = redactPhi(source);
  if (result.total === 0) return text;

  for (const [k, n] of Object.entries(result.counts)) {
    const c = k as PhiCategory;
    counts[c] = (counts[c] ?? 0) + (n ?? 0);
  }

  let kept = "";
  let cursor = 0;
  for (const span of result.spans) {
    kept += `${source.slice(cursor, span.start)} `;
    cursor = span.end;
  }
  // Tidy the gap: single spaces, and no comma or colon left at either end.
  kept = (kept + source.slice(cursor))
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:]+|[\s,;:]+$/g, "");
  return /[a-z0-9]/i.test(kept) ? kept : result.redacted;
}

/** A copy of `args` with its text fields de-identified. Logs counts only. */
export function scrubLookupArgs<T>(args: T): T {
  if (!args || typeof args !== "object") return args;

  const counts: Counts = {};
  const out = { ...args } as Record<string, unknown>;
  for (const field of TEXT_FIELDS) {
    const value = out[field];
    if (typeof value === "string") {
      out[field] = scrubText(value, counts);
    } else if (Array.isArray(value)) {
      out[field] = value.map((v) =>
        typeof v === "string" ? scrubText(v, counts) : v,
      );
    }
  }

  const total = Object.values(counts).reduce((sum, n) => sum + (n ?? 0), 0);
  if (total > 0) {
    console.warn(`[MCP] removed ${total} identifier(s) from lookup text`, counts);
  }
  return out as T;
}
