import { makeArtifact } from '../__fixtures__/artifact'
import { diffReports } from '../diffReports'

const base = () => makeArtifact() as any

describe('diffReports', () => {
  it('finds nothing between a report and itself', () => {
    expect(diffReports(base(), base())).toEqual({
      determination: undefined,
      priorAuthRequired: undefined,
      codesLost: [],
      codesGained: [],
      criteriaLost: [],
      criteriaGained: [],
      numbersLost: [],
      statusChanged: [],
    })
  })

  it('reports a changed decision, status, code, criterion and figure', () => {
    const b = base()
    b.summary.determination = 'likely_denial'
    b.priorAuthRequired = 'YES'
    b.relevantCodes.cpt = b.relevantCodes.cpt.slice(1)
    b.medicalNecessityCriteria[1].status = 'met'
    const a = base()
    a.medicalNecessityCriteria.push({
      title: 'BMI',
      status: 'unknown',
      detail: 'BMI under 41.5',
    })

    const d = diffReports(a, b)
    expect(d.determination).toEqual(['more_info_needed', 'likely_denial'])
    expect(d.priorAuthRequired).toEqual(['CONDITIONAL', 'YES'])
    expect(d.codesLost).toEqual(['cpt 73721'])
    expect(d.criteriaLost).toEqual(['BMI under 41.5'])
    expect(d.numbersLost).toEqual(['41.5'])
    expect(d.statusChanged).toHaveLength(1)
  })

  it('does not call text lost when it moved into a longer criterion', () => {
    const b = base()
    b.medicalNecessityCriteria[1].detail = `Also: ${b.medicalNecessityCriteria[1].detail}`
    expect(diffReports(base(), b).criteriaLost).toEqual([])
  })
})
