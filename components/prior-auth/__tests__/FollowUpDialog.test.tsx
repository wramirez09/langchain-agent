import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FollowUpDialog } from '../FollowUpDialog'

const props = {
  open: true,
  kind: 'question' as const,
  onChoose: jest.fn(),
  onCancel: jest.fn(),
}

describe('FollowUpDialog', () => {
  beforeEach(() => jest.clearAllMocks())

  it('asks what happens to the last query, as a confirmation', () => {
    render(<FollowUpDialog {...props} />)
    const dialog = screen.getByRole('alertdialog', {
      name: 'This looks like a follow-up',
    })
    expect(dialog).toHaveAccessibleDescription(
      'Choose what happens to your last query before your question is sent.'
    )
    for (const name of [
      /Save and continue/,
      /Save and start new/,
      /Delete and start new/,
    ]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
  })

  it('says what each choice does to the question', () => {
    render(<FollowUpDialog {...props} />)
    expect(
      screen.getByText('Keeps it in Saved and answers your question using it.')
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "Removes it and answers your question as a new query. This can't be undone."
      )
    ).toBeInTheDocument()
  })

  it('speaks of a request when the form is re-run', () => {
    render(<FollowUpDialog {...props} kind="request" />)
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(
      'Choose what happens to your last query before your request is sent.'
    )
    expect(
      screen.getByText('Keeps it in Saved and runs your request as a new query.')
    ).toBeInTheDocument()
  })

  it('puts focus on the highlighted default', () => {
    render(<FollowUpDialog {...props} />)
    expect(screen.getByRole('button', { name: /Save and continue/ })).toHaveFocus()
  })

  it.each([
    [/Save and continue/, 'save-continue'],
    [/Save and start new/, 'save-new'],
    [/Delete and start new/, 'delete-new'],
  ])('reports %s as %s', async (name, choice) => {
    const user = userEvent.setup()
    render(<FollowUpDialog {...props} />)
    await user.click(screen.getByRole('button', { name }))
    expect(props.onChoose).toHaveBeenCalledWith(choice)
    expect(props.onCancel).not.toHaveBeenCalled()
  })

  it('cancels from the Cancel button, the close button and Escape', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<FollowUpDialog {...props} />)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    rerender(<FollowUpDialog {...props} open={false} />)
    rerender(<FollowUpDialog {...props} />)
    await user.click(screen.getByRole('button', { name: 'Close' }))
    rerender(<FollowUpDialog {...props} open={false} />)
    rerender(<FollowUpDialog {...props} />)
    await user.keyboard('{Escape}')
    expect(props.onCancel).toHaveBeenCalledTimes(3)
    expect(props.onChoose).not.toHaveBeenCalled()
  })

  it('holds every control while a save is in flight', async () => {
    const user = userEvent.setup()
    render(<FollowUpDialog {...props} busy="save-new" />)
    const busy = screen.getByRole('button', { name: /Save and start new/ })
    expect(busy).toHaveAttribute('aria-busy', 'true')
    for (const name of [
      /Save and continue/,
      /Save and start new/,
      /Delete and start new/,
      'Cancel',
      'Close',
    ]) {
      expect(screen.getByRole('button', { name })).toBeDisabled()
    }
    await user.keyboard('{Escape}')
    expect(props.onCancel).not.toHaveBeenCalled()
  })

  it('renders nothing while closed', () => {
    render(<FollowUpDialog {...props} open={false} />)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})
