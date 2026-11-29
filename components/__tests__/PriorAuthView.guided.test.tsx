import React from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const mockAppend = jest.fn()

jest.mock('@/components/ChatMessageBubble', () => ({
  ChatMessageBubble: ({ message }: any) => <div data-testid="bubble">{message.content}</div>,
}))
jest.mock('@/components/prior-auth/PriorAuthOutputPanel', () => ({
  PriorAuthOutputPanel: () => null,
}))
// One stable object, like the real hook's state between renders: a fresh
// `messages` array per render would re-fire the view's mirror effect forever.
const mockChat = {
  messages: [] as unknown[],
  isLoading: false,
  append: (...a: unknown[]) => mockAppend(...a),
  setMessages: jest.fn(),
  stop: jest.fn(),
}
jest.mock('ai/react', () => ({ useChat: () => mockChat }))
jest.mock('@/utils/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: null } }) },
  }),
}))
jest.mock('@/lib/savedQueries/useCurrentUserId', () => ({ useCurrentUserId: () => null }))
jest.mock('@/lib/savedQueries/useSavedQueries', () => ({
  useSavedQueries: () => ({ queries: [] }),
}))
jest.mock('@/components/saved-queries/SavedQueriesPalette', () => ({
  SavedQueriesPalette: () => null,
}))
// Radix Tooltip loops on refs in jsdom (other suites stub it the same way).
jest.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: any) => <>{children}</>,
  TooltipTrigger: ({ children }: any) => <>{children}</>,
  TooltipContent: ({ children }: any) => <>{children}</>,
  TooltipProvider: ({ children }: any) => <>{children}</>,
}))
// react-select is heavy; a native select keeps the same value/onChange contract.
const mockSelectStub = ({ options = [], value, onChange, isDisabled, 'aria-label': label }: any) => (
  <select
    aria-label={label}
    value={value?.value ?? ''}
    disabled={!!isDisabled}
    onChange={(e) => onChange(e.target.value ? { value: e.target.value, label: e.target.value } : null)}
  >
    <option value="" />
    {options.map((o: any) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ))}
  </select>
)
jest.mock('react-select', () => ({ __esModule: true, default: (p: any) => mockSelectStub(p) }))
jest.mock('react-select/creatable', () => ({ __esModule: true, default: (p: any) => mockSelectStub(p) }))
jest.mock('@/data/ncdOptions', () => ({ ncdOptions: [] }))
jest.mock('sonner', () => ({
  toast: Object.assign(jest.fn(), {
    info: jest.fn(),
    error: jest.fn(),
    success: jest.fn(),
    loading: jest.fn(),
  }),
}))

import { PriorAuthView } from '../PriorAuthView'
import { PriorAuthProvider } from '../providers/PriorAuthProvider'

beforeAll(() => {
  // jsdom has no layout; the walkthrough scrolls each step into view.
  Element.prototype.scrollIntoView = jest.fn()
})

beforeEach(() => {
  mockAppend.mockReset().mockResolvedValue(undefined)
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) }) as any
})

const turns = () => screen.queryAllByTestId('a2ui-turn')
const lastTurn = () => {
  const all = turns()
  return within(all[all.length - 1])
}

async function pickOption(user: ReturnType<typeof userEvent.setup>, label: string, option: string) {
  await user.selectOptions(lastTurn().getByLabelText(label), option)
}

// Renders the whole view and clicks through five steps; well past the 5s default.
jest.setTimeout(30000)

describe('PriorAuthView guided walkthrough', () => {
  it('walks through the request step by step and generates it', async () => {
    const user = userEvent.setup()
    render(
      <PriorAuthProvider>
        <PriorAuthView />
      </PriorAuthProvider>,
    )

    await user.click(screen.getByRole('button', { name: /Guide me through a request/ }))

    // Step 1: Guidelines | State. Continue waits for Guidelines.
    expect(lastTurn().getByText(/Step 1 of 5/)).toBeInTheDocument()
    expect(lastTurn().getByRole('button', { name: 'Continue' })).toBeDisabled()
    await pickOption(user, 'Guidelines', 'Medicare')
    await user.click(lastTurn().getByRole('button', { name: 'Continue' }))

    // The answered step locks; step 2 appears below it.
    expect(turns()).toHaveLength(2)
    expect(within(turns()[0]).getByText('Done')).toBeInTheDocument()

    // Step 2: Pre-Auth Request | CPT/HCPCS
    expect(lastTurn().getByText(/Step 2 of 5/)).toBeInTheDocument()
    await user.type(lastTurn().getByLabelText('CPT/HCPCS'), '29881')
    await user.click(lastTurn().getByRole('button', { name: 'Continue' }))

    // Step 3: Diagnosis
    expect(lastTurn().getByText(/Step 3 of 5/)).toBeInTheDocument()
    await user.type(lastTurn().getByLabelText('Diagnosis'), 'Medial meniscus tear')
    await user.click(lastTurn().getByRole('button', { name: 'Continue' }))

    // Steps 4 and 5 are optional.
    expect(lastTurn().getByText(/Step 4 of 5/)).toBeInTheDocument()
    await user.type(lastTurn().getByLabelText('Patient(s) Medical History'), 'Failed PT')
    await user.click(lastTurn().getByRole('button', { name: 'Continue' }))
    expect(lastTurn().getByText(/Step 5 of 5/)).toBeInTheDocument()
    await user.click(lastTurn().getByRole('button', { name: 'Review request' }))

    // Review: the whole request, prefilled with every answer.
    expect(lastTurn().getByText('Review request')).toBeInTheDocument()
    expect(lastTurn().getByDisplayValue('29881')).toBeInTheDocument()
    expect(lastTurn().getByDisplayValue('Medial meniscus tear')).toBeInTheDocument()
    expect(lastTurn().getByDisplayValue('Failed PT')).toBeInTheDocument()

    await user.click(lastTurn().getByRole('button', { name: /Generate Authorization/ }))
    expect(mockAppend).toHaveBeenCalledTimes(1)
    const sent = mockAppend.mock.calls[0][0].content as string
    expect(sent).toMatch(/Guidelines: Medicare/)
    expect(sent).toMatch(/29881/)
    expect(sent).toMatch(/Medial meniscus tear/)
    expect(lastTurn().getByText('Sent for screening')).toBeInTheDocument()
  })

  it('starts the walkthrough when the user asks for it in the chat', async () => {
    const user = userEvent.setup()
    render(
      <PriorAuthProvider>
        <PriorAuthView />
      </PriorAuthProvider>,
    )
    await user.type(screen.getByPlaceholderText(/Type your message/i), 'start a new request{Enter}')
    expect(lastTurn().getByText(/Step 1 of 5/)).toBeInTheDocument()
    expect(lastTurn().getByText('start a new request')).toBeInTheDocument()
    expect(mockAppend).not.toHaveBeenCalled()
  })
})
