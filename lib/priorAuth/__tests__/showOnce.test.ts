import { makeArtifact } from '../__fixtures__/artifact'
import { criterionSource, listedBelowText, showOnce } from '../showOnce'

const crit = (title: string, detail?: string, more: object = {}) => ({
  title,
  status: 'unknown',
  ...(detail ? { detail } : {}),
  ...more,
})

const report = (criteria: unknown[], necessity: unknown[], more: object = {}) =>
  ({
    ...makeArtifact(),
    medicarePolicies: [
      { type: 'NCD', policyId: '30.3.3', title: 'Acupuncture', criteria },
    ],
    medicalNecessityCriteria: necessity,
    ...more,
  }) as any

describe('showOnce: criteria', () => {
  it('shows a repeated criterion once, under medical necessity, with its source', () => {
    const shown = showOnce(
      report(
        [crit('Annual maximum', 'No more than 20 treatments annually')],
        [crit('Annual limit', 'No more than 20 treatments annually.')],
      ),
    )
    expect(shown.medicarePolicies[0].criteria).toEqual([])
    expect(listedBelowText(shown.medicarePolicies[0])).toMatch(/^This policy's criteria/)
    expect(shown.medicalNecessityCriteria).toHaveLength(1)
    expect(criterionSource(shown.medicalNecessityCriteria[0])).toBe('NCD 30.3.3')
  })

  it('keeps text only the policy states', () => {
    const only = crit('Severe osteoarthritis', 'Lavage for severe osteoarthritis')
    const shown = showOnce(
      report([crit('A', 'Shared text'), only], [crit('B', 'Shared text')]),
    )
    expect(shown.medicarePolicies[0].criteria).toEqual([only])
    expect(listedBelowText(shown.medicarePolicies[0])).toMatch(/^The rest of/)
  })

  it.each([
    ['different wording', crit('A', 'At least 6 weeks'), crit('A', 'At least 4 weeks')],
    [
      'text that merely contains it',
      crit('A', 'Knee pain'),
      crit('A', 'Knee pain is not covered'),
    ],
    ['a different status', crit('A', 'Same', { status: 'met' }), crit('A', 'Same')],
    [
      'a title that says it is not covered',
      crit('Noncovered: lavage', 'Same'),
      crit('Lavage', 'Same'),
    ],
  ])('keeps both for %s', (_name, policy, necessity) => {
    const shown = showOnce(report([policy], [necessity]))
    expect(shown.medicarePolicies[0].criteria).toEqual([policy])
    expect(listedBelowText(shown.medicarePolicies[0])).toBe('')
    expect(criterionSource(shown.medicalNecessityCriteria[0])).toBe('')
  })

  it('finds sub-criteria behind a lead-in or listed on their own', () => {
    const policy = crit('Covered', 'Covered for back pain:', {
      subCriteria: [
        crit('Duration', 'Lasting 12 weeks or longer;'),
        crit('Surgery', 'not associated with surgery'),
      ],
    })
    const shown = showOnce(
      report(
        [policy],
        [
          crit('Back pain', 'Covered for back pain:', {
            subCriteria: [
              crit('Duration', 'cLBP is defined as: Lasting 12 weeks or longer;'),
            ],
          }),
          crit('No surgery', 'Not associated with surgery'),
        ],
      ),
    )
    expect(shown.medicarePolicies[0].criteria).toEqual([])
  })

  it('leaves only the sub-criteria that appear nowhere else', () => {
    const extra = crit('Definition', 'cLBP is defined as:')
    const shown = showOnce(
      report(
        [
          crit('Covered', 'Covered for back pain:', {
            subCriteria: [extra, crit('S', 'no surgery')],
          }),
        ],
        [
          crit('Back pain', 'Covered for back pain:', {
            subCriteria: [crit('S', 'no surgery')],
          }),
        ],
      ),
    )
    expect(shown.medicarePolicies[0].criteria).toEqual([
      { title: 'Covered', status: 'unknown', subCriteria: [extra] },
    ])
  })

  it('names every policy that states a criterion', () => {
    const a = report([crit('A', 'Same')], [crit('A', 'Same')])
    a.medicarePolicies.push({
      type: 'LCD',
      policyId: 'L1',
      title: 'Local',
      criteria: [crit('A', 'Same')],
    })
    expect(criterionSource(showOnce(a).medicalNecessityCriteria[0])).toBe(
      'NCD 30.3.3, LCD L1',
    )
  })

  it('does not change the report it was given', () => {
    const a = report([crit('A', 'Same')], [crit('A', 'Same')])
    const before = JSON.stringify(a)
    showOnce(a)
    expect(JSON.stringify(a)).toBe(before)
  })

  it('loses no criterion text from the example report', () => {
    const texts = (list: any[] = []): string[] =>
      list.flatMap((c) => [c.detail, ...texts(c.subCriteria)])
    const all = (r: any) => [
      ...texts(r.medicalNecessityCriteria),
      ...r.medicarePolicies.flatMap((p: any) => texts(p.criteria)),
    ]
    const full = makeArtifact()
    expect(new Set(all(showOnce(full)))).toEqual(new Set(all(full)))
  })
})

describe('showOnce: codes', () => {
  it('describes a code in relevant codes only, and keeps the code itself', () => {
    const full = makeArtifact() as any
    const shown = showOnce(full)
    expect(shown.requestOverview.suggestedCpt.map((c: any) => c.code)).toEqual(
      full.requestOverview.suggestedCpt.map((c: any) => c.code),
    )
    expect(shown.requestOverview.suggestedCpt.every((c: any) => c.label === '')).toBe(
      true,
    )
    expect(shown.relevantCodes).toEqual(full.relevantCodes)
  })

  it('keeps a description that relevant codes does not have', () => {
    const a = makeArtifact() as any
    a.requestOverview.suggestedCpt = [
      { code: '99999', label: 'Not in the table' },
      { code: '73721', label: 'Worded differently' },
    ]
    expect(showOnce(a).requestOverview.suggestedCpt).toEqual(
      a.requestOverview.suggestedCpt,
    )
  })
})

describe('showOnce: partial reports', () => {
  it.each([
    [{}],
    [{ medicarePolicies: [null] }],
    [{ requestOverview: {} }],
    [{ medicalNecessityCriteria: [null] }],
  ])('tolerates %p', (partial) => {
    expect(() => showOnce(partial as any)).not.toThrow()
  })
})
