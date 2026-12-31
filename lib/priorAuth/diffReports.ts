/**
 * What changed between two reports for the same request.
 *
 * Used to check a prompt change against the version before it. The model never
 * writes the same report twice, so a difference means little by itself: compare
 * it with how much two runs of the SAME prompt differ.
 */

import type { PartialPriorAuthArtifact } from './artifactSchema'
import { normalizeCode } from './backfillCodes'

export interface ReportDiff {
  determination?: [from: string, to: string]
  priorAuthRequired?: [from: string, to: string]
  /** codes in one report and not the other, prefixed with their list */
  codesLost: string[]
  codesGained: string[]
  /** criterion text in one report that appears nowhere in the other */
  criteriaLost: string[]
  criteriaGained: string[]
  /** figures (thresholds, ages, durations) in the first report's criteria only */
  numbersLost: string[]
  /** same criterion text, judged differently */
  statusChanged: string[]
}

type CriterionLike = {
  title?: string
  detail?: string
  status?: string
  subCriteria?: unknown
}

const squash = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.%<>=/]+/gu, ' ')
    .trim()

/** Every criterion in the report, flattened, keyed by its text. */
function criteriaOf(r: PartialPriorAuthArtifact): Map<string, CriterionLike> {
  const out = new Map<string, CriterionLike>()
  const walk = (list: unknown): void => {
    if (!Array.isArray(list)) return
    for (const c of list as CriterionLike[]) {
      if (!c || typeof c !== 'object') continue
      const key = squash(c.detail || c.title || '')
      if (key && !out.has(key)) out.set(key, c)
      walk(c.subCriteria)
    }
  }
  walk(r.medicalNecessityCriteria)
  for (const p of r.medicarePolicies ?? []) walk(p?.criteria)
  return out
}

function codesOf(r: PartialPriorAuthArtifact): Set<string> {
  const out = new Set<string>()
  const add = (list: unknown, name: string): void => {
    if (!Array.isArray(list)) return
    for (const c of list) {
      const code = normalizeCode((c as { code?: unknown } | null)?.code)
      if (code) out.add(`${name} ${code}`)
    }
  }
  add(r.relevantCodes?.cpt, 'cpt')
  add(r.relevantCodes?.icd10, 'icd10')
  add(r.requestOverview?.suggestedCpt, 'suggested cpt')
  add(r.requestOverview?.suggestedIcd10, 'suggested icd10')
  return out
}

const minus = <T>(a: Iterable<T>, b: { has(v: T): boolean }): T[] =>
  [...a].filter((v) => !b.has(v))

const numbersIn = (text: string): Set<string> =>
  new Set(text.match(/\d+(?:\.\d+)?%?/g) ?? [])

export function diffReports(
  from: PartialPriorAuthArtifact,
  to: PartialPriorAuthArtifact,
): ReportDiff {
  const [a, b] = [criteriaOf(from), criteriaOf(to)]
  const [aText, bText] = [[...a.keys()].join('\n'), [...b.keys()].join('\n')]
  const [aCodes, bCodes] = [codesOf(from), codesOf(to)]

  // Text that moved into a longer criterion, or was split out of one, is still
  // in the report, so look for it anywhere in the other side's criteria.
  const absent = (keys: Map<string, CriterionLike>, text: string): string[] =>
    [...keys].filter(([k]) => !text.includes(k)).map(([, c]) => c.detail || c.title || '')

  const pair = (x?: string, y?: string): [string, string] | undefined =>
    x === y ? undefined : [x ?? '(none)', y ?? '(none)']

  return {
    determination: pair(from.summary?.determination, to.summary?.determination),
    priorAuthRequired: pair(from.priorAuthRequired, to.priorAuthRequired),
    codesLost: minus(aCodes, bCodes),
    codesGained: minus(bCodes, aCodes),
    criteriaLost: absent(a, bText),
    criteriaGained: absent(b, aText),
    numbersLost: minus(numbersIn(aText), numbersIn(bText)),
    statusChanged: [...a]
      .filter(([k, c]) => b.has(k) && b.get(k)!.status !== c.status)
      .map(([k, c]) => `${c.title}: ${c.status} -> ${b.get(k)!.status}`),
  }
}
