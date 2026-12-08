jest.mock('../utils/cmsCoverageApiClient', () => ({
  cmsCoverageApiClient: {
    fetchNcd: jest.fn(),
    fetchLcd: jest.fn(),
    fetchArticle: jest.fn(),
  },
}))

import { medicarePolicyDetailTool } from '../medicarePolicyDetailTool'
import { cmsCoverageApiClient } from '../utils/cmsCoverageApiClient'

const fetchNcd = cmsCoverageApiClient.fetchNcd as jest.Mock
const fetchLcd = cmsCoverageApiClient.fetchLcd as jest.Mock
const fetchArticle = cmsCoverageApiClient.fetchArticle as jest.Mock

const sampleDetails = {
  priorAuthRequired: 'YES' as const,
  medicalNecessityCriteria: ['criterion A'],
  icd10Codes: [{ code: 'E11.65', description: 'Type 2', context: 'supports medical necessity' }],
  cptCodes: [{ code: '95250', description: 'CGM', context: 'covered procedure code' }],
  requiredDocumentation: ['doc 1'],
  limitationsExclusions: ['limit 1'],
  summary: 'A summary.',
}

describe('medicarePolicyDetailTool', () => {
  beforeEach(() => {
    fetchNcd.mockReset()
    fetchLcd.mockReset()
    fetchArticle.mockReset()
  })

  it('routes ncd to fetchNcd and returns ExtractedPolicyDetails wire shape', async () => {
    fetchNcd.mockResolvedValue(sampleDetails)
    const out = await medicarePolicyDetailTool._call({
      documentType: 'ncd',
      documentId: '123',
      documentVersion: 4,
    } as any)
    const parsed = JSON.parse(out)
    expect(fetchNcd).toHaveBeenCalledWith('123', 4)
    expect(fetchLcd).not.toHaveBeenCalled()
    expect(parsed.priorAuthRequired).toBe('YES')
    expect(parsed.documentType).toBe('ncd')
    expect(parsed.icd10Codes[0].code).toBe('E11.65')
  })

  it('routes lcd to fetchLcd', async () => {
    fetchLcd.mockResolvedValue(sampleDetails)
    await medicarePolicyDetailTool._call({
      documentType: 'lcd',
      documentId: 'L99',
      documentVersion: 1,
    } as any)
    expect(fetchLcd).toHaveBeenCalledWith('L99', 1)
  })

  it('routes article to fetchArticle', async () => {
    fetchArticle.mockResolvedValue(sampleDetails)
    await medicarePolicyDetailTool._call({
      documentType: 'article',
      documentId: 'A12',
      documentVersion: 2,
    } as any)
    expect(fetchArticle).toHaveBeenCalledWith('A12', 2)
  })

  it('trims a long ICD-10 list to the codes that fit the request', async () => {
    const longList = [
      ...Array.from({ length: 50 }, (_, i) => ({
        code: `A18.${i}`,
        description: `Tuberculosis variant ${i}`,
        context: 'covered diagnosis (article code list)',
      })),
      { code: 'M25.561', description: 'Pain in right knee', context: 'covered diagnosis (article code list)' },
    ]
    fetchArticle.mockResolvedValue({ ...sampleDetails, icd10Codes: longList })
    const input = { documentType: 'article', documentId: 'A-trim', documentVersion: 1 }

    const ranked = JSON.parse(
      await medicarePolicyDetailTool._call({ ...input, diagnosis: 'knee pain' } as any),
    )
    expect(ranked.icd10Codes.map((c: any) => c.code)).toEqual(['M25.561'])
    expect(ranked.icd10CodesNote).toMatch(/Showing 1 of 51/)

    // Same document, different request: served from the untrimmed cache and
    // ranked again, not replayed with the first request's codes.
    const unranked = JSON.parse(await medicarePolicyDetailTool._call(input as any))
    expect(fetchArticle).toHaveBeenCalledTimes(1)
    expect(unranked.icd10Codes).toHaveLength(25)
    expect(unranked.icd10CodesNote).toMatch(/no diagnosis was given/)
  })

  it('returns JSON error shape on client failure', async () => {
    fetchNcd.mockRejectedValue(new Error('boom'))
    const out = await medicarePolicyDetailTool._call({
      documentType: 'ncd',
      documentId: 'x',
      documentVersion: 0,
    } as any)
    const parsed = JSON.parse(out)
    expect(parsed.error).toBe('boom')
    expect(parsed.documentType).toBe('ncd')
    expect(parsed.documentId).toBe('x')
  })
})
