import fs from 'fs'
import path from 'path'

import { CommercialGuidelineSearchTool } from '../CommercialGuidelineSearchTool'
import { cache } from '@/lib/cache'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

// Embedding is irrelevant to assertions — return a fixed zero vector so the
// tool's embed step is deterministic and offline.
jest.mock('@/lib/embeddings', () => ({
  EMBEDDING_DIMS: 1536,
  EMBEDDING_MODEL: 'text-embedding-3-small',
  embedQuery: jest.fn(async () => new Float32Array(1536)),
}))

// Stub the Supabase client so the only thing under test is how the tool maps
// RPC rows → tool output.
jest.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: { rpc: jest.fn() },
}))

// labelCode normally scans the local corpus (fs). Mock it to a visible
// transform so we can assert the enrichment is actually wired in.
jest.mock('../utils/codeLabels', () => ({
  labelCode: (code: string) => `${code} — LABEL`,
}))

const mockedRpc = supabaseAdmin.rpc as jest.MockedFunction<
  typeof supabaseAdmin.rpc
>

const baseRow = (overrides: Record<string, any> = {}) => ({
  id: 'doc-1',
  title: 'MRI Lumbar Spine',
  domain: 'spine',
  treatment: 'MRI Lumbar',
  cpt_codes: ['72148'],
  icd10_codes: ['M54.5'],
  excerpt: 'Lumbar MRI overview.',
  body: 'Lumbar MRI overview.\n\nConservative therapy for at least 6 weeks is required.',
  score: 0.9,
  signals: { lex: 0.4, sem: 0.5, cpt: 0 },
  ...overrides,
})

describe('CommercialGuidelineSearchTool', () => {
  let tool: CommercialGuidelineSearchTool

  beforeEach(() => {
    cache.clear()
    mockedRpc.mockReset()
    tool = new CommercialGuidelineSearchTool()
  })

  it('maps RPC rows into structured matches with labeled codes', async () => {
    mockedRpc.mockResolvedValue({ data: [baseRow()], error: null } as any)

    const out = JSON.parse(
      await tool.invoke({ query: 'lumbar mri' } as any),
    )

    expect(out.query).toBe('lumbar mri')
    expect(out.topMatches).toHaveLength(1)
    const m = out.topMatches[0]
    expect(m.id).toBe('doc-1')
    expect(m.title).toBe('MRI Lumbar Spine')
    // Codes are enriched via labelCode.
    expect(m.cptCodes).toEqual(['72148 — LABEL'])
    expect(m.icd10Codes).toEqual(['M54.5 — LABEL'])
    // Signals with value > 0 become matchedOn entries.
    expect(m.matchedOn).toEqual(expect.arrayContaining(['lex:0.40', 'sem:0.50']))
    expect(m.matchedOn).not.toContain('cpt:0.00')
  })

  it('never emits the internal path or a raw body field', async () => {
    mockedRpc.mockResolvedValue({
      data: [baseRow({ body: 'Body text.' })],
      error: null,
    } as any)

    const match = JSON.parse(await tool.invoke({ query: 'lumbar mri' } as any))
      .topMatches[0]

    // Guideline text reaches the agent only through `excerpt`; `body` and the
    // filesystem `path` are stripped at the serialization boundary.
    expect(match).not.toHaveProperty('path')
    expect(match).not.toHaveProperty('body')
  })

  // The excerpt is cut from the full body around the query's terms. Sending
  // only the document's opening (the RPC's own `excerpt` column) was how
  // criteria buried mid-document — the thresholds — stopped reaching the model.
  it('excerpts the body around the query rather than its opening', async () => {
    const filler = 'unrelated coding and billing narrative. '.repeat(400)
    mockedRpc.mockResolvedValue({
      data: [
        baseRow({
          excerpt: 'Lumbar MRI overview.',
          body: [
            'Lumbar MRI overview.',
            filler,
            'CRITERIA. Conservative therapy for at least 6 weeks within the last 6 months.',
          ].join('\n\n'),
        }),
      ],
      error: null,
    } as any)

    const match = JSON.parse(
      await tool.invoke({
        query: 'lumbar mri conservative therapy',
        treatment: 'MRI lumbar spine',
      } as any),
    ).topMatches[0]

    expect(match.excerpt).toContain('at least 6 weeks within the last 6 months')
    expect(match.excerpt).toContain('Lumbar MRI overview.')
  })

  // The real corpus document, and the request that exposed the problem. At 17k
  // characters it was over the excerpt cap, and this request lost the whole
  // conservative-care section: the 6 weeks, the pain score and the ADL limits.
  describe('wholeTopMatch', () => {
    const laminectomy = fs
      .readFileSync(
        path.join(process.cwd(), 'app/api/data/muscle/cervical-laminectomy.md'),
        'utf8',
      )
      .replace(/\r\n/g, '\n')
      .replace(/^---\n[\s\S]*?\n---\n/, '')
      .trim()
    const request = {
      query: 'cervical laminectomy',
      treatment: 'cervical laminectomy',
      diagnosis: 'cervical spinal stenosis with myelopathy',
    }
    const CRITERIA = [
      "structured course of conservative management of at least 6 weeks' duration",
      'Pain and functional thresholds: significant pain generally means at least 3/10, with associated functional impairment affecting at least 2 ADLs/IADLs',
    ]
    const rows = () => [
      baseRow({ id: 'muscle-cervical-laminectomy', body: laminectomy }),
      ...Array.from({ length: 7 }, (_, i) =>
        baseRow({ id: `other-${i}`, score: 0.5, body: laminectomy }),
      ),
    ]
    const search = async (t: CommercialGuidelineSearchTool) => {
      mockedRpc.mockResolvedValue({ data: rows(), error: null } as any)
      const raw = await t.invoke(request as any)
      return { raw, top: JSON.parse(raw).topMatches as any[] }
    }

    it('delivers every criterion of the top-ranked policy', async () => {
      const { raw, top } = await search(
        new CommercialGuidelineSearchTool({ wholeTopMatch: true }),
      )

      expect(top[0].excerpt).toBe(laminectomy)
      for (const c of CRITERIA) expect(top[0].excerpt).toContain(c)
      // Only the top match is whole, and the total stays bounded.
      expect(top[1].excerpt.length).toBeLessThanOrEqual(12_001)
      // The small allowance is the `truncated` note added after fitting.
      expect(raw.length).toBeLessThanOrEqual(60_500)
    })

    it('stays off by default, so MCP clients still get excerpts', async () => {
      const { top } = await search(new CommercialGuidelineSearchTool())

      expect(top[0].excerpt.length).toBeLessThanOrEqual(12_001)
      for (const c of CRITERIA) expect(top[0].excerpt).not.toContain(c)
    })

    it('does not serve one mode from the cache of the other', async () => {
      const excerpted = await search(new CommercialGuidelineSearchTool())
      const whole = await search(
        new CommercialGuidelineSearchTool({ wholeTopMatch: true }),
      )

      expect(mockedRpc).toHaveBeenCalledTimes(2)
      expect(whole.top[0].excerpt.length).toBeGreaterThan(
        excerpted.top[0].excerpt.length,
      )
    })

    it('still excerpts a top match too long to pass whole', async () => {
      mockedRpc.mockResolvedValue({
        data: [baseRow({ body: `${laminectomy}\n\n`.repeat(3) })],
        error: null,
      } as any)
      const raw = await new CommercialGuidelineSearchTool({
        wholeTopMatch: true,
      }).invoke(request as any)

      expect(JSON.parse(raw).topMatches[0].excerpt.length).toBeLessThanOrEqual(12_001)
    })
  })

  it('splits results into top and related matches by maxResults', async () => {
    const rows = Array.from({ length: 5 }, (_, i) =>
      baseRow({ id: `doc-${i}`, score: 1 - i * 0.1 }),
    )
    mockedRpc.mockResolvedValue({ data: rows, error: null } as any)

    const out = JSON.parse(
      await tool.invoke({ query: 'lumbar mri', maxResults: 2 } as any),
    )

    expect(out.topMatches).toHaveLength(2)
    expect(out.relatedMatches).toHaveLength(3)
  })

  it('ranks by section only when switched on, without sharing a cache entry', async () => {
    mockedRpc.mockResolvedValue({ data: [baseRow()], error: null } as any)
    const before = process.env.GUIDELINE_SECTION_SEARCH
    try {
      delete process.env.GUIDELINE_SECTION_SEARCH
      await tool.invoke({ query: 'lumbar mri' } as any)
      process.env.GUIDELINE_SECTION_SEARCH = 'true'
      await tool.invoke({ query: 'lumbar mri' } as any)
    } finally {
      if (before === undefined) delete process.env.GUIDELINE_SECTION_SEARCH
      else process.env.GUIDELINE_SECTION_SEARCH = before
    }

    expect(mockedRpc.mock.calls.map(([fn]) => fn)).toEqual([
      'search_commercial_guidelines',
      'search_commercial_guidelines_by_section',
    ])
    expect(mockedRpc.mock.calls[1][1]).toEqual(mockedRpc.mock.calls[0][1])
  })

  it('returns an error payload (not a throw) when the RPC errors', async () => {
    mockedRpc.mockResolvedValue({
      data: null,
      error: { message: 'rpc exploded' },
    } as any)

    const out = JSON.parse(await tool.invoke({ query: 'x' } as any))

    expect(out.topMatches).toEqual([])
    expect(out.relatedMatches).toEqual([])
    expect(out.error).toBe('rpc exploded')
  })

  it('serves identical queries from cache without a second RPC call', async () => {
    mockedRpc.mockResolvedValue({ data: [baseRow()], error: null } as any)

    const first = await tool.invoke({ query: 'lumbar mri' } as any)
    const second = await tool.invoke({ query: 'lumbar mri' } as any)

    expect(second).toBe(first)
    expect(mockedRpc).toHaveBeenCalledTimes(1)
  })
})
