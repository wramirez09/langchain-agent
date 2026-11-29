import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RequestFormFlyout } from '../RequestFormFlyout'

const renderFlyout = (open: boolean, onClose = jest.fn()) => {
  render(
    <RequestFormFlyout open={open} onClose={onClose}>
      <p>form body</p>
    </RequestFormFlyout>,
  )
  return onClose
}

describe('RequestFormFlyout', () => {
  it('is hidden and inert while closed, but keeps the form mounted', () => {
    renderFlyout(false)
    const panel = screen.getByRole('dialog', { hidden: true })
    expect(panel).toHaveAttribute('data-state', 'closed')
    expect(panel).toHaveAttribute('aria-hidden', 'true')
    expect(panel.className).toMatch(/-translate-x-full/)
    expect(screen.getByText('form body')).toBeInTheDocument()
  })

  it('slides in when open', () => {
    renderFlyout(true)
    const panel = screen.getByRole('dialog', { name: 'Request form' })
    expect(panel).toHaveAttribute('data-state', 'open')
    expect(panel.className).toMatch(/translate-x-0/)
  })

  it('closes from the close button', async () => {
    const user = userEvent.setup()
    const onClose = renderFlyout(true)
    await user.click(screen.getByRole('button', { name: 'Close request form' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('closes on Escape', async () => {
    const user = userEvent.setup()
    const onClose = renderFlyout(true)
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })

  it('closes when the scrim is clicked', async () => {
    const user = userEvent.setup()
    const onClose = renderFlyout(true)
    await user.click(screen.getByTestId('request-flyout-scrim'))
    expect(onClose).toHaveBeenCalled()
  })

  it('ignores Escape while closed', async () => {
    const user = userEvent.setup()
    const onClose = renderFlyout(false)
    await user.keyboard('{Escape}')
    expect(onClose).not.toHaveBeenCalled()
  })
})
