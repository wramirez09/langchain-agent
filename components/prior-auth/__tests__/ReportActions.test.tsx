const toastSuccess = jest.fn()
const toastError = jest.fn()
jest.mock('sonner', () => ({
  toast: {
    success: (...a: any[]) => toastSuccess(...a),
    error: (...a: any[]) => toastError(...a),
  },
}))

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReportActions } from '../artifact/ReportActions'
import { AppViewProvider } from '../../providers/AppViewContext'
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
  })

  it('Export PDF opens the existing Export view', async () => {
    const user = userEvent.setup()
    const showView = jest.fn()
    render(
      <AppViewProvider value={showView}>
        <ReportActions artifact={artifact} />
      </AppViewProvider>
    )
    await user.click(screen.getByRole('button', { name: 'Export PDF' }))
    expect(showView).toHaveBeenCalledWith('export')
    // No preview of its own any more.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('has no Export PDF outside the app shell, where there is no Export view', () => {
    render(<ReportActions artifact={artifact} />)
    expect(
      screen.queryByRole('button', { name: 'Export PDF' })
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy Summary' })).toBeEnabled()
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
      <AppViewProvider value={jest.fn()}>
        <ReportActions artifact={artifact} streaming onAskFollowUp={jest.fn()} />
      </AppViewProvider>
    )
    for (const name of ['Export PDF', 'Copy Summary', 'Ask a Follow-up']) {
      expect(screen.getByRole('button', { name })).toBeDisabled()
    }
  })
})
