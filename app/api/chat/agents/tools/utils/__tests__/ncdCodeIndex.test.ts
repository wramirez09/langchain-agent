jest.mock('@/data/ncdCodes.json', () => ({
  generatedAt: '2026-12-08',
  entries: [
    { ncd: '30.3.3', title: 'Acupuncture', ncdId: 373, sourceCr: 'CR13818', cpt: [], icd10: [] },
    { ncd: '80.2', title: 'Photodynamic Therapy', sourceCr: 'CR13939', cpt: [], icd10: [] },
  ],
}))

import {
  buildIndex,
  findNcdCodes,
  isNonCoveredGroup,
  resetNcdCodeIndex,
} from '../ncdCodeIndex'

describe('ncdCodeIndex', () => {
  beforeEach(() => resetNcdCodeIndex())

  it('finds an entry by display id first', async () => {
    expect((await findNcdCodes({ displayId: ' 30.3.3 ', documentId: '999' }))?.ncd).toBe('30.3.3')
  })

  it('falls back to the internal id', async () => {
    expect((await findNcdCodes({ displayId: '1.1', documentId: '373' }))?.ncd).toBe('30.3.3')
    expect((await findNcdCodes({ documentId: 373 }))?.ncd).toBe('30.3.3')
  })

  it('returns undefined when nothing matches', async () => {
    expect(await findNcdCodes({ displayId: '220.2', documentId: '177' })).toBeUndefined()
    expect(await findNcdCodes({})).toBeUndefined()
    expect(await findNcdCodes({ documentId: 'abc' })).toBeUndefined()
  })

  it('indexes entries without an internal id by display id only', () => {
    const idx = buildIndex({ entries: [{ ncd: '80.2', title: '', sourceCr: 'CR1', cpt: [], icd10: [] }] })
    expect(idx.byDisplayId.has('80.2')).toBe(true)
    expect(idx.byNcdId.size).toBe(0)
    expect(buildIndex({} as any).byDisplayId.size).toBe(0)
  })

  it.each([
    ['Nationally Non-Covered', true],
    ['Non Covered', true],
    ['Codes not covered', true],
    ['For Denials', true],
    ['Nationally Covered', false],
    ['Group 1 Diagnosis Codes', false],
    [undefined, false],
  ])('isNonCoveredGroup(%p) = %p', (group, expected) => {
    expect(isNonCoveredGroup(group)).toBe(expected)
  })
})
