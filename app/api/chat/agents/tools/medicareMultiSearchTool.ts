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
import { isAnatomyWord } from "./utils/anatomy";
import { normalizeModalities } from "./utils/modalities";
import { lookupServiceCodes } from "./utils/serviceCodeLookup";
import { contentTokens } from "@/lib/priorAuth/backfillCodes";
import { selectArticleWithLlm } from "./utils/articleSelector";
import {
  findNcdCodes,
  isNonCoveredGroup,
  type NcdCodeEntry,
} from "./utils/ncdCodeIndex";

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
  /** "model" when the article selector chose it, "rules" for the fallback */
  selectedBy: "model" | "rules";
  /** the selector's one-sentence reason, when the model chose */
  selectionReason?: string;
}

interface LcaMatch {
  title?: unknown;
  documentId?: unknown;
  documentVersion?: unknown;
  score?: unknown;
  url?: unknown;
  matchedOn?: unknown;
}

/** Words in article titles and requests that say nothing about the procedure. */
const NOT_A_PROCEDURE = new Set([
  "billing", "coding", "article", "policy", "lower", "upper", "right", "left",
  "bilateral", "joint", "joints", "pain",
]);

/**
 * The words of `text` that name a procedure: content words minus body parts,
 * with each imaging modality reduced to a single token.
 */
export function procedureTokens(text: string | undefined): Set<string> {
  const s = normalizeModalities(text);
  return new Set(
    [...contentTokens(s)].filter(
      (w) => !isAnatomyWord(w) && !NOT_A_PROCEDURE.has(w),
    ),
  );
}

/** CMS publishes comment responses as articles; they carry no billing codes. */
const COMMENT_RESPONSE = /^\s*response to comments\b/i;

/** How many LCA search results the article selector chooses among. */
export const ARTICLE_CANDIDATES = 15;

const titleOf = (m: LcaMatch): string => (typeof m.title === "string" ? m.title : "");

/**
 * LCA matches that could supply codes: a usable id and version, not a comment
 * response, not about another body region. In search-rank order.
 */
export function articleCandidates(
  lca: unknown,
  limit = ARTICLE_CANDIDATES,
): LcaMatch[] {
  const matches = (lca as { topMatches?: unknown })?.topMatches;
  if (!Array.isArray(matches)) return [];
  const out: LcaMatch[] = [];
  for (const m of matches as LcaMatch[]) {
    if (out.length >= limit) break;
    if (!m || typeof m !== "object") continue;
    const mismatch =
      Array.isArray(m.matchedOn) && m.matchedOn.includes("anatomy:mismatch");
    if (mismatch) continue;
    if (typeof m.documentId !== "string" || !m.documentId) continue;
    if (typeof m.documentVersion !== "number" || !Number.isFinite(m.documentVersion)) {
      continue;
    }
    if (COMMENT_RESPONSE.test(titleOf(m))) continue;
    out.push(m);
  }
  return out;
}

/**
 * The deterministic fallback when the article selector is unavailable: first
 * candidate whose title names the requested procedure.
 *
 * The body-region check alone let "Knee Orthoses - Policy Article" (knee-brace
 * L-codes) stand in for a knee MRI: it shares the knee and nothing else. So
 * when the treatment names a procedure, the title has to name it too. A
 * treatment with no procedure words cannot be checked and is not refused.
 */
export function pickArticle(lca: unknown, treatment?: string): LcaMatch | null {
  const wanted = procedureTokens(treatment);
  for (const m of articleCandidates(lca, Infinity)) {
    if (wanted.size > 0) {
      const title = procedureTokens(titleOf(m));
      if (![...wanted].some((w) => title.has(w))) continue;
    }
    return m;
  }
  return null;
}

/**
 * Choose the article: the model when it answers, the rules when it cannot.
 * `null` means no article is about the requested service.
 */
async function chooseArticle(
  lca: unknown,
  input: MedicareSearchInput,
): Promise<{ match: LcaMatch; selectedBy: "model" | "rules"; reason?: string } | null> {
  const treatment = input.treatment ?? input.query;
  const candidates = articleCandidates(lca);
  if (candidates.length === 0) {
    console.log("[MedicareMultiSearchTool] No candidate billing articles");
    return null;
  }

  const choice = await selectArticleWithLlm(
    candidates.map((m) => ({ documentId: m.documentId as string, title: titleOf(m) })),
    { treatment, diagnosis: input.diagnosis },
  );

  if (choice) {
    if (choice.documentId === null) {
      console.log(
        `[MedicareMultiSearchTool] Article selector: none of ${candidates.length} articles is about the requested service`,
      );
      return null;
    }
    const match = candidates.find((m) => m.documentId === choice.documentId)!;
    console.log(
      `[MedicareMultiSearchTool] Article selector chose ${choice.documentId} of ${candidates.length} candidates`,
    );
    return { match, selectedBy: "model", reason: choice.reason };
  }

  const match = pickArticle({ topMatches: candidates }, treatment);
  if (!match) {
    console.log(
      "[MedicareMultiSearchTool] No billing article matches the requested procedure",
    );
    return null;
  }
  return { match, selectedBy: "rules" };
}

export async function fetchArticleCodes(
  lca: unknown,
  input: MedicareSearchInput,
): Promise<ArticleCodes | null> {
  const chosen = await chooseArticle(lca, input);
  if (!chosen) return null;
  const { match } = chosen;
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
    selectedBy: chosen.selectedBy,
    ...(chosen.reason ? { selectionReason: chosen.reason } : {}),
  };
}

/**
 * The CPT/HCPCS and ICD-10 codes of the matching NCD, from the CMS NCD coding
 * spreadsheets (`data/ncdCodes.json`). The Coverage API has none, and an
 * NCD-governed service in a state with no billing article (acupuncture,
 * anywhere) otherwise reaches the report with no codes at all. Same object
 * shape as `articleCodes`.
 */
export interface NcdCodes {
  documentType: "ncd";
  documentId: string;
  documentVersion?: number;
  /** The NCD number, e.g. "30.3.3". */
  displayId: string;
  title: string;
  url?: string;
  score?: number;
  icd10Codes: ExtractedPolicyDetails["icd10Codes"];
  icd10CodesNote?: string;
  cptCodes: ExtractedPolicyDetails["cptCodes"];
  /** The CMS change request whose spreadsheet the codes came from. */
  sourceChangeRequest: string;
}

interface NcdMatch {
  title?: unknown;
  displayId?: unknown;
  documentId?: unknown;
  documentVersion?: unknown;
  score?: unknown;
  url?: unknown;
}

/** How many NCD search results are checked for a code list. */
export const NCD_CANDIDATES = 3;

/** procedureTokens with a light plural fold: "transplants" meets "transplant". */
function procedureStems(text: string | undefined): Set<string> {
  return new Set(
    [...procedureTokens(text)].map((t) =>
      t.length > 4 && t.endsWith("s") ? t.slice(0, -1) : t,
    ),
  );
}

/**
 * Whether an NCD is about the requested service: it lists a CPT the user
 * gave, or its title shares a procedure word with the treatment. A request
 * that names neither cannot be checked, and only the top match is accepted.
 */
export function ncdMatchesRequest(
  entry: NcdCodeEntry,
  matchTitle: string,
  input: MedicareSearchInput,
  rank: number,
): boolean {
  const cpts = new Set(normalizeCodes(input.cpt).map((c) => c.toUpperCase()));
  if (entry.cpt.some((c) => cpts.has(c.code))) return true;
  const wanted = procedureStems(input.treatment ?? input.query);
  if (wanted.size === 0) return cpts.size === 0 && rank === 0;
  const title = procedureStems(`${entry.title} ${matchTitle}`);
  return [...wanted].some((w) => title.has(w));
}

export async function fetchNcdCodes(
  ncd: unknown,
  input: MedicareSearchInput,
): Promise<NcdCodes | null> {
  const matches = (ncd as { topMatches?: unknown })?.topMatches;
  if (!Array.isArray(matches)) return null;

  for (const [rank, m] of (matches as NcdMatch[]).slice(0, NCD_CANDIDATES).entries()) {
    if (!m || typeof m !== "object") continue;
    let entry: NcdCodeEntry | undefined;
    try {
      entry = await findNcdCodes(m);
    } catch (err: any) {
      console.warn(`[MedicareMultiSearchTool] NCD code list unavailable: ${err?.message ?? err}`);
      return null;
    }
    if (!entry) continue;
    const matchTitle = typeof m.title === "string" ? m.title : "";
    if (!ncdMatchesRequest(entry, matchTitle, input, rank)) continue;

    // A sheet can list codes Medicare does NOT cover under the NCD; offering
    // those as the request's codes would read as a recommendation.
    const covered = entry.icd10.filter((c) => !isNonCoveredGroup(c.group));
    const excluded = entry.icd10.length - covered.length;
    const context = `NCD ${entry.ncd}`;
    const selected = selectPolicyCodes(
      {
        priorAuthRequired: "UNKNOWN",
        medicalNecessityCriteria: [],
        icd10Codes: covered.map((c) => ({
          code: c.code,
          description: c.description,
          context: c.group ? `${context} — ${c.group}` : context,
        })),
        cptCodes: entry.cpt.map((c) => ({
          code: c.code,
          description: c.description,
          context,
        })),
        requiredDocumentation: [],
        limitationsExclusions: [],
        summary: "",
      },
      {
        diagnosis: input.diagnosis,
        treatment: input.treatment ?? input.query,
        icd10: normalizeCodes(input.icd10),
      },
    );
    if (selected.icd10Codes.length === 0 && selected.cptCodes.length === 0) {
      continue;
    }
    const notes = [
      selected.icd10CodesNote,
      excluded > 0
        ? `${excluded} ICD-10 codes the NCD lists as non-covered are left out.`
        : undefined,
    ].filter(Boolean);
    console.log(
      `[MedicareMultiSearchTool] NCD codes from ${entry.ncd} (${entry.sourceCr}): icd10=${selected.icd10Codes.length}/${covered.length} cpt=${selected.cptCodes.length}`,
    );
    return {
      documentType: "ncd",
      documentId:
        typeof m.documentId === "string" || typeof m.documentId === "number"
          ? String(m.documentId)
          : String(entry.ncdId ?? entry.ncd),
      ...(typeof m.documentVersion === "number"
        ? { documentVersion: m.documentVersion }
        : {}),
      displayId: entry.ncd,
      title: entry.title || matchTitle,
      ...(typeof m.url === "string" ? { url: m.url } : {}),
      ...(typeof m.score === "number" ? { score: m.score } : {}),
      icd10Codes: selected.icd10Codes,
      ...(notes.length ? { icd10CodesNote: notes.join(" ") } : {}),
      cptCodes: selected.cptCodes,
      sourceChangeRequest: entry.sourceCr,
    };
  }
  return null;
}

/**
 * The fee-schedule lookup runs only when no coverage document gave CPT codes
 * and the user supplied none: it is a fallback, never a second opinion.
 */
export function needsServiceCodes(
  input: MedicareSearchInput,
  articleCodes: ArticleCodes | null,
  ncdCodes: NcdCodes | null,
): boolean {
  if (normalizeCodes(input.cpt).length > 0) return false;
  return !articleCodes?.cptCodes.length && !ncdCodes?.cptCodes.length;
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
    "**Output:** `{ ncd: {...}, lcd: {...} | null, lca: {...} | null, articleCodes?, ncdCodes?, serviceCodes? }` where each section " +
    "matches the shape returned by the corresponding single-tool call. `articleCodes`, when present, " +
    "holds the covered ICD-10 and CPT/HCPCS codes (with descriptions) of the billing article chosen as " +
    "being about the requested service, already ranked for this request — use them as the request's codes. " +
    "When it is absent, no billing article for this service was found for the state: say so, and do not " +
    "substitute codes from an article about a different service. `ncdCodes`, when present, holds the " +
    "CPT/HCPCS and covered ICD-10 codes CMS publishes for the matching NCD (same shape); it works with or " +
    "without a state, and is the code source for services an NCD governs. `serviceCodes` appears only when " +
    "neither has CPT codes: the CPT/HCPCS codes that bill the requested service, from the CMS Physician Fee " +
    "Schedule code set. They say what to bill, not whether Medicare covers it; no ICD-10 codes come with them.\n\n" +
    "**Next step:** Use `medicare_policy_detail` with `{ documentType, documentId, documentVersion }` " +
    "from the top matches across any of the three sections.";

  private ncd = new NCDCoverageSearchTool();

  async _call(input: MedicareSearchInput): Promise<string> {
    const hasState = !!(input.state && input.state.trim());

    const ncdPromise = this.ncd.invoke(input);
    const lcdPromise = hasState
      ? localLcdSearchTool.invoke(input)
      : Promise.resolve(null);
    // The article selector needs a wider pool than the agent is shown: the
    // right billing article is often ranked below the first few results.
    const shown = input.maxResults ?? 10;
    const lcaPromise = hasState
      ? localCoverageArticleSearchTool.invoke({
          ...input,
          maxResults: Math.max(shown, ARTICLE_CANDIDATES),
        })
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

    const ncd = safeParse(ncdRaw);
    const lca = safeParse(lcaRaw);
    const [articleCodes, ncdCodes] = await Promise.all([
      lca ? fetchArticleCodes(lca, input) : Promise.resolve(null),
      ncd ? fetchNcdCodes(ncd, input) : Promise.resolve(null),
    ]);
    const serviceCodes = needsServiceCodes(input, articleCodes, ncdCodes)
      ? await lookupServiceCodes({
          treatment: input.treatment ?? input.query,
          diagnosis: input.diagnosis,
        })
      : null;

    // Back to the size the agent asked for.
    const lcaShown =
      lca && Array.isArray(lca.topMatches)
        ? { ...lca, topMatches: lca.topMatches.slice(0, shown) }
        : lca;

    return JSON.stringify({
      ncd,
      lcd: safeParse(lcdRaw),
      lca: lcaShown,
      ...(articleCodes ? { articleCodes } : {}),
      ...(ncdCodes ? { ncdCodes } : {}),
      ...(serviceCodes ? { serviceCodes } : {}),
    });
  }
}

export const medicareMultiSearchTool = new MedicareMultiSearchTool();
