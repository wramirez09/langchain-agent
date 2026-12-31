/**
 * Fill in the parts of a report the model wrote only once.
 *
 * A report repeats itself by design: the suggested codes are also in
 * `relevantCodes`, and most Medicare policy criteria appear again under
 * `medicalNecessityCriteria`. Writing both copies took about a quarter of the
 * model's output on Medicare reports, and output length is what makes a report
 * slow. So the model writes each repeated passage once and points at it:
 *
 *  - `requestOverview.suggestedCpt` / `.suggestedIcd10` hold bare code strings;
 *    the label comes from `relevantCodes`.
 *  - a policy criterion carries an `id`, and a medical-necessity criterion with
 *    the same text is written as `{ title, ref }`.
 *
 * This module turns that back into the full `PriorAuthArtifact` before the
 * review gate, storage or any client sees it, so the short form never leaves
 * the server. A report already written in full passes through as the same
 * object, which is what keeps `REPORT_WRITE_ONCE=off` and a model that ignores
 * the instruction working.
 *
 * Nothing is ever dropped. A code or reference that cannot be resolved is kept
 * with what the model did write, and counted so the log shows it.
 */

import {
  ARTIFACT_JSON_EXAMPLE,
  type LabeledCode,
  type PriorAuthArtifact,
} from './artifactSchema'
import { contentTokens, normalizeCode, type ToolMessageRecord } from './backfillCodes'
import { parsePartialJson } from './partialJson'
import { buildEvidenceIndex } from './review/evidence'

/** Shown when neither the report nor the retrieved policy describes a code. */
export const NO_CODE_DESCRIPTION = 'Description not listed'

/** Shown for a reference that cannot be followed, so the gap is visible. */
export const UNRESOLVED_DETAIL =
  'See the Medicare policy criteria in this report for the full text.'

/** `off` restores the instructions that have the model write every copy. */
export function writeOnceEnabled(): boolean {
  return process.env.REPORT_WRITE_ONCE !== 'off'
}

export interface FillStats {
  /** suggested codes and criteria filled in from the first copy */
  codes: number
  criteria: number
  /** codes with no label in the report or the retrieved policies */
  unresolvedCodes: number
  /** references to an id the report never defined, or defined twice */
  unresolvedRefs: number
  /** references whose own title shares no word with what they point at */
  doubtfulRefs: number
}

export interface FillResult<T> {
  artifact: T
  /** false when the report was already in full; `artifact` is then the input */
  changed: boolean
  stats: FillStats
}

type Json = Record<string, unknown>

const isObject = (v: unknown): v is Json =>
  !!v && typeof v === 'object' && !Array.isArray(v)

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** `prior-imaging` -> `Prior imaging`, for a reference that has no title. */
function titleFromId(id: string): string {
  const words = id.replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Every criterion that carries an `id`, at any depth. */
function collectDefinitions(lists: unknown[]): Map<string, Json[]> {
  const found = new Map<string, Json[]>()
  const walk = (list: unknown): void => {
    if (!Array.isArray(list)) return
    for (const c of list) {
      if (!isObject(c)) continue
      const id = str(c.id)
      if (id && c.ref === undefined) found.set(id, [...(found.get(id) ?? []), c])
      walk(c.subCriteria)
    }
  }
  lists.forEach(walk)
  return found
}

/**
 * Expand the short form into the full report. Pure and tolerant: every field
 * may be absent or the wrong type, because the input is model output.
 */
export function fillRepeats<T extends object>(
  report: T,
  toolMessages: readonly ToolMessageRecord[] = [],
): FillResult<T> {
  const stats: FillStats = {
    codes: 0,
    criteria: 0,
    unresolvedCodes: 0,
    unresolvedRefs: 0,
    doubtfulRefs: 0,
  }
  const src = report as Json
  const out: Json = { ...src }
  let changed = false

  // --- suggested codes ----------------------------------------------------
  const relevant = isObject(src.relevantCodes) ? src.relevantCodes : {}
  let evidence: ReturnType<typeof buildEvidenceIndex> | undefined

  const describe = (code: string, list: unknown): LabeledCode => {
    const key = normalizeCode(code)
    const first = (Array.isArray(list) ? list : []).find(
      (c) => isObject(c) && normalizeCode(c.code) === key && str(c.label),
    ) as Json | undefined
    // The label only. A `note` is written about the code's place in
    // `relevantCodes`, and suggested codes have never carried one.
    if (first) return { code, label: str(first.label) }

    evidence ??= buildEvidenceIndex(toolMessages)
    const hit = evidence.byCode.get(key)?.find((h) => h.label.trim())
    if (hit) return { code, label: hit.label.trim() }

    stats.unresolvedCodes++
    return { code, label: NO_CODE_DESCRIPTION }
  }

  if (isObject(src.requestOverview)) {
    const overview: Json = { ...src.requestOverview }
    for (const [field, list] of [
      ['suggestedCpt', relevant.cpt],
      ['suggestedIcd10', relevant.icd10],
    ] as const) {
      const codes = overview[field]
      if (!Array.isArray(codes)) continue
      if (!codes.some((c) => typeof c === 'string')) continue
      overview[field] = codes
        .filter((c) => typeof c !== 'string' || c.trim())
        .map((c) => {
          if (typeof c !== 'string') return c
          stats.codes++
          return describe(c.trim(), list)
        })
      changed = true
    }
    out.requestOverview = overview
  }

  // --- criteria -----------------------------------------------------------
  const policies = Array.isArray(src.medicarePolicies) ? src.medicarePolicies : []
  const definitions = collectDefinitions([
    ...policies.map((p) => (isObject(p) ? p.criteria : undefined)),
    src.medicalNecessityCriteria,
  ])

  const fill = (entry: unknown, trail: readonly string[]): unknown => {
    // A bare id where a criterion belongs is a reference without a title.
    const c: unknown = typeof entry === 'string' ? { ref: entry } : entry
    if (!isObject(c)) return entry

    const { id, ref, ...own } = c
    if (id !== undefined || ref !== undefined) changed = true
    if (ref === undefined) return withSubCriteria(own, trail)

    const key = str(ref)
    const matches = definitions.get(key) ?? []
    // The same id on two criteria that say different things: only one of them
    // can be meant, and a guess would put the wrong policy text under this
    // title. The title decides when it names exactly one of them.
    const sameText = matches.every(
      (m) =>
        str(m.detail) === str(matches[0].detail) &&
        !m.subCriteria === !matches[0].subCriteria,
    )
    const target = sameText
      ? matches.slice(0, 1)
      : matches.filter((m) => str(m.title) === str(own.title))
    if (target.length !== 1 || trail.includes(key)) {
      stats.unresolvedRefs++
      return withSubCriteria(
        {
          ...own,
          title: str(own.title) || titleFromId(key),
          status: own.status ?? 'unknown',
          detail: own.detail ?? UNRESOLVED_DETAIL,
        },
        trail,
      )
    }

    const { id: _id, ...first } = target[0]
    stats.criteria++
    if (str(own.title) && !related(str(own.title), first)) stats.doubtfulRefs++
    // Anything the model did write beside the reference wins over the copy.
    return withSubCriteria({ ...first, ...own }, [...trail, key])
  }

  const withSubCriteria = (c: Json, trail: readonly string[]): Json =>
    Array.isArray(c.subCriteria)
      ? { ...c, subCriteria: c.subCriteria.map((s) => fill(s, trail)) }
      : c

  if (Array.isArray(src.medicarePolicies)) {
    out.medicarePolicies = policies.map((p) =>
      isObject(p) && Array.isArray(p.criteria)
        ? { ...p, criteria: p.criteria.map((c) => fill(c, [])) }
        : p,
    )
  }
  if (Array.isArray(src.medicalNecessityCriteria)) {
    out.medicalNecessityCriteria = src.medicalNecessityCriteria.map((c) => fill(c, []))
  }

  return changed
    ? { artifact: out as T, changed, stats }
    : { artifact: report, changed, stats }
}

/** Does a reference's title share a word with the criterion it points at? */
function related(title: string, target: Json): boolean {
  const words = contentTokens(title)
  if (words.size === 0) return true
  const subs = Array.isArray(target.subCriteria) ? target.subCriteria : []
  const text = contentTokens(
    [target, ...subs]
      .filter(isObject)
      .flatMap((c) => [str(c.title), str(c.detail)])
      .join(' '),
  )
  for (const w of words) if (text.has(w)) return true
  return false
}

/** One line per report. Counts only: titles and ids can echo clinical text. */
export function logFill(stats: FillStats, userId?: string): void {
  const { codes, criteria, unresolvedCodes, unresolvedRefs, doubtfulRefs } = stats
  const line =
    `[Report] filled codes=${codes} criteria=${criteria} ` +
    `unresolvedCodes=${unresolvedCodes} unresolvedRefs=${unresolvedRefs} ` +
    `doubtfulRefs=${doubtfulRefs}${userId ? ` user=${userId}` : ''}`
  if (unresolvedCodes || unresolvedRefs || doubtfulRefs) console.warn(line)
  else console.log(line)
}

/**
 * The same expansion for the paths that send raw text: the watchdog, a review
 * that threw, a stream that broke off. Returns the input unchanged when it is
 * not a report or is already in full, and never throws.
 */
export function fillReportText(
  text: string,
  toolMessages: readonly ToolMessageRecord[] = [],
): string {
  try {
    const parsed = parsePartialJson<Json>(text)
    if (!isObject(parsed)) return text
    if (!('requestOverview' in parsed) && !('medicalNecessityCriteria' in parsed)) {
      return text
    }
    const { artifact, changed } = fillRepeats(parsed, toolMessages)
    return changed ? JSON.stringify(artifact) : text
  } catch (e) {
    console.error('[Report] could not fill in repeats:', e)
    return text
  }
}

/**
 * The prompt's example in the short form, built from the full one so the two
 * cannot drift apart. On one line, because the model copies the layout it is
 * shown and indentation is output it has to write.
 */
export const WRITE_ONCE_JSON_EXAMPLE = ((): string => {
  const full = JSON.parse(ARTIFACT_JSON_EXAMPLE) as PriorAuthArtifact
  const ids = [['reasonable-necessary'], ['failed-conservative', 'internal-derangement']]
  return JSON.stringify({
    ...full,
    requestOverview: {
      ...full.requestOverview,
      suggestedCpt: full.requestOverview.suggestedCpt?.map((c) => c.code),
    },
    medicarePolicies: full.medicarePolicies?.map((p, i) => ({
      ...p,
      criteria: p.criteria?.map((c, j) => ({ id: ids[i][j], ...c })),
    })),
    medicalNecessityCriteria: [
      { title: 'Study is reasonable and necessary', ref: 'reasonable-necessary' },
      // Written out: these say something the policy entries above do not.
      ...full.medicalNecessityCriteria,
    ],
  })
})()
