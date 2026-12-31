import { render } from '@testing-library/react'
import { makeArtifact } from '@/lib/priorAuth/__fixtures__/artifact'

// The PDF library cannot run in jsdom. Plain elements are enough to read what
// the document would print.
jest.mock('@react-pdf/renderer', () => {
  const plain = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
  return {
    Document: plain,
    Page: plain,
    View: plain,
    Text: plain,
    Link: plain,
    Image: () => null,
    Svg: () => null,
    Path: () => null,
    Circle: () => null,
    StyleSheet: { create: (s: unknown) => s },
  }
})

import ArtifactPdfDocument from '../ArtifactPdfDoc'

const print = (artifact: unknown): string =>
  render(<ArtifactPdfDocument artifact={artifact as any} generatedAt="Dec 31, 2026" />)
    .container.textContent ?? ''

const times = (text: string, part: string) => text.split(part).length - 1

describe('ArtifactPdfDocument', () => {
  it('prints every criterion and code, each one once', () => {
    const a = makeArtifact() as any
    const shared = a.medicarePolicies[0].criteria[0]
    a.medicalNecessityCriteria.push({ ...shared, title: 'Necessity' })
    const text = print(a)

    expect(times(text, shared.detail)).toBe(1)
    expect(text).toContain('NCD 220.2')
    // Said only by the local policy, so it stays under it.
    expect(times(text, a.medicarePolicies[1].criteria[0].detail)).toBe(1)
    for (const c of a.medicalNecessityCriteria) expect(times(text, c.detail)).toBe(1)
    for (const c of [...a.relevantCodes.cpt, ...a.relevantCodes.icd10]) {
      expect(text).toContain(c.code)
      expect(text).toContain(c.label)
    }
    expect(text).toContain('Likely CPT / HCPCS options')
  })
})
