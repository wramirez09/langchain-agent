const mockNcdInvoke = jest.fn()
const mockLcdInvoke = jest.fn()
const mockLcaInvoke = jest.fn()
const mockFetchArticle = jest.fn()

jest.mock('../NCDCoverageSearchTool', () => ({
  NCDCoverageSearchTool: jest.fn().mockImplementation(() => ({ invoke: (...a: unknown[]) => mockNcdInvoke(...a) })),
}))
jest.mock('../localLcdSearchTool', () => ({ localLcdSearchTool: { invoke: (...a: unknown[]) => mockLcdInvoke(...a) } }))
jest.mock('../localArticleSearchTool', () => ({
  localCoverageArticleSearchTool: { invoke: (...a: unknown[]) => mockLcaInvoke(...a) },
}))
jest.mock('../utils/cmsCoverageApiClient', () => ({
  cmsCoverageApiClient: { fetchArticle: (...a: unknown[]) => mockFetchArticle(...a) },
}))

import { medicareMultiSearchTool, pickArticle } from '../medicareMultiSearchTool'

const code = (c: string, description: string, context = 'covered diagnosis (article code list)') => ({
  code: c,
  description,
  context,
})

const lcaMatch = (documentId: string, title: string, matchedOn: string[] = []) => ({
  id: `${documentId}-1`,
  title,
  documentId,
  documentVersion: 1,
  score: 8,
  url: `https://www.cms.gov/a/${documentId}`,
  matchedOn,
})

const kneeInput = {
  query: 'MRI of the knee',
  treatment: 'Magnetic Resonance Imaging (MRI) of the knee',
  diagnosis: 'Knee pain for over 4 weeks with knee locking',
  state: 'Illinois',
  maxResults: 5,
}

function articleDetails(icd10Codes: ReturnType<typeof code>[]) {
  return {
    priorAuthRequired: 'UNKNOWN',
    medicalNecessityCriteria: [],
    icd10Codes,
    cptCodes: [code('73721', 'MRI any joint of lower extremity', 'covered procedure code (article code list)')],
    requiredDocumentation: [],
    limitationsExclusions: [],
    summary: 'Billing and Coding: MRI of the Lower Extremities',
  }
}

describe('medicareMultiSearchTool articleCodes', () => {
  let log: jest.SpyInstance
  let warn: jest.SpyInstance

  beforeEach(() => {
    ;[mockNcdInvoke, mockLcdInvoke, mockLcaInvoke, mockFetchArticle].forEach((m) => m.mockReset())
    mockNcdInvoke.mockResolvedValue(JSON.stringify({ topMatches: [{ id: '177-6', title: 'MRI' }] }))
    mockLcdInvoke.mockResolvedValue(JSON.stringify({ topMatches: [] }))
    log = jest.spyOn(console, 'log').mockImplementation(() => {})
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    log.mockRestore()
    warn.mockRestore()
  })

  it('attaches the ranked codes of the first article that is not a body-region mismatch', async () => {
    mockLcaInvoke.mockResolvedValue(
      JSON.stringify({
        topMatches: [
          lcaMatch('56729', 'Billing and Coding: MRI of the Head and Neck', ['lex:1.00', 'anatomy:mismatch']),
          lcaMatch('57092', 'Billing and Coding: MRI of the Lower Extremities', ['lex:0.80', 'anatomy:match']),
        ],
      }),
    )
    const filler = Array.from({ length: 30 }, (_, i) => code(`A18.${i}`, `Tuberculosis variant ${i}`))
    mockFetchArticle.mockResolvedValue(articleDetails([...filler, code('M25.561', 'Pain in right knee')]))

    const out = JSON.parse(await medicareMultiSearchTool._call(kneeInput as any))

    expect(mockFetchArticle).toHaveBeenCalledTimes(1)
    expect(mockFetchArticle).toHaveBeenCalledWith('57092', 1)
    expect(out.articleCodes).toMatchObject({
      documentType: 'article',
      documentId: '57092',
      documentVersion: 1,
      title: 'Billing and Coding: MRI of the Lower Extremities',
      url: 'https://www.cms.gov/a/57092',
    })
    expect(out.articleCodes.icd10Codes.map((c: any) => c.code)).toEqual(['M25.561'])
    expect(out.articleCodes.icd10CodesNote).toMatch(/Showing 1 of 31/)
    expect(out.articleCodes.cptCodes[0].code).toBe('73721')
    // the search sections are still there
    expect(out.ncd.topMatches).toHaveLength(1)
    expect(out.lca.topMatches).toHaveLength(2)
  })

  it('omits articleCodes when the article has nothing for this request', async () => {
    mockLcaInvoke.mockResolvedValue(JSON.stringify({ topMatches: [lcaMatch('57092', 'MRI of the Lower Extremities')] }))
    mockFetchArticle.mockResolvedValue({ ...articleDetails([]), cptCodes: [] })
    const out = JSON.parse(await medicareMultiSearchTool._call(kneeInput as any))
    expect(out.articleCodes).toBeUndefined()
  })

  it('still returns the search results when the article fetch fails', async () => {
    mockLcaInvoke.mockResolvedValue(JSON.stringify({ topMatches: [lcaMatch('57092', 'MRI of the Lower Extremities')] }))
    mockFetchArticle.mockRejectedValue(new Error('CMS down'))
    const out = JSON.parse(await medicareMultiSearchTool._call(kneeInput as any))
    expect(out.articleCodes).toBeUndefined()
    expect(out.lca.topMatches).toHaveLength(1)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('CMS down'))
  })

  it('fetches no article when none is about the requested procedure', async () => {
    mockLcaInvoke.mockResolvedValue(
      JSON.stringify({ topMatches: [lcaMatch('52465', 'Knee Orthoses - Policy Article', ['anatomy:match'])] }),
    )
    const out = JSON.parse(await medicareMultiSearchTool._call(kneeInput as any))
    expect(mockFetchArticle).not.toHaveBeenCalled()
    expect(out.articleCodes).toBeUndefined()
    expect(log).toHaveBeenCalledWith(expect.stringContaining('No billing article matches'))
  })

  it('fetches nothing without a state (no LCA search runs)', async () => {
    const out = JSON.parse(await medicareMultiSearchTool._call({ ...kneeInput, state: undefined } as any))
    expect(mockLcaInvoke).not.toHaveBeenCalled()
    expect(mockFetchArticle).not.toHaveBeenCalled()
    expect(out.lca).toBeNull()
    expect(out.articleCodes).toBeUndefined()
  })
})

describe('pickArticle', () => {
  it('skips mismatches and matches without a usable id or version', () => {
    expect(
      pickArticle({
        topMatches: [
          lcaMatch('1', 'Head', ['anatomy:mismatch']),
          { title: 'no id', documentVersion: 1 },
          { title: 'no version', documentId: '2' },
          lcaMatch('3', 'Knee'),
        ],
      })?.documentId,
    ).toBe('3')
  })

  it('refuses an article that shares only the body part with the treatment', () => {
    // Production: Illinois knee MRI picked "Knee Orthoses" and its brace L-codes.
    const lca = {
      topMatches: [
        lcaMatch('52465', 'Knee Orthoses - Policy Article', ['anatomy:match']),
        lcaMatch('57092', 'Billing and Coding: MRI of the Lower Extremities', ['anatomy:match']),
      ],
    }
    expect(pickArticle(lca, kneeInput.treatment)?.documentId).toBe('57092')
    expect(pickArticle({ topMatches: [lca.topMatches[0]] }, kneeInput.treatment)).toBeNull()
  })

  it('matches an imaging modality however it is spelled', () => {
    const lca = { topMatches: [lcaMatch('1', 'Magnetic Resonance Imaging of the Lower Extremity')] }
    expect(pickArticle(lca, 'MRI knee')?.documentId).toBe('1')
    const ct = { topMatches: [lcaMatch('2', 'Computed Tomography of the Chest')] }
    expect(pickArticle(ct, 'CT chest')?.documentId).toBe('2')
    expect(pickArticle(ct, 'MRI chest')).toBeNull()
  })

  it('does not refuse when the treatment names no procedure', () => {
    const lca = { topMatches: [lcaMatch('52465', 'Knee Orthoses - Policy Article')] }
    expect(pickArticle(lca, 'knee')?.documentId).toBe('52465')
    expect(pickArticle(lca, undefined)?.documentId).toBe('52465')
  })

  it('returns null when nothing qualifies', () => {
    expect(pickArticle({ topMatches: [lcaMatch('1', 'Head', ['anatomy:mismatch'])] })).toBeNull()
    expect(pickArticle(null)).toBeNull()
    expect(pickArticle({ error: 'x' })).toBeNull()
  })
})
