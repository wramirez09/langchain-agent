const toBlob = jest.fn()
const pdf = jest.fn(() => ({ toBlob }))
jest.mock('@react-pdf/renderer', () => ({
  pdf: (...a: any[]) => (pdf as any)(...a),
}))
const ArtifactPdfDocument = () => null
jest.mock('@/components/pdf/ArtifactPdfDoc', () => ({
  __esModule: true,
  default: ArtifactPdfDocument,
}))

import { createElement } from 'react'
import {
  artifactFileName,
  downloadArtifactPdf,
  downloadPdf,
  exportDate,
} from '../downloadPdf'

describe('downloadPdf', () => {
  let click: jest.SpyInstance
  let downloads: string[]

  beforeEach(() => {
    jest.useFakeTimers()
    pdf.mockClear()
    toBlob.mockReset().mockResolvedValue(new Blob(['%PDF']))
    URL.createObjectURL = jest.fn(() => 'blob:report')
    URL.revokeObjectURL = jest.fn()
    downloads = []
    // jsdom does not navigate; record what would have been saved.
    click = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        downloads.push(`${this.download} ${this.href}`)
      })
  })

  afterEach(() => {
    click.mockRestore()
    jest.useRealTimers()
  })

  it('renders with the browser API and saves the blob under the given name', async () => {
    const doc = createElement('div')
    await downloadPdf(doc, 'report.pdf')
    expect(pdf).toHaveBeenCalledWith(doc)
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob))
    expect(downloads).toEqual(['report.pdf blob:report'])
    // The temporary link is not left in the page.
    expect(document.querySelector('a[download]')).toBeNull()
    // Revoked after the click, not during it.
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    jest.runAllTimers()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:report')
  })

  it('passes a render failure to the caller and saves nothing', async () => {
    toBlob.mockRejectedValueOnce(new Error('layout failed'))
    await expect(downloadPdf(createElement('div'), 'x.pdf')).rejects.toThrow(
      'layout failed'
    )
    expect(downloads).toEqual([])
  })

  it('downloads the artifact document, named after the report', async () => {
    jest.setSystemTime(new Date('2026-12-19T15:00:00Z'))
    const artifact = { title: 'Prior Authorization Summary for MRI of the Knee' }
    await downloadArtifactPdf(artifact, 'December 19, 2026')
    const element = (pdf.mock.calls[0] as any[])[0]
    expect(element.type).toBe(ArtifactPdfDocument)
    expect(element.props).toEqual({ artifact, generatedAt: 'December 19, 2026' })
    expect(downloads).toEqual([
      'prior-authorization-summary-for-mri-of-the-knee-2026-12-19.pdf blob:report',
    ])
  })

  it('stamps today when no date is given', async () => {
    jest.setSystemTime(new Date('2026-12-19T15:00:00Z'))
    await downloadArtifactPdf({})
    const element = (pdf.mock.calls[0] as any[])[0]
    expect(element.props.generatedAt).toBe('December 19, 2026')
    expect(downloads).toEqual(['prior-auth-report-2026-12-19.pdf blob:report'])
  })
})

describe('artifactFileName / exportDate', () => {
  const day = new Date('2026-12-19T15:00:00Z')

  it('kebab-cases and caps the title', () => {
    expect(artifactFileName('  MRI (Knee) — Left!  ', day)).toBe(
      'mri-knee-left-2026-12-19.pdf'
    )
    expect(artifactFileName('x'.repeat(80), day)).toBe(
      `${'x'.repeat(60)}-2026-12-19.pdf`
    )
  })

  it('falls back when the title has nothing usable', () => {
    expect(artifactFileName(undefined, day)).toBe('prior-auth-report-2026-12-19.pdf')
    expect(artifactFileName('—', day)).toBe('prior-auth-report-2026-12-19.pdf')
  })

  it('formats the header date', () => {
    expect(exportDate(day)).toBe('December 19, 2026')
  })
})
