import { StructuredTool } from "@langchain/core/tools";
import {
  MedicareSearchInputSchema,
  MedicareSearchInput,
  normalizeCodes,
} from "./utils/medicareSearchTypes";
import { NCDCoverageSearchTool } from "./NCDCoverageSearchTool";
import { localLcdSearchTool } from "./localLcdSearchTool";
import { localCoverageArticleSearchTool } from "./localArticleSearchTool";
import { cmsCoverageApiClient } from "./utils/cmsCoverageApiClient";
import { selectPolicyCodes } from "./utils/selectPolicyCodes";
import type { ExtractedPolicyDetails } from "./utils/policyDetailTypes";

/**
 * The covered codes of the best-matching billing article, attached to the
 * search result so the agent has codes without having to open the article.
 *
 * Production runs showed the agent opening NCDs and never an article, even
 * when told to prefer one. NCDs carry no code lists in the CMS API, so every
 * Medicare screening came back without codes. Fetching here takes that choice
 * away from the model. Same object shape as `medicare_policy_detail`, so the
 * evidence index and the backfill read it with the code they already have.
 */
export interface ArticleCodes {
  documentType: "article";
  documentId: string;
  documentVersion: number;
  title: string;
  url?: string;
  score?: number;
  icd10Codes: ExtractedPolicyDetails["icd10Codes"];
  icd10CodesNote?: string;
  cptCodes: ExtractedPolicyDetails["cptCodes"];
}

interface LcaMatch {
  title?: unknown;
  documentId?: unknown;
  documentVersion?: unknown;
  score?: unknown;
  url?: unknown;
  matchedOn?: unknown;
}

/** First LCA match with a usable id that is not about another body region. */
export function pickArticle(lca: unknown): LcaMatch | null {
  const matches = (lca as { topMatches?: unknown })?.topMatches;
  if (!Array.isArray(matches)) return null;
  for (const m of matches as LcaMatch[]) {
    if (!m || typeof m !== "object") continue;
    const mismatch =
      Array.isArray(m.matchedOn) && m.matchedOn.includes("anatomy:mismatch");
    if (mismatch) continue;
    if (typeof m.documentId !== "string" || !m.documentId) continue;
    if (typeof m.documentVersion !== "number" || !Number.isFinite(m.documentVersion)) {
      continue;
    }
    return m;
  }
  return null;
}

export async function fetchArticleCodes(
  lca: unknown,
  input: MedicareSearchInput,
): Promise<ArticleCodes | null> {
  const match = pickArticle(lca);
  if (!match) return null;
  const documentId = match.documentId as string;
  const documentVersion = match.documentVersion as number;

  let details: ExtractedPolicyDetails;
  try {
    details = await cmsCoverageApiClient.fetchArticle(documentId, documentVersion);
  } catch (err: any) {
    // Best-effort: the search results are still worth returning.
    console.warn(
      `[MedicareMultiSearchTool] Article codes unavailable for ${documentId} v${documentVersion}: ${
        err?.message ?? err
      }`,
    );
    return null;
  }

  const selected = selectPolicyCodes(details, {
    diagnosis: input.diagnosis,
    treatment: input.treatment ?? input.query,
    icd10: normalizeCodes(input.icd10),
  });
  if (selected.icd10Codes.length === 0 && selected.cptCodes.length === 0) {
    console.log(
      `[MedicareMultiSearchTool] Article ${documentId} v${documentVersion}: no codes for this request`,
    );
    return null;
  }
  console.log(
    `[MedicareMultiSearchTool] Article codes from ${documentId} v${documentVersion}: icd10=${selected.icd10Codes.length}/${details.icd10Codes.length} cpt=${selected.cptCodes.length}`,
  );

  return {
    documentType: "article",
    documentId,
    documentVersion,
    title: typeof match.title === "string" ? match.title : "",
    ...(typeof match.url === "string" ? { url: match.url } : {}),
    ...(typeof match.score === "number" ? { score: match.score } : {}),
    icd10Codes: selected.icd10Codes,
    ...(selected.icd10CodesNote ? { icd10CodesNote: selected.icd10CodesNote } : {}),
    cptCodes: selected.cptCodes,
  };
}

// Single agent turn that runs NCD + LCD + LCA in parallel via Promise.all.
// Replaces 2-3 sequential agent round-trips (~20-40s saved). The agent should
// call this once instead of issuing three separate tool calls. Falls back to
// NCD-only when state is missing — matches the prior prompt's behavior.
class MedicareMultiSearchTool extends StructuredTool<typeof MedicareSearchInputSchema> {
  name = "medicare_multi_search";
  schema = MedicareSearchInputSchema;
  description =
    "Runs NCD, LCD, and LCA Medicare coverage searches in a SINGLE parallel call. " +
    "Prefer this tool over calling ncd_coverage_search / local_lcd_search / local_coverage_article_search " +
    "individually — it executes them concurrently and returns one combined JSON.\n\n" +
    "**Input fields:** same as the individual Medicare search tools (query, treatment, " +
    "diagnosis, cpt, icd10, state, maxResults). If `state` is omitted, only NCD runs " +
    "(LCD/LCA require a U.S. state).\n\n" +
    "**Output:** `{ ncd: {...}, lcd: {...} | null, lca: {...} | null, articleCodes? }` where each section " +
    "matches the shape returned by the corresponding single-tool call. `articleCodes`, when present, " +
    "holds the covered ICD-10 and CPT/HCPCS codes (with descriptions) of the best-matching billing " +
    "article, already ranked for this request — use them as the request's codes.\n\n" +
    "**Next step:** Use `medicare_policy_detail` with `{ documentType, documentId, documentVersion }` " +
    "from the top matches across any of the three sections.";

  private ncd = new NCDCoverageSearchTool();

  async _call(input: MedicareSearchInput): Promise<string> {
    const hasState = !!(input.state && input.state.trim());

    const ncdPromise = this.ncd.invoke(input);
    const lcdPromise = hasState
      ? localLcdSearchTool.invoke(input)
      : Promise.resolve(null);
    const lcaPromise = hasState
      ? localCoverageArticleSearchTool.invoke(input)
      : Promise.resolve(null);

    const start = Date.now();
    const [ncdRaw, lcdRaw, lcaRaw] = await Promise.all([
      ncdPromise,
      lcdPromise,
      lcaPromise,
    ]);
    console.log(
      `[MedicareMultiSearchTool] Parallel NCD+LCD+LCA: ${Date.now() - start}ms (state=${input.state ?? "none"})`,
    );

    const safeParse = (raw: string | null) => {
      if (raw == null) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return { error: "Failed to parse sub-tool output", raw };
      }
    };

    const lca = safeParse(lcaRaw);
    const articleCodes = lca ? await fetchArticleCodes(lca, input) : null;

    return JSON.stringify({
      ncd: safeParse(ncdRaw),
      lcd: safeParse(lcdRaw),
      lca,
      ...(articleCodes ? { articleCodes } : {}),
    });
  }
}

export const medicareMultiSearchTool = new MedicareMultiSearchTool();
