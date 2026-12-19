const renderArtifactPdf = jest.fn()
const saveBlob = jest.fn()
jest.mock('@/components/pdf/downloadPdf', () => ({
  renderArtifactPdf: (...a: unknown[]) => renderArtifactPdf(...a),
  saveBlob: (...a: unknown[]) => saveBlob(...a),
  artifactFileName: (title?: string) => `${title ?? 'report'}.pdf`,
}))

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ExportPreview } from '../artifact/ExportPreview'
import { makeArtifact } from '@/lib/priorAuth/__fixtures__/artifact'

const artifact = makeArtifact()
const file = new Blob(['%PDF'], { type: 'application/pdf' })

describe('ExportPreview', () => {
  let pdfViewer: PropertyDescriptor | undefined

  beforeEach(() => {
    jest.clearAllMocks()
    renderArtifactPdf.mockResolvedValue(file)
    URL.createObjectURL = jest.fn(() => 'blob:report')
    URL.revokeObjectURL = jest.fn()
    pdfViewer = Object.getOwnPropertyDescriptor(navigator, 'pdfViewerEnabled')
  })

  afterEach(() => {
    if (pdfViewer) Object.defineProperty(navigator, 'pdfViewerEnabled', pdfViewer)
    else delete (navigator as { pdfViewerEnabled?: boolean }).pdfViewerEnabled
  })

  const frame = () =>
    screen.findByTitle('PDF preview') as Promise<HTMLIFrameElement>

  const stubView = (iframe: HTMLIFrameElement, print: () => void) => {
    const focus = jest.fn()
    Object.defineProperty(iframe, 'contentWindow', {
      value: { focus, print },
      configurable: true,
    })
    fireEvent.load(iframe)
    return focus
  }

  it('renders nothing while closed', () => {
    render(<ExportPreview artifact={null} onClose={jest.fn()} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(renderArtifactPdf).not.toHaveBeenCalled()
  })

  it('shows the file it will save, without the viewer toolbar', async () => {
    let finish!: (b: Blob) => void
    renderArtifactPdf.mockReturnValueOnce(
      new Promise<Blob>((resolve) => {
        finish = resolve
      })
    )
    render(<ExportPreview artifact={artifact} onClose={jest.fn()} />)
    const dialog = screen.getByRole('dialog', { name: 'Export PDF' })
    expect(dialog).toHaveAccessibleDescription(
      'Preview of the report as it will be saved'
    )
    expect(screen.getByRole('status')).toHaveTextContent('Preparing the PDF')
    expect(screen.getByRole('button', { name: /Download PDF/ })).toBeDisabled()
    expect(renderArtifactPdf).toHaveBeenCalledWith(artifact)

    finish(file)
    expect(await frame()).toHaveAttribute(
      'src',
      'blob:report#toolbar=0&navpanes=0'
    )
    expect(URL.createObjectURL).toHaveBeenCalledWith(file)
  })

  it('Download PDF saves that same file, named after the report', async () => {
    const user = userEvent.setup()
    render(<ExportPreview artifact={artifact} onClose={jest.fn()} />)
    await frame()
    await user.click(screen.getByRole('button', { name: /Download PDF/ }))
    expect(saveBlob).toHaveBeenCalledWith(file, `${artifact.title}.pdf`)
  })

  it('Print waits for the preview to load, then prints it', async () => {
    const user = userEvent.setup()
    render(<ExportPreview artifact={artifact} onClose={jest.fn()} />)
    const iframe = await frame()
    const printBtn = screen.getByRole('button', { name: /Print/ })
    expect(printBtn).toBeDisabled()

    const print = jest.fn()
    const focus = stubView(iframe, print)
    await user.click(printBtn)
    expect(focus).toHaveBeenCalled()
    expect(print).toHaveBeenCalledTimes(1)
  })

  it('opens the file in a tab of its own when the view refuses to print', async () => {
    const user = userEvent.setup()
    const open = jest.spyOn(window, 'open').mockImplementation(() => null)
    render(<ExportPreview artifact={artifact} onClose={jest.fn()} />)
    stubView(await frame(), () => {
      throw new DOMException('Blocked', 'SecurityError')
    })
    await user.click(screen.getByRole('button', { name: /Print/ }))
    expect(open).toHaveBeenCalledWith('blob:report', '_blank', 'noopener')
    open.mockRestore()
  })

  it('says so where the browser cannot show a PDF, and still saves it', async () => {
    const user = userEvent.setup()
    Object.defineProperty(navigator, 'pdfViewerEnabled', {
      value: false,
      configurable: true,
    })
    render(<ExportPreview artifact={artifact} onClose={jest.fn()} />)
    expect(
      await screen.findByText(/This browser can.t show the PDF here/)
    ).toBeInTheDocument()
    expect(screen.queryByTitle('PDF preview')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Download PDF/ }))
    expect(saveBlob).toHaveBeenCalledWith(file, `${artifact.title}.pdf`)
  })

  it('says when the file could not be made, and tries again', async () => {
    const user = userEvent.setup()
    const error = jest.spyOn(console, 'error').mockImplementation(() => {})
    renderArtifactPdf.mockRejectedValueOnce(new Error('layout failed'))
    render(<ExportPreview artifact={artifact} onClose={jest.fn()} />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'prepare the PDF'
    )
    expect(screen.getByRole('button', { name: /Download PDF/ })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await frame()).toBeInTheDocument()
    expect(renderArtifactPdf).toHaveBeenCalledTimes(2)
    error.mockRestore()
  })

  it('Back to report and Escape close it, and the file is let go', async () => {
    const user = userEvent.setup()
    const onClose = jest.fn()
    const { rerender } = render(
      <ExportPreview artifact={artifact} onClose={onClose} />
    )
    await frame()
    await user.click(screen.getByRole('button', { name: /Back to report/ }))
    expect(onClose).toHaveBeenCalledTimes(1)
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(2)

    rerender(<ExportPreview artifact={null} onClose={onClose} />)
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    )
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:report')
  })

  it('drops a file that arrives after it closed', async () => {
    let finish!: (b: Blob) => void
    renderArtifactPdf.mockReturnValueOnce(
      new Promise<Blob>((resolve) => {
        finish = resolve
      })
    )
    const { rerender } = render(
      <ExportPreview artifact={artifact} onClose={jest.fn()} />
    )
    rerender(<ExportPreview artifact={null} onClose={jest.fn()} />)
    finish(file)
    await Promise.resolve()
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })
})
