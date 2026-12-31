/**
 * The report as a reader sees it: every passage once.
 *
 * The data holds some passages twice on purpose. API and MCP callers read
 * `medicalNecessityCriteria` and `medicarePolicies` separately, and saved
 * reports were written that way. On a page the second copy is only noise, so
 * every renderer (web, PDF, markdown, MCP view) passes the report through here
 * first and the data itself stays complete.
 *
 *  - A policy criterion that Medical Necessity Criteria also states is shown
 *    there, marked with the policy it comes from. Anything only the policy says
 *    stays under the policy.
 *  - A code's description is shown in Relevant Codes. Request Overview keeps
 *    the code itself.
 *
 * Only a word-for-word match counts, and only when the status agrees. If in
 * doubt a passage stays: a repeat is untidy, a missing criterion is wrong.
 */

import type { Criterion, LabeledCode, PartialPriorAuthArtifact } from './artifactSchema'
import { normalizeCode } from './backfillCodes'

/**
 * What this adds to a criterion and a policy. Kept off the artifact types: it
 * exists only between here and a renderer, and is read through the two
 * functions below.
 */
interface ShownCriterion extends Omit<Partial<Criterion>, 'subCriteria'> {
  subCriteria?: ShownCriterion[]
  sources?: string[]
}

interface ShownPolicy {
  criteria?: ShownCriterion[]
  listedBelow?: 'some' | 'all'
}

/** Policies that state a shown criterion word for word: "NCD 220.2, LCD L33575". */
export function criterionSource(criterion: object | null | undefined): string {
  return ((criterion as ShownCriterion | null)?.sources ?? []).join(', ')
}

/** The line that stands in for the criteria shown elsewhere, or "". */
export function listedBelowText(policy: object | null | undefined): string {
  const listed = (policy as ShownPolicy | null)?.listedBelow
  if (!listed) return ''
  return listed === 'all'
    ? "This policy's criteria are listed under Medical Necessity Criteria."
    : "The rest of this policy's criteria are listed under Medical Necessity Criteria."
}

/** Word for word, ignoring case, spacing and a trailing stop or semicolon. */
const norm = (s: unknown): string =>
  typeof s === 'string'
    ? s
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .replace(/[\s.;,:]+$/, '')
        .trim()
    : ''

const textOf = (c: ShownCriterion): string => norm(c.detail) || norm(c.title)

/** A title that says the text under it is NOT covered carries meaning. */
const EXCLUDES = /non-?\s?cover|not\s+(?:\w+\s+)?cover|exclu|contraindicat|limitation/i

function flatten(list: ShownCriterion[]): ShownCriterion[] {
  return list.flatMap((c) => [c, ...flatten(c.subCriteria ?? [])])
}

/** Copies, so marking sources never touches the caller's report. */
const copy = (list: readonly unknown[]): ShownCriterion[] =>
  list
    .filter((c): c is ShownCriterion => !!c && typeof c === 'object')
    .map((c) => ({
      ...c,
      ...(Array.isArray(c.subCriteria) ? { subCriteria: copy(c.subCriteria) } : {}),
    }))

export function showOnce<T extends PartialPriorAuthArtifact>(report: T): T {
  const out: Record<string, unknown> = { ...report }

  // --- criteria -----------------------------------------------------------
  const policies = Array.isArray(report.medicarePolicies) ? report.medicarePolicies : []
  if (policies.length > 0 && Array.isArray(report.medicalNecessityCriteria)) {
    const necessity = copy(report.medicalNecessityCriteria)
    const all = flatten(necessity)

    const sameStatus = (a: ShownCriterion, b: ShownCriterion): boolean =>
      !a.status || !b.status || a.status === b.status

    const stated = (c: ShownCriterion): ShownCriterion | undefined =>
      all.find(
        (n) =>
          textOf(n) !== '' &&
          textOf(n) === textOf(c) &&
          sameStatus(n, c) &&
          (!EXCLUDES.test(c.title ?? '') || EXCLUDES.test(`${n.title} ${n.detail}`)),
      )

    /** What is left of a policy criterion once the stated parts are taken out. */
    const remainder = (c: ShownCriterion, label: string): ShownCriterion | null => {
      const twin = stated(c)
      if (!twin) return c
      const within = flatten([twin])
      const left = (c.subCriteria ?? []).flatMap((s) => {
        // A lead-in ("cLBP is defined as: ...") can sit in front of the same
        // words, but only trust that inside the criterion that matched.
        const inside = within.some(
          (n) => sameStatus(n, s) && textOf(s) !== '' && textOf(n).includes(textOf(s)),
        )
        if (inside && !s.subCriteria?.length) return []
        return remainder(s, label) ?? []
      })
      twin.sources = [...new Set([...(twin.sources ?? []), label])]
      if (left.length === 0) return null
      // Its own text is shown below; the title is kept to place what is left.
      return { title: c.title, status: c.status, subCriteria: left }
    }

    out.medicarePolicies = policies.map((p) => {
      if (!p || !Array.isArray(p.criteria)) return p
      const before = copy(p.criteria)
      const label = [p.type, p.policyId || p.title].filter(Boolean).join(' ')
      const criteria = before.flatMap((c) => remainder(c, label) ?? [])
      const moved = before.some((c, i) => criteria[i] !== c)
      return {
        ...p,
        criteria,
        ...(moved ? { listedBelow: criteria.length ? 'some' : 'all' } : {}),
      }
    })
    out.medicalNecessityCriteria = necessity
  }

  // --- code descriptions --------------------------------------------------
  const overview = report.requestOverview
  const relevant = report.relevantCodes
  if (overview && relevant) {
    const once = (
      codes: Partial<LabeledCode>[] | undefined,
      table: Partial<LabeledCode>[] | undefined,
    ) =>
      Array.isArray(codes)
        ? codes.map((c) =>
            c?.label &&
            (table ?? []).some(
              (r) =>
                normalizeCode(r?.code) === normalizeCode(c.code) &&
                norm(r?.label) === norm(c.label),
            )
              ? { ...c, label: '' }
              : c,
          )
        : codes
    out.requestOverview = {
      ...overview,
      cpt: once(overview.cpt, relevant.cpt),
      icd10: once(overview.icd10, relevant.icd10),
      ...(overview.suggestedCpt
        ? { suggestedCpt: once(overview.suggestedCpt, relevant.cpt) }
        : {}),
      ...(overview.suggestedIcd10
        ? { suggestedIcd10: once(overview.suggestedIcd10, relevant.icd10) }
        : {}),
    }
  }

  return out as T
}
