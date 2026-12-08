/**
 * The NCD code lists in `data/ncdCodes.json`, looked up by NCD number.
 *
 * The CMS Coverage API returns no codes for an NCD, but CMS publishes each
 * NCD's CPT/HCPCS and ICD-10-CM lists as spreadsheets with its quarterly
 * coding change requests. `yarn build:ncd-codes` crawls those into the JSON
 * file; this module only reads it. The file is ~1.5MB, so it is loaded on
 * first use rather than when the agent's tools are imported.
 */

export interface NcdCode {
  code: string;
  description: string;
  /** A sub-heading in the CMS sheet, e.g. "Nationally Non-Covered". */
  group?: string;
}

export interface NcdCodeEntry {
  /** Display id, e.g. "30.3.3". */
  ncd: string;
  title: string;
  /** The Coverage API's internal NCD id (the MCD `NCDId`). */
  ncdId?: number;
  /** The change request whose spreadsheet this list came from. */
  sourceCr: string;
  cpt: NcdCode[];
  icd10: NcdCode[];
}

interface NcdCodeFile {
  generatedAt?: string;
  entries: NcdCodeEntry[];
}

interface NcdCodeIndex {
  generatedAt?: string;
  byDisplayId: Map<string, NcdCodeEntry>;
  byNcdId: Map<number, NcdCodeEntry>;
}

let indexPromise: Promise<NcdCodeIndex> | null = null;

export function buildIndex(file: NcdCodeFile): NcdCodeIndex {
  const byDisplayId = new Map<string, NcdCodeEntry>();
  const byNcdId = new Map<number, NcdCodeEntry>();
  for (const e of file.entries ?? []) {
    byDisplayId.set(e.ncd, e);
    if (typeof e.ncdId === "number") byNcdId.set(e.ncdId, e);
  }
  return { generatedAt: file.generatedAt, byDisplayId, byNcdId };
}

function loadIndex(): Promise<NcdCodeIndex> {
  if (!indexPromise) {
    indexPromise = import("@/data/ncdCodes.json")
      .then((m) => buildIndex((m.default ?? m) as unknown as NcdCodeFile))
      .catch((err) => {
        indexPromise = null;
        throw err;
      });
  }
  return indexPromise;
}

/** For tests: forget the loaded file. */
export function resetNcdCodeIndex(): void {
  indexPromise = null;
}

/**
 * The code list for an NCD search match. Joins on the display id ("30.3.3")
 * first and falls back to the internal id, which the search reports as
 * `documentId`.
 */
export async function findNcdCodes(match: {
  displayId?: unknown;
  documentId?: unknown;
}): Promise<NcdCodeEntry | undefined> {
  const index = await loadIndex();
  const display =
    typeof match.displayId === "string" ? match.displayId.trim() : "";
  const fromDisplay = display ? index.byDisplayId.get(display) : undefined;
  if (fromDisplay) return fromDisplay;
  const id = Number(match.documentId);
  return Number.isInteger(id) ? index.byNcdId.get(id) : undefined;
}

/** A group heading that marks codes Medicare does NOT cover under the NCD. */
export function isNonCoveredGroup(group: string | undefined): boolean {
  return !!group && /non[\s-]*covered|not\s+covered|for denials?/i.test(group);
}
