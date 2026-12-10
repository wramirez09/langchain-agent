import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PriorAuthTabs } from '../PriorAuthTabs'
import { PriorAuthProvider } from '../../providers/PriorAuthProvider'

const wrap = (ui: React.ReactNode) => (
  <PriorAuthProvider>{ui}</PriorAuthProvider>
)

describe('PriorAuthTabs', () => {
  // The request form moved to the sidebar fly-out, so the tabs are the same
  // two at every size.
  it('renders one Ai Assistant tab and one Report tab', () => {
    render(wrap(<PriorAuthTabs />))
    expect(screen.getAllByRole('button', { name: 'Ai Assistant' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Report' })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Request' })).not.toBeInTheDocument()
  })

  it('starts on the assistant', () => {
    render(wrap(<PriorAuthTabs />))
    expect(screen.getByRole('button', { name: 'Ai Assistant' }).className).toMatch(/border-blue-600/)
  })

  it('Report switches the active tab', async () => {
    const user = userEvent.setup()
    render(wrap(<PriorAuthTabs />))
    const report = screen.getByRole('button', { name: 'Report' })
    await user.click(report)
    expect(report.className).toMatch(/border-blue-600/)
    expect(screen.getByRole('button', { name: 'Ai Assistant' }).className).not.toMatch(/border-blue-600/)
  })

  it('no longer offers Swap Layout', () => {
    render(wrap(<PriorAuthTabs />))
    expect(screen.queryByRole('button', { name: /Swap Layout/i })).not.toBeInTheDocument()
  })

  it('keeps Saved named for screen readers when its label is hidden', () => {
    render(wrap(<PriorAuthTabs />))
    expect(screen.getByRole('button', { name: 'Saved' })).toBeInTheDocument()
  })
})
