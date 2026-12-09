import { z } from "zod";
import { bodyRegions, isAnatomyWord, regionFit } from "./anatomy";
import { MODALITY_TOKENS, normalizeModalities } from "./modalities";

/**
 * CPT/HCPCS codes for a requested service, from the CMS Physician Fee Schedule
 * code list (`data/cptDescriptors.json`, built by `yarn build:cpt-descriptors`).
 *
 * The fallback for when no coverage document lists codes. Most MRI has no
 * code list anywhere in CMS coverage data: NCD 220.2 has no coding
 * spreadsheet, and no contractor publishes a billing article for extremity
 * MRI. The fee schedule still names every billable code, so the codes for the
 * service can be found even when no policy lists them. They say what to bill,
 * not whether Medicare covers it, and the result says so.
 *
 * Two steps. Words pick up to 30 candidates: the descriptors are abbreviated
 * ("Mri jnt of lwr extre w/o dye"), so common abbreviations are expanded and
 * tokens match loosely, and a candidate about another body region is dropped.
 * Then a small model picks the codes that bill the service itself, by number,
 * so it cannot name a code that was not offered. When the model cannot answer
 * there are no codes: an unrelated CPT reads as a recommendation.
 */

export type DescriptorRow = [code: string, description: string, status: string];

interface DescriptorFile {
  release?: string;
  codes: DescriptorRow[];
}

/** Descriptor abbreviations, expanded before matching. */
const ABBREVIATIONS: Record<string, string> = {
  lwr: "lower",
  upr: "upper",
  uppr: "upper",
  extre: "extremity",
  extr: "extremity",
  extrem: "extremity",
  xtrm: "extremity",
  extrm: "extremity",
  jnt: "joint",
  jt: "joint",
  kne: "knee",
  sho: "shoulder",
  shldr: "shoulder",
  abd: "abdomen",
  pelv: "pelvis",
  lmbr: "lumbar",
  lumb: "lumbar",
  crv: "cervical",
  crvcl: "cervical",
  cerv: "cervical",
  thor: "thoracic",
  thrc: "thoracic",
  brn: "brain",
  hrt: "heart",
  chst: "chest",
  nck: "neck",
  orbt: "orbit",
  fac: "face",
  vrt: "vertebra",
  vert: "vertebra",
  arthrs: "arthroscopy",
  arthrp: "arthroplasty",
  arthrplst: "arthroplasty",
  njx: "injection",
  inj: "injection",
  bx: "biopsy",
  rpr: "repair",
  rmvl: "removal",
  rplcmt: "replacement",
  rplcm: "replacement",
  dx: "diagnostic",
  srg: "surgery",
  perq: "percutaneous",
  us: "ultrasound",
  acup: "acupuncture",
  stim: "stimulation",
  polysom: "polysomnography",
  ther: "therapeutic",
  exer: "exercise",
  eval: "evaluation",
  tot: "total",
  prtl: "partial",
  fx: "fracture",
  dbrdmt: "debridement",
  synvct: "synovectomy",
  mnisectmy: "meniscectomy",
  ndl: "needle",
  insj: "insertion",
  echo: "echocardiography",
  angio: "angiography",
  colonosc: "colonoscopy",
  epi: "epidural",
  strd: "steroid",
  tfrm: "transforaminal",
  sac: "sacral",
};

/** Request words for the same service under another name. */
const SYNONYMS: Record<string, string[]> = {
  replacement: ["arthroplasty"],
  sleep: ["polysomnography"],
  echocardiogram: ["echocardiography"],
  radiograph: ["xray"],
  needling: ["needle"],
  epidural: ["interlaminar", "transforaminal"],
};

/** Words that say nothing about which service is requested. */
const GENERIC = new Set([
  "the",
  "and",
  "for",
  "with",
  "without",
  "of",
  "or",
  "to",
  "in",
  "on",
  "at",
  "by",
  "per",
  "study",
  "scan",
  "exam",
  "imaging",
  "image",
  "test",
  "testing",
  "procedure",
  "service",
  "services",
  "request",
  "requested",
  "patient",
  "contrast",
  "dye",
  "chronic",
  "acute",
  "pain",
  "right",
  "left",
  "bilateral",
  "medicare",
  "prior",
  "authorization",
  "evaluate",
]);

/** Lowercased, modality-normalized, abbreviation-expanded word list. */
export function words(text: string | undefined): string[] {
  const s = normalizeModalities(
    (text ?? "").replace(/w\/o\b/gi, " without ").replace(/w\//gi, " with "),
  )
    .replace(/\bx-?ray/g, " xray ")
    // "Pt eval" is physical therapy; a bare "pt" is usually the patient.
    .replace(
      /\b(pt|ot) (re-?)?eval/g,
      (_, who: string, re = "") =>
        ` ${who === "pt" ? "physical" : "occupational"} therapy ${re ? "re" : ""}evaluation `,
    );
  return s
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => ABBREVIATIONS[w] ?? w);
}

/** First letter plus consonants: "lumbar" and "lmbr" both become "lmbr". */
function skeleton(w: string): string {
  return w[0] + w.slice(1).replace(/[aeiou]/g, "");
}

/** 3 = same word, 2 = one is a prefix of the other, 1 = consonant skeleton. */
export function matchWeight(request: string, descriptor: string): number {
  if (request === descriptor) return 3;
  if (Math.min(request.length, descriptor.length) >= 4) {
    if (request.startsWith(descriptor) || descriptor.startsWith(request))
      return 2;
  }
  if (request[0] !== descriptor[0] || descriptor.length < 3) return 0;
  const d = skeleton(descriptor);
  return d.length >= 3 && skeleton(request).startsWith(d) ? 1 : 0;
}

export const MAX_CANDIDATES = 30;

export interface ServiceCandidate {
  code: string;
  description: string;
  status: string;
  score: number;
}

/**
 * Descriptors that could bill `treatment`, best first. Needs a procedure word
 * from the request; an imaging modality in the request is required of the
 * code; a code about another body region is dropped.
 */
export function serviceCandidates(
  codes: readonly DescriptorRow[],
  treatment: string | undefined,
  limit = MAX_CANDIDATES,
): ServiceCandidate[] {
  const reqWords = words(treatment).filter(
    (w) => w.length > 1 && !GENERIC.has(w),
  );
  const procedure = new Set<string>();
  const anatomy = new Set<string>();
  for (const w of reqWords) {
    if (isAnatomyWord(w)) anatomy.add(w);
    else {
      procedure.add(w);
      for (const s of SYNONYMS[w] ?? []) procedure.add(s);
    }
  }
  if (procedure.size === 0) return [];
  const modalities = [...procedure].filter((w) => MODALITY_TOKENS.has(w));
  const reqRegions = bodyRegions(reqWords.join(" "));

  const index = indexOf(codes);
  // A rare word ("cpap") says more about the service than a common one ("device").
  const idf = (w: string) =>
    Math.log(1 + codes.length / (1 + (index.df.get(w) ?? 0)));

  const scored: Array<ServiceCandidate & { length: number }> = [];
  for (const [i, [code, description, status]] of codes.entries()) {
    const dWords = index.words[i];
    if (modalities.some((m) => !dWords.includes(m))) continue;
    const fit = regionFit(reqRegions, index.regions[i]);
    if (fit === "mismatch") continue;

    let procScore = 0;
    for (const p of procedure) {
      let best = 0;
      for (const d of dWords) best = Math.max(best, matchWeight(p, d) * idf(d));
      procScore += best;
    }
    if (procScore === 0) continue;
    let score = procScore + (fit === "match" ? 4 : 0);
    for (const a of anatomy) if (dWords.includes(a)) score += idf(a);
    scored.push({
      code,
      description,
      status,
      score: Math.round(score * 100) / 100,
      length: dWords.length,
    });
  }
  return (
    scored
      // Ties: codes Medicare pays (A, R) first, then the plainer descriptor
      // ("Diagnostic colonoscopy" before "Colonoscopy thru stoma spx").
      .sort(
        (a, b) =>
          b.score - a.score ||
          paidRank(a.status) - paidRank(b.status) ||
          a.length - b.length ||
          a.code.localeCompare(b.code),
      )
      .slice(0, limit)
      .map(({ code, description, status, score }) => ({
        code,
        description,
        status,
        score,
      }))
  );
}

const paidRank = (status: string) => (status === "A" || status === "R" ? 0 : 1);

interface DescriptorIndex {
  words: string[][];
  regions: ReturnType<typeof bodyRegions>[];
  /** How many descriptors contain each word. */
  df: Map<string, number>;
}

/** Descriptor words, regions and word counts, computed once per code list. */
const INDEXES = new WeakMap<readonly DescriptorRow[], DescriptorIndex>();

function indexOf(codes: readonly DescriptorRow[]): DescriptorIndex {
  let index = INDEXES.get(codes);
  if (!index) {
    const all = codes.map(([, description]) => words(description));
    const df = new Map<string, number>();
    for (const ws of all)
      for (const w of new Set(ws)) df.set(w, (df.get(w) ?? 0) + 1);
    index = {
      words: all,
      regions: all.map((ws) => bodyRegions(ws.join(" "))),
      df,
    };
    INDEXES.set(codes, index);
  }
  return index;
}

/** Medicare status words for the codes worth flagging. */
export const STATUS_NOTES: Record<string, string> = {
  N: "Medicare does not cover this code (status N)",
  X: "not paid under the Medicare fee schedule (status X: statutory exclusion)",
  E: "excluded from the fee schedule by regulation (status E)",
  P: "bundled or excluded (status P)",
  B: "bundled into another service; not paid separately (status B)",
  R: "restricted coverage (status R)",
  C: "priced by the Medicare contractor (status C)",
};

// ---------------------------------------------------------------- selection

export interface ServiceCodeChoice {
  codes: string[];
  reason: string;
}

export interface CodeSelectorModel {
  invoke(messages: Array<{ role: string; content: string }>): Promise<unknown>;
}

export const MAX_SELECTED = 6;
export const SERVICE_CODE_TIMEOUT_MS = 12_000;

const SelectionSchema = z.object({
  choices: z
    .array(z.number().int())
    .describe(
      "Numbers of the codes that bill the requested service; empty if none does.",
    ),
  reason: z.string().describe("One short sentence explaining the choice."),
});

export const SERVICE_CODE_SYSTEM = [
  "You choose the CPT/HCPCS codes that bill a requested medical service.",
  "You get the requested service, the diagnosis, and numbered codes with their short CMS descriptors (abbreviated: 'w/o dye' = without contrast, 'lwr extre' = lower extremity, 'jnt' = joint).",
  "",
  `Pick the codes, at most ${MAX_SELECTED}, that bill the requested service itself at the requested body site.`,
  "- When the request does not say which variant (with contrast, without contrast, or both; number of views; levels), pick the variants a clinician would choose between.",
  "- When the request names the variant, pick only that one.",
  "- Different services are different codes: never pick a code for another procedure, another imaging study, or another body site, even if the words overlap.",
  "- Do not pick add-on codes unless the request asks for that service.",
  "- If no code bills the requested service, return an empty list. An empty list is correct and common; never pick the closest code instead.",
].join("\n");

export function buildServiceCodePrompt(
  candidates: readonly ServiceCandidate[],
  request: { treatment?: string; diagnosis?: string },
): string {
  return [
    `Requested service: ${request.treatment?.trim() || "(not given)"}`,
    `Diagnosis: ${request.diagnosis?.trim() || "(not given)"}`,
    "",
    "Codes:",
    ...candidates.map((c, i) => `${i + 1}. ${c.code} ${c.description}`),
  ].join("\n");
}

async function defaultSelector(): Promise<CodeSelectorModel> {
  const { llmArticleSelector } = await import("@/lib/llm");
  return llmArticleSelector().withStructuredOutput(SelectionSchema, {
    name: "choose_service_codes",
  }) as unknown as CodeSelectorModel;
}

/**
 * The model's pick, or `undefined` when it cannot be trusted (disabled via
 * ARTICLE_SELECTOR_MODEL=off, timeout, error, malformed answer, or a number
 * that was not offered). An empty `codes` means no candidate bills the service.
 */
export async function selectServiceCodes(
  candidates: readonly ServiceCandidate[],
  request: { treatment?: string; diagnosis?: string },
  opts: { model?: CodeSelectorModel; timeoutMs?: number } = {},
): Promise<ServiceCodeChoice | undefined> {
  if (process.env.ARTICLE_SELECTOR_MODEL === "off") return undefined;
  if (candidates.length === 0)
    return { codes: [], reason: "No candidate codes." };

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const model = opts.model ?? (await defaultSelector());
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("service code selector timed out")),
        opts.timeoutMs ?? SERVICE_CODE_TIMEOUT_MS,
      );
    });
    const raw = await Promise.race([
      model.invoke([
        { role: "system", content: SERVICE_CODE_SYSTEM },
        { role: "user", content: buildServiceCodePrompt(candidates, request) },
      ]),
      timeout,
    ]);
    const parsed = SelectionSchema.safeParse(raw);
    if (!parsed.success) {
      console.warn("[ServiceCodeLookup] Malformed answer; no codes");
      return undefined;
    }
    const { choices, reason } = parsed.data;
    if (choices.some((n) => n < 1 || n > candidates.length)) {
      console.warn(
        `[ServiceCodeLookup] Answer [${choices.join(",")}] is outside 1-${candidates.length}; no codes`,
      );
      return undefined;
    }
    const codes = [...new Set(choices)]
      .slice(0, MAX_SELECTED)
      .map((n) => candidates[n - 1].code);
    return { codes, reason };
  } catch (err: unknown) {
    console.warn(
      `[ServiceCodeLookup] Failed (${err instanceof Error ? err.message : String(err)}); no codes`,
    );
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ------------------------------------------------------------------- lookup

export interface ServiceCodes {
  documentType: "fee-schedule";
  /** e.g. "CMS Physician Fee Schedule RVU27A" */
  source: string;
  title: string;
  cptCodes: Array<{ code: string; description: string; context: string }>;
  icd10Codes: [];
  note: string;
  selectionReason?: string;
}

let filePromise: Promise<DescriptorFile> | null = null;

function loadDescriptors(): Promise<DescriptorFile> {
  if (!filePromise) {
    filePromise = import("@/data/cptDescriptors.json")
      .then((m) => (m.default ?? m) as unknown as DescriptorFile)
      .catch((err) => {
        filePromise = null;
        throw err;
      });
  }
  return filePromise;
}

/** For tests: forget the loaded file. */
export function resetServiceCodeLookup(): void {
  filePromise = null;
}

export async function lookupServiceCodes(
  request: { treatment?: string; diagnosis?: string },
  opts: { model?: CodeSelectorModel; timeoutMs?: number } = {},
): Promise<ServiceCodes | null> {
  let file: DescriptorFile;
  try {
    file = await loadDescriptors();
  } catch (err: unknown) {
    console.warn(
      `[ServiceCodeLookup] Code list unavailable: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
  const candidates = serviceCandidates(file.codes ?? [], request.treatment);
  if (candidates.length === 0) {
    console.log(
      "[ServiceCodeLookup] No fee-schedule codes match the requested service",
    );
    return null;
  }
  const choice = await selectServiceCodes(candidates, request, opts);
  if (!choice || choice.codes.length === 0) {
    console.log(
      `[ServiceCodeLookup] ${choice ? "Selector: none" : "No selection"} of ${candidates.length} candidates`,
    );
    return null;
  }
  console.log(
    `[ServiceCodeLookup] Selected ${choice.codes.join(",")} of ${candidates.length} candidates`,
  );

  const source = `CMS Physician Fee Schedule${file.release ? ` ${file.release}` : ""}`;
  const byCode = new Map(candidates.map((c) => [c.code, c]));
  return {
    documentType: "fee-schedule",
    source,
    title: `CPT/HCPCS codes for ${request.treatment?.trim() || "the requested service"}`,
    cptCodes: choice.codes.map((code) => {
      const c = byCode.get(code)!;
      const status = STATUS_NOTES[c.status];
      return {
        code,
        description: c.description,
        context: `${source} code set, not a coverage policy${status ? `; ${status}` : ""}`,
      };
    }),
    icd10Codes: [],
    note:
      "No Medicare coverage document lists codes for this service, so these come from the " +
      "CMS fee schedule's code set. They identify what to bill; they do not show coverage.",
    ...(choice.reason ? { selectionReason: choice.reason } : {}),
  };
}
