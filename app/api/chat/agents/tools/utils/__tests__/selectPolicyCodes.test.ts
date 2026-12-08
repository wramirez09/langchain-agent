import { selectPolicyCodes, MAX_ICD10_CODES } from '../selectPolicyCodes'
import type { ExtractedPolicyDetails } from '../policyDetailTypes'

const code = (c: string, description: string) => ({
  code: c,
  description,
  context: 'covered diagnosis (article code list)',
})

// Unrelated codes first, the way CMS orders them (by chapter), so a ranker
// that just took the head of the list would fail these tests.
const filler = Array.from({ length: 40 }, (_, i) =>
  code(`A18.${String(i).padStart(2, '0')}`, `Tuberculosis of eye, variant ${i}`),
)

function details(icd10Codes = filler): ExtractedPolicyDetails {
  return {
    priorAuthRequired: 'UNKNOWN',
    medicalNecessityCriteria: [],
    icd10Codes,
    cptCodes: [code('73721', 'MRI any joint of lower extremity')],
    requiredDocumentation: [],
    limitationsExclusions: [],
    summary: 'Billing and Coding: MRI',
  }
}

const kneeCodes = [
  code('M25.561', 'Pain in right knee'),
  code('M25.562', 'Pain in left knee'),
  code('M23.8X1', 'Other internal derangements of right knee'),
  code('S82.001A', 'Unspecified fracture of right patella, initial encounter'),
]

describe('selectPolicyCodes', () => {
  it('passes a short list through untouched', () => {
    const d = details(kneeCodes)
    expect(selectPolicyCodes(d, { diagnosis: 'knee pain' })).toBe(d)
  })

  it('ranks codes by the diagnosis and never pads with unrelated ones', () => {
    const out = selectPolicyCodes(details([...filler, ...kneeCodes]), {
      diagnosis: 'Knee pain for over 4 weeks with negative X-rays for fracture and knee locking',
      treatment: 'MRI of the knee',
    })
    const codes = out.icd10Codes.map((c) => c.code)
    expect(codes.slice(0, 2)).toEqual(['M25.561', 'M25.562'])
    expect(codes).toEqual(expect.arrayContaining(['M23.8X1', 'S82.001A']))
    expect(codes.some((c) => c.startsWith('A18'))).toBe(false)
    expect(out.icd10CodesNote).toMatch(/Showing 4 of 44 covered ICD-10 codes/)
    expect(out.cptCodes).toHaveLength(1)
  })

  it('puts a user-supplied code first, then its category', () => {
    const out = selectPolicyCodes(details([...filler, ...kneeCodes]), {
      icd10: ['m25.562'],
      diagnosis: 'knee pain',
    })
    expect(out.icd10Codes[0].code).toBe('M25.562')
    expect(out.icd10Codes[1].code).toBe('M25.561')
  })

  it('caps the list at the maximum', () => {
    const many = Array.from({ length: 60 }, (_, i) => code(`M25.5${i}`, 'Pain in knee'))
    const out = selectPolicyCodes(details(many), { diagnosis: 'knee pain' })
    expect(out.icd10Codes).toHaveLength(MAX_ICD10_CODES)
  })

  it('without a hint, keeps the first codes and says so', () => {
    const out = selectPolicyCodes(details(), {})
    expect(out.icd10Codes).toHaveLength(MAX_ICD10_CODES)
    expect(out.icd10Codes[0].code).toBe('A18.00')
    expect(out.icd10CodesNote).toMatch(/no diagnosis was given/)
  })

  it('keeps the head of an undescribed (regex-lifted NCD/LCD) list instead of emptying it', () => {
    const bare = Array.from({ length: 30 }, (_, i) => ({
      code: `E11.${i}`,
      description: '',
      context: 'supports medical necessity',
    }))
    const out = selectPolicyCodes(details(bare), { diagnosis: 'knee pain' })
    expect(out.icd10Codes).toHaveLength(MAX_ICD10_CODES)
    expect(out.icd10Codes[0].code).toBe('E11.0')
    expect(out.icd10CodesNote).toMatch(/could not be ranked/)
  })

  it('returns no codes and an honest note when nothing matches', () => {
    const out = selectPolicyCodes(details(), { diagnosis: 'knee pain' })
    expect(out.icd10Codes).toEqual([])
    expect(out.icd10CodesNote).toMatch(/None of the 40 covered ICD-10 codes/)
  })
})
