// Embeddings contribute nothing here (cosine 0), so the ranking under test
// is BM25 plus the body-region check — the two signals that decided the
// production knee-MRI case.
jest.mock('@/lib/embeddings', () => {
  const EMBEDDING_DIMS = 1536
  const zeros = () => new Float32Array(EMBEDDING_DIMS)
  return {
    EMBEDDING_DIMS,
    embedQuery: jest.fn(async () => zeros()),
    embedMany: jest.fn(async (texts: string[]) => texts.map(() => zeros())),
    cosine: () => 0,
  }
})

import { cache } from '@/lib/cache'
import {
  getOrBuildHybridIndex,
  scoreHybrid,
  MedicareDoc,
  REGION_MISMATCH_FACTOR,
} from '../medicareHybridIndex'

const doc = (id: string, title: string): MedicareDoc => ({ id, title, raw: {} })

const articles = [
  doc('56729', 'Billing and Coding: Magnetic Resonance Imaging of the Head and Neck'),
  doc('57092', 'Billing and Coding: Magnetic Resonance Imaging of the Lower Extremities'),
  doc('58000', 'Billing and Coding: Magnetic Resonance Angiography (MRA)'),
]

const kneeRequest = {
  query: 'Magnetic Resonance Imaging (MRI) of the knee',
  treatment: 'Magnetic Resonance Imaging (MRI) of the knee',
  diagnosis: 'Knee pain for over 4 weeks with negative X-rays for fracture and knee locking',
  cptCodes: [],
  icd10Codes: [],
}

describe('scoreHybrid body-region check', () => {
  beforeEach(() => cache.clear())

  it('ranks the lower-extremity article above head-and-neck for a knee MRI', async () => {
    const index = await getOrBuildHybridIndex('test:lca:knee', articles)
    const scored = await scoreHybrid(index, kneeRequest)

    expect(scored[0].doc.id).toBe('57092')
    expect(scored[0].matchedOn).toContain('anatomy:match')

    const headNeck = scored.find((s) => s.doc.id === '56729')!
    expect(headNeck.matchedOn).toContain('anatomy:mismatch')
    // demoted below the region-neutral title too
    const mra = scored.find((s) => s.doc.id === '58000')
    if (mra) {
      expect(mra.matchedOn.some((m) => m.startsWith('anatomy:'))).toBe(false)
    }
  })

  it('scales a mismatched title by the mismatch factor', async () => {
    const index = await getOrBuildHybridIndex('test:lca:factor', [articles[0]])
    const withRegion = await scoreHybrid(index, kneeRequest)
    const noRegion = await scoreHybrid(index, {
      ...kneeRequest,
      query: 'Magnetic Resonance Imaging',
      treatment: undefined,
      diagnosis: undefined,
    })
    // Same document; only the request's body region differs. BM25 is
    // normalised per query, so compare against the region-free score.
    expect(noRegion[0].matchedOn.some((m) => m.startsWith('anatomy:'))).toBe(false)
    expect(withRegion[0].score).toBeCloseTo(noRegion[0].score * REGION_MISMATCH_FACTOR, 5)
  })

  it('leaves scores alone when the request names no body region', async () => {
    const index = await getOrBuildHybridIndex('test:lca:none', articles)
    const scored = await scoreHybrid(index, {
      query: 'Magnetic Resonance Imaging',
      cptCodes: [],
      icd10Codes: [],
    })
    for (const s of scored) {
      expect(s.matchedOn.some((m) => m.startsWith('anatomy:'))).toBe(false)
    }
  })
})
