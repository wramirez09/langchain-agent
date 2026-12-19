// react-markdown is ESM-only; the output panel's bubble path is not under test.
jest.mock('@/components/ChatMessageBubble', () => ({
  ChatMessageBubble: ({ message }: any) => <div>{message.content}</div>,
}))
jest.mock('@/components/pdf/downloadPdf', () => ({
  downloadArtifactPdf: jest.fn(),
}))
jest.mock('sonner', () => ({
  toast: Object.assign(jest.fn(), {
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  }),
}))

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PriorAuthArtifact } from '../artifact/PriorAuthArtifact'
import { PriorAuthOutputPanel } from '../PriorAuthOutputPanel'
import { makeArtifact } from '@/lib/priorAuth/__fixtures__/artifact'

const withItems = (missingItems: string[]) =>
  JSON.stringify(
    makeArtifact({
      summary: {
        determination: 'more_info_needed',
        determinationLabel: 'More information needed',
        rationale: 'r',
        missingItems,
      },
    })
  )

const determinationBox = () =>
  screen.getByText('Determination').parentElement as HTMLElement

beforeAll(() => {
  // jsdom has no IntersectionObserver; the nav's scroll-spy needs one.
  ;(globalThis as any).IntersectionObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  }
})

describe('PriorAuthArtifact — Determination box', () => {
  it('counts the missing details and offers to add them', async () => {
    const user = userEvent.setup()
    const onAddMissingDetails = jest.fn()
    render(
      <PriorAuthArtifact
        raw={JSON.stringify(makeArtifact())}
        withNav
        onAddMissingDetails={onAddMissingDetails}
      />
    )
    const box = determinationBox()
    expect(within(box).getByText('More info needed')).toBeInTheDocument()
    expect(
      within(box).getByText('4 details are missing from the request.')
    ).toBeInTheDocument()
    await user.click(within(box).getByRole('button', { name: 'Add Missing Details' }))
    expect(onAddMissingDetails).toHaveBeenCalledTimes(1)
  })

  it('uses the singular for one detail', () => {
    render(<PriorAuthArtifact raw={withItems(['X-ray results'])} withNav />)
    expect(
      within(determinationBox()).getByText('1 detail is missing from the request.')
    ).toBeInTheDocument()
  })

  it('shows the count without a button when nothing can take the user there', () => {
    render(<PriorAuthArtifact raw={withItems(['X-ray results'])} withNav />)
    expect(
      within(determinationBox()).queryByRole('button', { name: 'Add Missing Details' })
    ).not.toBeInTheDocument()
  })

  it('says nothing about missing details when none are missing', () => {
    render(
      <PriorAuthArtifact raw={withItems([])} withNav onAddMissingDetails={jest.fn()} />
    )
    const box = determinationBox()
    expect(within(box).queryByText(/missing from the request/)).not.toBeInTheDocument()
    expect(within(box).queryByRole('button')).not.toBeInTheDocument()
  })

  it('waits for the stream to finish before counting', () => {
    render(
      <PriorAuthArtifact
        raw={JSON.stringify(makeArtifact())}
        withNav
        streaming
        onAddMissingDetails={jest.fn()}
      />
    )
    expect(screen.queryByText(/missing from the request/)).not.toBeInTheDocument()
  })
})

describe('PriorAuthArtifact — action row', () => {
  it('appears only where asked for', () => {
    const raw = JSON.stringify(makeArtifact())
    const { rerender } = render(<PriorAuthArtifact raw={raw} />)
    expect(screen.queryByRole('button', { name: 'Export PDF' })).not.toBeInTheDocument()
    rerender(<PriorAuthArtifact raw={raw} withActions />)
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy Summary' })).toBeInTheDocument()
  })
})

describe('PriorAuthOutputPanel — report actions', () => {
  it('wires the report tab actions to the view', async () => {
    const user = userEvent.setup()
    const onAskFollowUp = jest.fn()
    const onAddMissingDetails = jest.fn()
    render(
      <PriorAuthOutputPanel
        messages={[
          { id: '1', role: 'user', content: 'knee MRI' } as any,
          { id: '2', role: 'assistant', content: JSON.stringify(makeArtifact()) } as any,
        ]}
        isProcessing={false}
        onAskFollowUp={onAskFollowUp}
        onAddMissingDetails={onAddMissingDetails}
      />
    )
    await user.click(screen.getByRole('button', { name: 'Ask a Follow-up' }))
    expect(onAskFollowUp).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Add Missing Details' }))
    expect(onAddMissingDetails).toHaveBeenCalledTimes(1)
  })
})
