const downloadArtifactPdf = jest.fn()
jest.mock('@/components/pdf/downloadPdf', () => ({
  downloadArtifactPdf: (...a: any[]) => downloadArtifactPdf(...a),
}))
const toastSuccess = jest.fn()
const toastError = jest.fn()
jest.mock('sonner', () => ({
  toast: {
    success: (...a: any[]) => toastSuccess(...a),
    error: (...a: any[]) => toastError(...a),
  },
}))

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReportActions } from '../artifact/ReportActions'
import {
  PriorAuthProvider,
  usePriorAuthDocChecks,
} from '../../providers/PriorAuthProvider'
import { makeArtifact } from '@/lib/priorAuth/__fixtures__/artifact'
import { renderSummaryText } from '@/lib/priorAuth/summaryText'

const artifact = makeArtifact()

describe('ReportActions', () => {
  let writeText: jest.Mock

  // userEvent.setup() installs its own clipboard stub, so this runs after it.
  const mockClipboard = () => {
    writeText = jest.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })
  }

  beforeEach(() => {
    jest.clearAllMocks()
    downloadArtifactPdf.mockResolvedValue(undefined)
  })

  it('exports the report with the reviewer\u2019s checkbox ticks applied', async () => {
    const user = userEvent.setup()
    function TickXray() {
      const { setDocCheck } = usePriorAuthDocChecks()
      return (
        <button
          type="button"
          onClick={() =>
            setDocCheck('msg-1', 'Prior Imaging::Knee X-ray report, if performed', true)
          }
        >
          tick
        </button>
      )
    }
    render(
      <PriorAuthProvider>
        <TickXray />
        <ReportActions artifact={artifact} messageId="msg-1" />
      </PriorAuthProvider>
    )
    await user.click(screen.getByRole('button', { name: 'tick' }))
    await user.click(screen.getByRole('button', { name: 'Export PDF' }))

    expect(downloadArtifactPdf).toHaveBeenCalledTimes(1)
    const exported = downloadArtifactPdf.mock.calls[0][0]
    const imaging = exported.requiredDocumentation.find(
      (g: any) => g.title === 'Prior Imaging'
    )
    expect(
      imaging.items.find((d: any) => d.item.startsWith('Knee X-ray')).provided
    ).toBe(true)
  })

  it('exports as-is outside the provider', async () => {
    const user = userEvent.setup()
    render(<ReportActions artifact={artifact} messageId="msg-1" />)
    await user.click(screen.getByRole('button', { name: 'Export PDF' }))
    expect(downloadArtifactPdf).toHaveBeenCalledWith(artifact)
  })

  it('shows progress while exporting and says so when it fails', async () => {
    const user = userEvent.setup()
    let fail!: (e: Error) => void
    downloadArtifactPdf.mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject
      })
    )
    const error = jest.spyOn(console, 'error').mockImplementation(() => {})
    render(<ReportActions artifact={artifact} />)
    await user.click(screen.getByRole('button', { name: 'Export PDF' }))
    const busy = screen.getByRole('button', { name: /Exporting/ })
    expect(busy).toBeDisabled()

    fail(new Error('layout failed'))
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith('Could not export the PDF')
    )
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeEnabled()
    error.mockRestore()
  })

  it('copies the summary as plain text', async () => {
    const user = userEvent.setup()
    mockClipboard()
    render(<ReportActions artifact={artifact} />)
    await user.click(screen.getByRole('button', { name: 'Copy Summary' }))
    expect(writeText).toHaveBeenCalledWith(renderSummaryText(artifact))
    expect(toastSuccess).toHaveBeenCalledWith('Summary copied')
  })

  it('says so when the clipboard refuses', async () => {
    const user = userEvent.setup()
    mockClipboard()
    writeText.mockRejectedValueOnce(new Error('denied'))
    render(<ReportActions artifact={artifact} />)
    await user.click(screen.getByRole('button', { name: 'Copy Summary' }))
    expect(toastError).toHaveBeenCalledWith('Could not copy the summary')
  })

  it('has nothing to copy before the summary exists', () => {
    render(<ReportActions artifact={{ title: 'Knee MRI' }} />)
    expect(screen.getByRole('button', { name: 'Copy Summary' })).toBeDisabled()
  })

  it('offers a follow-up only when it can take the user there', async () => {
    const user = userEvent.setup()
    const onAskFollowUp = jest.fn()
    const { rerender } = render(<ReportActions artifact={artifact} />)
    expect(
      screen.queryByRole('button', { name: 'Ask a Follow-up' })
    ).not.toBeInTheDocument()
    rerender(<ReportActions artifact={artifact} onAskFollowUp={onAskFollowUp} />)
    await user.click(screen.getByRole('button', { name: 'Ask a Follow-up' }))
    expect(onAskFollowUp).toHaveBeenCalledTimes(1)
  })

  it('waits for the report to finish streaming', () => {
    render(
      <ReportActions artifact={artifact} streaming onAskFollowUp={jest.fn()} />
    )
    for (const name of ['Export PDF', 'Copy Summary', 'Ask a Follow-up']) {
      expect(screen.getByRole('button', { name })).toBeDisabled()
    }
  })
})
