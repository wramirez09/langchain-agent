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
// Undefined = "the model could not answer", so by default every test runs the
// deterministic fallback; the selector tests below set an answer.
const mockSelectArticle = jest.fn()
jest.mock('../utils/articleSelector', () => ({
  selectArticleWithLlm: (...a: unknown[]) => mockSelectArticle(...a),
}))

import {
  ARTICLE_CANDIDATES,
  articleCandidates,
  medicareMultiSearchTool,
  pickArticle,
} from '../medicareMultiSearchTool'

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
    ;[mockNcdInvoke, mockLcdInvoke, mockLcaInvoke, mockFetchArticle, mockSelectArticle].forEach((m) =>
      m.mockReset(),
    )
    mockSelectArticle.mockResolvedValue(undefined)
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

  it('uses the article the model chose, even one ranked below a word match', async () => {
    mockLcaInvoke.mockResolvedValue(
      JSON.stringify({
        topMatches: [
          lcaMatch('1', 'Billing and Coding: MRI Guided Biopsy'),
          lcaMatch('57092', 'Billing and Coding: MRI of the Lower Extremities'),
        ],
      }),
    )
    mockSelectArticle.mockResolvedValue({ documentId: '57092', reason: 'Lower extremity MRI.' })
    mockFetchArticle.mockResolvedValue(articleDetails([code('M25.561', 'Pain in right knee')]))

    const out = JSON.parse(await medicareMultiSearchTool._call(kneeInput as any))

    expect(mockSelectArticle).toHaveBeenCalledWith(
      [
        { documentId: '1', title: 'Billing and Coding: MRI Guided Biopsy' },
        { documentId: '57092', title: 'Billing and Coding: MRI of the Lower Extremities' },
      ],
      { treatment: kneeInput.treatment, diagnosis: kneeInput.diagnosis },
    )
    expect(mockFetchArticle).toHaveBeenCalledWith('57092', 1)
    expect(out.articleCodes).toMatchObject({
      documentId: '57092',
      selectedBy: 'model',
      selectionReason: 'Lower extremity MRI.',
    })
  })

  it('attaches no codes when the model finds no article about the service', async () => {
    mockLcaInvoke.mockResolvedValue(
      JSON.stringify({ topMatches: [lcaMatch('57092', 'Billing and Coding: MRI of the Lower Extremities')] }),
    )
    mockSelectArticle.mockResolvedValue({ documentId: null, reason: 'none' })
    const out = JSON.parse(await medicareMultiSearchTool._call(kneeInput as any))
    expect(mockFetchArticle).not.toHaveBeenCalled()
    expect(out.articleCodes).toBeUndefined()
    expect(log).toHaveBeenCalledWith(expect.stringContaining('none of 1 articles'))
  })

  it('marks a fallback pick as chosen by rules', async () => {
    mockLcaInvoke.mockResolvedValue(
      JSON.stringify({ topMatches: [lcaMatch('57092', 'Billing and Coding: MRI of the Lower Extremities')] }),
    )
    mockFetchArticle.mockResolvedValue(articleDetails([code('M25.561', 'Pain in right knee')]))
    const out = JSON.parse(await medicareMultiSearchTool._call(kneeInput as any))
    expect(out.articleCodes.selectedBy).toBe('rules')
    expect(out.articleCodes.selectionReason).toBeUndefined()
  })

  it('searches a wider article pool than it shows the agent', async () => {
    const many = Array.from({ length: ARTICLE_CANDIDATES }, (_, i) => lcaMatch(String(i + 1), `Article ${i + 1}`))
    mockLcaInvoke.mockResolvedValue(JSON.stringify({ topMatches: many }))
    mockSelectArticle.mockResolvedValue({ documentId: null, reason: 'none' })

    const out = JSON.parse(await medicareMultiSearchTool._call(kneeInput as any))

    expect(mockLcaInvoke.mock.calls[0][0].maxResults).toBe(ARTICLE_CANDIDATES)
    expect(mockSelectArticle.mock.calls[0][0]).toHaveLength(ARTICLE_CANDIDATES)
    expect(out.lca.topMatches).toHaveLength(kneeInput.maxResults)
  })

  it('logs and skips the model when no article is a usable candidate', async () => {
    mockLcaInvoke.mockResolvedValue(
      JSON.stringify({ topMatches: [lcaMatch('1', 'Response to Comments: MRI of the Lower Extremities')] }),
    )
    const out = JSON.parse(await medicareMultiSearchTool._call(kneeInput as any))
    expect(mockSelectArticle).not.toHaveBeenCalled()
    expect(out.articleCodes).toBeUndefined()
    expect(log).toHaveBeenCalledWith(expect.stringContaining('No candidate billing articles'))
  })

  it('fetches nothing without a state (no LCA search runs)', async () => {
    const out = JSON.parse(await medicareMultiSearchTool._call({ ...kneeInput, state: undefined } as any))
    expect(mockLcaInvoke).not.toHaveBeenCalled()
    expect(mockFetchArticle).not.toHaveBeenCalled()
    expect(out.lca).toBeNull()
    expect(out.articleCodes).toBeUndefined()
  })
})

describe('articleCandidates', () => {
  it('keeps usable, on-region, non-comment articles in rank order, up to the limit', () => {
    const lca = {
      topMatches: [
        lcaMatch('1', 'Head', ['anatomy:mismatch']),
        lcaMatch('2', 'Response to Comments: Knee'),
        null,
        { title: 'no version', documentId: '3' },
        lcaMatch('4', 'A'),
        lcaMatch('5', 'B'),
        lcaMatch('6', 'C'),
      ],
    }
    expect(articleCandidates(lca).map((m) => m.documentId)).toEqual(['4', '5', '6'])
    expect(articleCandidates(lca, 2).map((m) => m.documentId)).toEqual(['4', '5'])
    expect(articleCandidates({})).toEqual([])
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

  // Real Illinois LCA titles that share a word or a modality with a knee MRI
  // and are not about it.
  it.each([
    'Billing and Coding: Transcranial Magnetic Stimulation',
    'Billing and Coding: Magnetic Resonance Angiography (MRA)',
    'Magnetic Resonance Image Guided High Intensity Focused Ultrasound (MRgFUS) for Tremor',
    'Response to Comments: MRI of the Lower Extremities',
  ])('refuses "%s" for a knee MRI', (title) => {
    expect(pickArticle({ topMatches: [lcaMatch('1', title)] }, kneeInput.treatment)).toBeNull()
  })

  it('keeps MRA for an MRA request', () => {
    const lca = { topMatches: [lcaMatch('1', 'Billing and Coding: Magnetic Resonance Angiography (MRA)')] }
    expect(pickArticle(lca, 'MRA of the neck')?.documentId).toBe('1')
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
