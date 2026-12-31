import { priorAuthArtifactSchema } from '../artifactSchema'
import {
  goldenEvidence,
  makeArtifact,
  commercialMatch,
  commercialOutput,
} from '../__fixtures__/artifact'
import {
  NO_CODE_DESCRIPTION,
  UNRESOLVED_DETAIL,
  WRITE_ONCE_JSON_EXAMPLE,
  fillRepeats,
  fillReportText,
  logFill,
} from '../writeOnce'

const short = () => JSON.parse(WRITE_ONCE_JSON_EXAMPLE)

const rule = {
  id: 'initial-course',
  title: 'Initial course',
  status: 'met',
  detail: 'Up to 12 visits in 90 days are covered.',
  subCriteria: [
    { title: 'Duration', status: 'met', detail: 'Lasting 12 weeks or longer;' },
  ],
}

const report = (criteria: unknown[], necessity: unknown[]) =>
  ({
    ...makeArtifact(),
    medicarePolicies: [
      { type: 'NCD', policyId: '30.3.3', title: 'Acupuncture', criteria },
    ],
    medicalNecessityCriteria: necessity,
  }) as any

describe('the prompt example', () => {
  it('fills in to a valid report', () => {
    const { artifact, stats } = fillRepeats(short())
    expect(priorAuthArtifactSchema.safeParse(artifact).success).toBe(true)
    expect(stats).toEqual({
      codes: 3,
      criteria: 1,
      unresolvedCodes: 0,
      unresolvedRefs: 0,
      doubtfulRefs: 0,
    })
  })

  it('fills in to the full example, plus the one referenced criterion', () => {
    const { artifact } = fillRepeats(short())
    const full = makeArtifact()
    expect(artifact.requestOverview).toEqual(full.requestOverview)
    expect(artifact.medicarePolicies).toEqual(full.medicarePolicies)
    expect(artifact.medicalNecessityCriteria.slice(1)).toEqual(
      full.medicalNecessityCriteria,
    )
    expect(artifact.medicalNecessityCriteria[0]).toEqual({
      ...(full.medicarePolicies as any)[0].criteria[0],
      title: 'Study is reasonable and necessary',
    })
  })

  it('is on one line', () => {
    expect(WRITE_ONCE_JSON_EXAMPLE).not.toContain('\n')
  })
})

describe('fillRepeats: a report already in full', () => {
  it('comes back as the same object', () => {
    const full = makeArtifact()
    const res = fillRepeats(full)
    expect(res.changed).toBe(false)
    expect(res.artifact).toBe(full)
  })

  it('tolerates missing and malformed fields', () => {
    for (const bad of [
      {},
      { requestOverview: null, medicarePolicies: 'x', medicalNecessityCriteria: null },
      {
        medicarePolicies: [null, { criteria: null }],
        medicalNecessityCriteria: [null, 4],
      },
    ]) {
      expect(fillRepeats(bad).artifact).toBe(bad)
    }
  })
})

describe('fillRepeats: criteria', () => {
  it('copies status, detail and sub-criteria and keeps the reference title', () => {
    const { artifact } = fillRepeats(
      report([rule], [{ title: 'Visit limit', ref: 'initial-course' }]),
    )
    const { id: _id, ...first } = rule
    expect(artifact.medicarePolicies[0].criteria).toEqual([first])
    expect(artifact.medicalNecessityCriteria).toEqual([
      { ...first, title: 'Visit limit' },
    ])
  })

  it('leaves a criterion that was written in full exactly as written', () => {
    const own = {
      title: 'Initial course',
      status: 'unknown',
      detail: 'Up to 12 visits in 90 days are covered under the following circumstance:',
    }
    const { artifact } = fillRepeats(report([rule], [own]))
    expect(artifact.medicalNecessityCriteria).toEqual([own])
  })

  it('lets what the model wrote beside a reference win over the copy', () => {
    const { artifact } = fillRepeats(
      report([rule], [{ title: 'Visits', ref: 'initial-course', status: 'not_met' }]),
    )
    expect(artifact.medicalNecessityCriteria[0].status).toBe('not_met')
    expect(artifact.medicalNecessityCriteria[0].detail).toBe(rule.detail)
  })

  it('fills in references inside sub-criteria, and bare ids', () => {
    const { artifact } = fillRepeats(
      report(
        [rule],
        [{ title: 'All of', status: 'unknown', subCriteria: ['initial-course'] }],
      ),
    )
    expect(artifact.medicalNecessityCriteria[0].subCriteria[0].detail).toBe(rule.detail)
  })

  it('keeps an unresolved reference visible instead of dropping it', () => {
    const { artifact, stats } = fillRepeats(
      report(
        [rule],
        [{ title: 'Annual limit', ref: 'annual-limit' }, { ref: 'no-title' }],
      ),
    )
    expect(stats.unresolvedRefs).toBe(2)
    expect(artifact.medicalNecessityCriteria).toEqual([
      { title: 'Annual limit', status: 'unknown', detail: UNRESOLVED_DETAIL },
      { title: 'No title', status: 'unknown', detail: UNRESOLVED_DETAIL },
    ])
  })

  it('does not guess between two different criteria with one id', () => {
    const other = { ...rule, title: 'Stop rule', detail: 'Stop if not improving.' }
    const guess = fillRepeats(
      report([rule, other], [{ title: 'Something', ref: 'initial-course' }]),
    )
    expect(guess.stats.unresolvedRefs).toBe(1)

    const named = fillRepeats(
      report([rule, other], [{ title: 'Stop rule', ref: 'initial-course' }]),
    )
    expect(named.stats.unresolvedRefs).toBe(0)
    expect(named.artifact.medicalNecessityCriteria[0].detail).toBe(other.detail)
  })

  it('stops at a reference that leads back to itself', () => {
    const loop = {
      id: 'a',
      title: 'A',
      status: 'unknown',
      subCriteria: [{ title: 'Again', ref: 'a' }],
    }
    const { stats } = fillRepeats(report([loop], [{ title: 'A', ref: 'a' }]))
    expect(stats.unresolvedRefs).toBeGreaterThan(0)
  })

  it('counts a reference whose title has nothing to do with its target', () => {
    const { stats } = fillRepeats(
      report([rule], [{ title: 'Pregnancy', ref: 'initial-course' }]),
    )
    expect(stats.doubtfulRefs).toBe(1)
  })
})

describe('fillRepeats: suggested codes', () => {
  const withCodes = (codes: unknown[]) => {
    const a = makeArtifact() as any
    a.requestOverview.suggestedCpt = codes
    return a
  }

  it('takes the label from relevant codes and leaves its note behind', () => {
    const a = withCodes(['73721'])
    a.relevantCodes.cpt[0].note = 'verify laterality'
    expect(fillRepeats(a).artifact.requestOverview.suggestedCpt).toEqual([
      { code: '73721', label: a.relevantCodes.cpt[0].label },
    ])
  })

  it('falls back to the retrieved policy, then says so, and never drops a code', () => {
    const evidence = [
      commercialOutput([commercialMatch({ cptCodes: ['99999 — Rare service'] })]),
    ]
    const { artifact, stats } = fillRepeats(withCodes(['99999', '88888']), evidence)
    expect(artifact.requestOverview.suggestedCpt).toEqual([
      { code: '99999', label: 'Rare service' },
      { code: '88888', label: NO_CODE_DESCRIPTION },
    ])
    expect(stats.unresolvedCodes).toBe(1)
  })

  it('accepts codes and labelled codes in one list', () => {
    const labelled = { code: '73722', label: 'Written out' }
    const { artifact } = fillRepeats(withCodes([labelled, '73721']))
    expect(artifact.requestOverview.suggestedCpt[0]).toEqual(labelled)
    expect(artifact.requestOverview.suggestedCpt[1].label).toBeTruthy()
  })
})

describe('fillReportText', () => {
  it('returns text that is not a report untouched', () => {
    for (const t of ['', 'Which state is the patient in?', '{"action":"search"}']) {
      expect(fillReportText(t)).toBe(t)
    }
  })

  it('returns a full report byte for byte', () => {
    const text = JSON.stringify(makeArtifact(), null, 2)
    expect(fillReportText(text)).toBe(text)
  })

  it('fills in a report that was cut off', () => {
    const cut = WRITE_ONCE_JSON_EXAMPLE.slice(
      0,
      WRITE_ONCE_JSON_EXAMPLE.indexOf('"relevantCodes"'),
    )
    const out = JSON.parse(fillReportText(cut, goldenEvidence()))
    expect(out.requestOverview.suggestedCpt[0].label).toBeTruthy()
    expect(out.medicalNecessityCriteria[0].detail).toContain('reasonable and necessary')
    expect(JSON.stringify(out)).not.toMatch(/"(ref|id)":/)
  })
})

describe('logFill', () => {
  afterEach(() => jest.restoreAllMocks())

  it('warns only when something could not be filled in', () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {})
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const ok = {
      codes: 1,
      criteria: 2,
      unresolvedCodes: 0,
      unresolvedRefs: 0,
      doubtfulRefs: 0,
    }
    logFill(ok, 'u1')
    expect(log).toHaveBeenCalledTimes(1)
    logFill({ ...ok, unresolvedRefs: 1 })
    expect(warn).toHaveBeenCalledTimes(1)
  })
})
