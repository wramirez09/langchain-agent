/**
 * Pure parsing for the NCD coding spreadsheets CMS publishes with each
 * quarterly "ICD-10 and Other Coding Revisions to NCDs" change request.
 *
 * Each change request ships a ZIP holding one .xlsx per NCD revised that
 * quarter. A workbook is that NCD's complete current list (deleted codes are
 * removed, not struck through), so the newest change request that touches an
 * NCD is the whole truth for it.
 *
 * No I/O here: build.ts does the crawling and caching.
 */
import { strFromU8, unzipSync } from "fflate";

export type NcdCode = {
  code: string;
  description: string;
  /** A sub-heading inside the tab, e.g. "Non-covered" — kept verbatim. */
  group?: string;
};

export type NcdEntry = {
  /** Display id, e.g. "250.4" or "220.6.17". */
  ncd: string;
  title: string;
  /** MCD `NCDId` query param, the internal id the Coverage API uses. */
  ncdId?: number;
  /** The change request whose spreadsheet this entry came from, e.g. "CR14356". */
  sourceCr: string;
  cpt: NcdCode[];
  icd10: NcdCode[];
};

type Sheet = { name: string; rows: string[][] };

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n =
        e[1] === "x" || e[1] === "X"
          ? parseInt(e.slice(2), 16)
          : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function textRuns(xml: string): string {
  let out = "";
  for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += m[1];
  return decodeXml(out);
}

function colIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Reads every worksheet of an .xlsx as rows of trimmed cell strings. */
export function readXlsx(bytes: Uint8Array): Sheet[] {
  const files = unzipSync(bytes);
  const get = (p: string) => (files[p] ? strFromU8(files[p]) : "");

  const shared: string[] = [];
  for (const m of get("xl/sharedStrings.xml").matchAll(
    /<si>([\s\S]*?)<\/si>/g,
  )) {
    shared.push(textRuns(m[1]));
  }

  const targets = new Map<string, string>();
  for (const m of get("xl/_rels/workbook.xml.rels").matchAll(
    /<Relationship\b[^>]*>/g,
  )) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1];
    const target = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
    if (id && target) {
      targets.set(
        id,
        target.startsWith("/") ? target.slice(1) : `xl/${target}`,
      );
    }
  }

  const sheets: Sheet[] = [];
  for (const m of get("xl/workbook.xml").matchAll(/<sheet\b[^>]*>/g)) {
    const name = decodeXml(/\bname="([^"]*)"/.exec(m[0])?.[1] ?? "");
    const rid = /\br:id="([^"]+)"/.exec(m[0])?.[1];
    const path = rid ? targets.get(rid) : undefined;
    if (!path || !files[path]) continue;
    sheets.push({ name, rows: readSheet(strFromU8(files[path]), shared) });
  }
  return sheets;
}

function readSheet(xml: string, shared: string[]): string[][] {
  const rows: string[][] = [];
  for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const c of r[1].matchAll(
      /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
    )) {
      const attrs = c[1];
      const body = c[2] ?? "";
      const ref = /\br="([A-Z]+)\d*"/.exec(attrs)?.[1];
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1];
      let value = "";
      if (type === "inlineStr") value = textRuns(body);
      else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        if (v !== undefined) {
          value = type === "s" ? (shared[Number(v)] ?? "") : decodeXml(v);
        }
      }
      const i = ref ? colIndex(ref) : row.length;
      row[i] = value.replace(/\s+/g, " ").trim();
    }
    rows.push(Array.from(row, (v) => v ?? ""));
  }
  return rows;
}

const CPT = /^[0-9A-Z]\d{3}[0-9A-Z]$/;
const ICD10 = /^[A-TV-Z]\d[0-9A-Z](?:\.?[0-9A-Z]{1,4})?$/;

export function normalizeIcd10(code: string): string {
  const c = code.toUpperCase().replace(/\s+/g, "");
  if (c.includes(".") || c.length <= 3) return c;
  return `${c.slice(0, 3)}.${c.slice(3)}`;
}

function label(row: string[], re: RegExp): string | undefined {
  for (let i = 0; i < Math.min(row.length, 3); i++) {
    const cell = row[i];
    const m = re.exec(cell);
    if (!m) continue;
    const rest = cell.slice(m[0].length).trim();
    if (rest) return rest;
    const next = row.slice(i + 1).find((v) => v);
    if (next) return next;
  }
  return undefined;
}

/**
 * Collects the codes below a tab's column header. Rows that are not codes
 * become the `group` for the codes that follow them, so a tab that lists
 * covered and non-covered codes keeps them apart.
 */
function codesBelow(
  rows: string[][],
  header: RegExp,
  pattern: RegExp,
  normalize: (c: string) => string,
  defaultGroup?: string,
): NcdCode[] {
  let col = -1;
  let start = -1;
  for (let r = 0; r < rows.length && col < 0; r++) {
    const i = rows[r].findIndex((v) => header.test(v));
    if (i >= 0 && /desc/i.test(rows[r].slice(i + 1).join(" "))) {
      col = i;
      start = r + 1;
    }
  }
  if (col < 0) return [];

  const out: NcdCode[] = [];
  let group = defaultGroup;
  for (const row of rows.slice(start)) {
    const raw = (row[col] ?? "").toUpperCase().replace(/\s+/g, "");
    if (pattern.test(raw)) {
      out.push({
        code: normalize(raw),
        description: row[col + 1] ?? "",
        ...(group ? { group } : {}),
      });
    } else {
      const text = row.filter(Boolean).join(" ").trim();
      if (
        text &&
        text.length <= 200 &&
        !header.test(text) &&
        !/reserves the right|^n\/?a$/i.test(text)
      ) {
        group = defaultGroup ? `${defaultGroup}: ${text}` : text;
      }
    }
  }
  return out;
}

/** Lab-NCD tabs carry a "Task" column: they list adds and deletes, not the whole list. */
function isDeltaSheet(rows: string[][]): boolean {
  return rows
    .slice(0, 12)
    .some((r) => r.some((c) => /^task$/i.test(c)) && r.some((c) => /^ICD/i.test(c)));
}

const HCPCS_TOKEN = /\b(\d{4}[0-9AFMTU]|[A-V]\d{4})\b(?:\s*-\s*(\d{4}[0-9AFMTU]|[A-V]\d{4})\b)?/g;

/** Expands "33940-33945" style ranges when both ends share a prefix and the span is small. */
function expandRange(from: string, to?: string): string[] {
  if (!to) return [from];
  const prefix = /^\D*/.exec(from)?.[0] ?? "";
  const a = Number(from.slice(prefix.length));
  const b = Number(to.slice(prefix.length));
  if (
    !to.startsWith(prefix) ||
    !Number.isInteger(a) ||
    !Number.isInteger(b) ||
    b < a ||
    b - a > 50
  ) {
    return [from, to];
  }
  const width = from.length - prefix.length;
  return Array.from(
    { length: b - a + 1 },
    (_, i) => prefix + String(a + i).padStart(width, "0"),
  );
}

/**
 * Most NCD workbooks have no CPT tab: the procedure codes sit in the rule
 * tab's "Proposed HCPCS/CPT Part A/B" column. Only that column is read —
 * rule prose and revision history also name codes, including deleted ones.
 */
function codesFromRuleColumn(rows: string[][]): NcdCode[] {
  const out: NcdCode[] = [];
  let col = -1;
  for (const row of rows) {
    const i = row.findIndex((v) => /^Proposed\s+HCPCS\s*\/?\s*CPT/i.test(v));
    if (i >= 0) {
      col = i;
      continue;
    }
    if (col < 0 || /^revision history/i.test(row[0] ?? "")) {
      if (/^revision history/i.test(row[0] ?? "")) col = -1;
      continue;
    }
    for (const m of (row[col] ?? "").toUpperCase().matchAll(HCPCS_TOKEN)) {
      for (const code of expandRange(m[1], m[2])) {
        out.push({ code, description: "" });
      }
    }
  }
  return out;
}

function dedupe(codes: NcdCode[]): NcdCode[] {
  const byCode = new Map<string, NcdCode>();
  for (const c of codes) {
    const prev = byCode.get(c.code);
    if (!prev) byCode.set(c.code, c);
    else if (!prev.description && c.description) byCode.set(c.code, c);
  }
  return [...byCode.values()];
}

const NCD_ID = /^\d{1,3}(?:\.\d{1,3}){0,3}/;
// "NCD:" or a bare "NCD" cell — but not "NCD Title:".
const NCD_LABEL = /^NCD\s*(?:#|No\.?|Number)?\s*(?::|$)/i;
const TITLE_LABEL = /^NCD\s*Title\s*(?::|$)/i;
const MCD_LABEL = /^MCD\s*(?::|$)/i;

/**
 * Turns one workbook into entries — usually one, but a workbook can cover
 * several NCDs (80.2/80.2.1/80.3/80.3.1 share one), each on its own "NCD"
 * row. Returns [] when it has no NCD header.
 */
export function parseNcdWorkbook(
  sheets: Sheet[],
  sourceCr: string,
): NcdEntry[] {
  const ncds = new Map<string, string>(); // id -> title from the NCD row
  let title: string | undefined;
  let ncdId: number | undefined;
  for (const s of sheets) {
    for (const row of s.rows.slice(0, 10)) {
      const n = label(row, NCD_LABEL);
      const id = n && NCD_ID.exec(n.replace(/\.\s+(?=\d)/g, "."))?.[0];
      if (n && id && !ncds.has(id)) {
        ncds.set(
          id,
          n
            .slice(n.indexOf(id) + id.length)
            .replace(/^[\s:–-]+/, "")
            .trim(),
        );
      }
      const t = label(row, TITLE_LABEL);
      if (!title && t) title = t;
      const mcd = label(row, MCD_LABEL);
      const internal = mcd && /NCDId=(\d+)/i.exec(mcd)?.[1];
      if (ncdId === undefined && internal) ncdId = Number(internal);
    }
  }
  if (!ncds.size) return [];

  const usable = sheets.filter((s) => !isDeltaSheet(s.rows));
  const cptSheets = usable.filter((s) => /cpt|hcpcs/i.test(s.name));
  const ruleSheets = usable.filter((s) => /rule/i.test(s.name));
  const dxSheets = usable.filter(
    (s) =>
      /icd.*(diag|dx|cm)|diagnos/i.test(s.name) &&
      !/pcs|proc|removed|suggest|review/i.test(s.name),
  );
  // Several dx tabs (one per test or product) keep the tab name as the group.
  const dxGroup = (name: string) =>
    dxSheets.length > 1
      ? name.replace(/^\s*ICD[\s-]*10[\s-]*CM\s*(codes)?\s*/i, "").trim() ||
        undefined
      : undefined;

  const cleanTitle = (t: string) =>
    t.replace(/\s*\((?:CR[\dX]+[,\s]*|\d{4,5}[,\s]*)+\)?\s*$/i, "").trim();
  const shared = {
    sourceCr,
    cpt: dedupe([
      ...cptSheets.flatMap((s) =>
        codesBelow(s.rows, /^(CPT|HCPCS)/i, CPT, (c) => c),
      ),
      ...ruleSheets.flatMap((s) => codesFromRuleColumn(s.rows)),
    ]),
    icd10: dedupe(
      dxSheets.flatMap((s) =>
        codesBelow(
          s.rows,
          /^ICD[\s-]*10(?![\s-]*PCS)/i,
          ICD10,
          normalizeIcd10,
          dxGroup(s.name),
        ),
      ),
    ),
  };

  const single = ncds.size === 1;
  return [...ncds].map(([ncd, rowTitle]) => ({
    ncd,
    title: cleanTitle((single ? title : rowTitle) || rowTitle || title || ""),
    // The MCD link names one NCD; it is only trustworthy for a single-NCD workbook.
    ...(single && ncdId !== undefined ? { ncdId } : {}),
    ...shared,
  }));
}

function crNumber(cr: string): number {
  return Number(/\d+/.exec(cr)?.[0] ?? 0);
}

/**
 * Reads every workbook in a change request's ZIP (nested ZIPs included).
 * Old binary .xls files are reported, not parsed.
 */
export function parseCrZip(
  bytes: Uint8Array,
  sourceCr: string,
): { entries: NcdEntry[]; skipped: string[] } {
  const entries: NcdEntry[] = [];
  const skipped: string[] = [];
  const walk = (buf: Uint8Array) => {
    for (const [name, data] of Object.entries(unzipSync(buf))) {
      if (name.endsWith("/") || /(^|\/)(__MACOSX|~\$)/.test(name)) continue;
      if (/\.zip$/i.test(name)) walk(data);
      else if (/\.xlsx$/i.test(name)) {
        try {
          const found = parseNcdWorkbook(readXlsx(data), sourceCr);
          if (found.length) entries.push(...found);
          else skipped.push(`${name} (no NCD header)`);
        } catch (err) {
          skipped.push(`${name} (${(err as Error).message})`);
        }
      } else if (/\.xls$/i.test(name)) skipped.push(`${name} (binary .xls)`);
    }
  };
  walk(bytes);
  return { entries, skipped };
}

/** Keeps the newest change request's entry for each NCD. */
export function newestPerNcd(entries: NcdEntry[]): NcdEntry[] {
  const best = new Map<string, NcdEntry>();
  for (const e of entries) {
    const prev = best.get(e.ncd);
    if (!prev || crNumber(e.sourceCr) > crNumber(prev.sourceCr)) {
      best.set(e.ncd, e);
    }
  }
  return [...best.values()].sort((a, b) =>
    a.ncd.localeCompare(b.ncd, "en", { numeric: true }),
  );
}

/**
 * Pulls ZIP links out of a transmittal PDF's text. PDF text wraps long URLs
 * across lines, so whitespace is removed before matching; a bare CR number
 * yields the conventional downloads path as a fallback.
 */
export function zipLinksFromPdfText(text: string): string[] {
  const flat = text.replace(/\s+/g, "");
  const links = new Set<string>();
  for (const m of flat.matchAll(/https?:\/\/www\.cms\.gov\/[^"'<>,;()]*?\.zip/gi)) {
    links.add(m[0]);
  }
  return [...links];
}

export function crFromText(text: string): string | undefined {
  const m =
    /Change\s*Request\s*(?:\(CR\)\s*)?(?:#\s*)?(\d{4,5})/i.exec(text) ??
    /\bCR\s*#?\s*(\d{4,5})\b/.exec(text);
  return m ? `CR${m[1]}` : undefined;
}
