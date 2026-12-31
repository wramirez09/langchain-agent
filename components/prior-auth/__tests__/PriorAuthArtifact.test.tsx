// react-markdown is ESM-only; the output panel's bubble path is not under test.
jest.mock('@/components/ChatMessageBubble', () => ({
  ChatMessageBubble: ({ message }: any) => <div>{message.content}</div>,
}))
jest.mock('sonner', () => ({
  toast: Object.assign(jest.fn(), {
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  }),
}))

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PriorAuthArtifact } from '../artifact/PriorAuthArtifact'
import { AppViewProvider } from '../../providers/AppViewContext'
import { PriorAuthOutputPanel } from '../PriorAuthOutputPanel'
import { makeArtifact } from '@/lib/priorAuth/__fixtures__/artifact'

beforeAll(() => {
  // jsdom has no IntersectionObserver; the nav's scroll-spy needs one.
  ;(globalThis as any).IntersectionObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  }
})

describe('PriorAuthArtifact — nav', () => {
  it('lists the sections and nothing else: no Determination card', () => {
    render(<PriorAuthArtifact raw={JSON.stringify(makeArtifact())} withNav />)
    expect(screen.getByText('On this page')).toBeInTheDocument()
    expect(screen.queryByText('Determination')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Add Missing Details' })
    ).not.toBeInTheDocument()
  })
})

describe('PriorAuthArtifact — repeats', () => {
  it('shows a criterion and a code description once, and keeps policy-only text', () => {
    const a = makeArtifact() as any
    const shared = a.medicarePolicies[0].criteria[0]
    a.medicalNecessityCriteria.push({ ...shared, title: 'Necessity' })
    render(<PriorAuthArtifact raw={JSON.stringify(a)} />)

    expect(screen.getAllByText(shared.detail)).toHaveLength(1)
    expect(screen.getByText('Necessity')).toBeInTheDocument()
    expect(
      screen.getByText("This policy's criteria are listed under Medical Necessity Criteria."),
    ).toBeInTheDocument()
    expect(screen.getByText(a.medicarePolicies[1].criteria[0].detail)).toBeInTheDocument()

    // The code in both places, its description only in the table.
    expect(screen.getAllByText('73722')).toHaveLength(2)
    expect(screen.getAllByText('MRI lower extremity joint with contrast')).toHaveLength(1)
  })
})

describe('PriorAuthArtifact — action row', () => {
  it('appears only where asked for', () => {
    const raw = JSON.stringify(makeArtifact())
    const shell = (ui: React.ReactElement) => (
      <AppViewProvider value={jest.fn()}>{ui}</AppViewProvider>
    )
    const { rerender } = render(shell(<PriorAuthArtifact raw={raw} />))
    expect(screen.queryByRole('button', { name: 'Copy Summary' })).not.toBeInTheDocument()
    rerender(shell(<PriorAuthArtifact raw={raw} withActions />))
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy Summary' })).toBeInTheDocument()
  })
})

describe('PriorAuthOutputPanel — report actions', () => {
  it('wires the report tab actions to the view', async () => {
    const user = userEvent.setup()
    const onAskFollowUp = jest.fn()
    render(
      <PriorAuthOutputPanel
        messages={[
          { id: '1', role: 'user', content: 'knee MRI' } as any,
          { id: '2', role: 'assistant', content: JSON.stringify(makeArtifact()) } as any,
        ]}
        isProcessing={false}
        onAskFollowUp={onAskFollowUp}
      />
    )
    await user.click(screen.getByRole('button', { name: 'Ask a Follow-up' }))
    expect(onAskFollowUp).toHaveBeenCalledTimes(1)
  })
})
