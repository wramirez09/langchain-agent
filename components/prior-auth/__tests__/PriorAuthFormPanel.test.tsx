jest.mock('framer-motion', () => ({
  motion: { div: ({ children, ...rest }: any) => <div {...rest}>{children}</div> },
}))
// react-select is heavy; simple stub
jest.mock('react-select', () => ({
  __esModule: true,
  default: ({ options, value, onChange, isDisabled, placeholder }: any) => (
    <select
      value={value?.value ?? ''}
      disabled={!!isDisabled}
      onChange={(e) =>
        onChange(options.find((o: any) => o.value === e.target.value) ?? null)
      }
      data-placeholder={placeholder}
    >
      <option value="" />
      {options.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))
jest.mock('react-select/creatable', () => ({
  __esModule: true,
  default: ({ options, value, onChange }: any) => (
    <select
      multiple
      value={value?.map((v: any) => v.value) ?? []}
      onChange={() => onChange([])}
    >
      {options?.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))
jest.mock('@/data/ncdOptions', () => ({ ncdOptions: [] }))

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PriorAuthFormPanel } from '../PriorAuthFormPanel'
import {
  PriorAuthProvider,
  usePriorAuthUi,
} from '../../providers/PriorAuthProvider'

const wrap = (ui: React.ReactNode) => (
  <PriorAuthProvider>{ui}</PriorAuthProvider>
)

const baseProps = {
  guidelinesOptions: [
    { value: 'Medicare', label: 'Medicare' },
    { value: 'Commercial', label: 'Commercial' },
  ],
  isProcessing: false,
  isLayoutSwapped: false,
  onGenerate: jest.fn(),
  onCancel: jest.fn(),
}

describe('PriorAuthFormPanel', () => {
  beforeEach(() => jest.clearAllMocks())

  it('Generate is disabled until guidelines is selected', () => {
    render(wrap(<PriorAuthFormPanel {...baseProps} />))
    const btn = screen.getByRole('button', { name: /Generate Authorization/i })
    expect(btn).toBeDisabled()
  })

  it('clicking Cancel calls onCancel', async () => {
    const user = userEvent.setup()
    const onCancel = jest.fn()
    render(wrap(<PriorAuthFormPanel {...baseProps} onCancel={onCancel} />))
    await user.click(screen.getByRole('button', { name: /Cancel/i }))
    expect(onCancel).toHaveBeenCalled()
  })

  it('selecting Commercial enables Generate and shows commercial-state hint', async () => {
    const user = userEvent.setup()
    const onGenerate = jest.fn()
    render(wrap(<PriorAuthFormPanel {...baseProps} onGenerate={onGenerate} />))

    await user.click(screen.getByRole('radio', { name: 'Commercial' }))

    expect(
      screen.getByText(/State selection not required for Commercial/i)
    ).toBeInTheDocument()
    // With Guidelines no longer a select, the only plain select is State.
    expect(screen.getAllByRole('combobox')[0]).toBeDisabled()

    const btn = screen.getByRole('button', { name: /Generate Authorization/i })
    expect(btn).not.toBeDisabled()
    await user.click(btn)
    expect(onGenerate).toHaveBeenCalled()
  })

  it('shows the "Generating…" label when isProcessing', () => {
    render(wrap(<PriorAuthFormPanel {...baseProps} isProcessing={true} />))
    expect(screen.getByText(/Generating…/)).toBeInTheDocument()
  })
})

describe('PriorAuthFormPanel — Guidelines toggle', () => {
  it('starts with no choice and says what to pick', () => {
    render(wrap(<PriorAuthFormPanel {...baseProps} />))
    const group = screen.getByRole('radiogroup', { name: /Guidelines/ })
    expect(group).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Medicare' })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: 'Commercial' })).not.toBeChecked()
    expect(
      screen.getByText('Choose the coverage rules to screen against.')
    ).toBeInTheDocument()
  })

  it('names the rule set for the choice made', async () => {
    const user = userEvent.setup()
    render(wrap(<PriorAuthFormPanel {...baseProps} />))
    await user.click(screen.getByRole('radio', { name: 'Medicare' }))
    expect(screen.getByRole('radio', { name: 'Medicare' })).toBeChecked()
    expect(screen.getByText('Uses CMS NCDs and LCDs.')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Commercial' }))
    expect(
      screen.getByText('Uses private payer medical policies.')
    ).toBeInTheDocument()
  })

  it('does not select a disabled option', async () => {
    const user = userEvent.setup()
    render(
      wrap(
        <PriorAuthFormPanel
          {...baseProps}
          guidelinesOptions={[
            { value: 'Medicare', label: 'Medicare' },
            { value: 'Commercial', label: 'Commercial', isdisabled: true },
          ]}
        />
      )
    )
    const commercial = screen.getByRole('radio', { name: 'Commercial' })
    expect(commercial).toBeDisabled()
    await user.click(commercial)
    expect(commercial).not.toBeChecked()
  })
})

describe('PriorAuthFormPanel — Patient(s) Medical History', () => {
  const items = [
    'Knee pain duration and laterality',
    'X-ray results, if completed',
  ]

  beforeAll(() => {
    // jsdom has no scrollIntoView; the accordion scrolls on open.
    Element.prototype.scrollIntoView = jest.fn()
  })

  const historyTrigger = () =>
    screen.getByRole('button', { name: /Patient\(s\) Medical History/ })

  it('shows nothing on the row when the field is empty and no report asks', () => {
    render(wrap(<PriorAuthFormPanel {...baseProps} />))
    expect(historyTrigger()).not.toHaveTextContent(/needed|Added/)
  })

  it('counts what the latest report asks for on the closed row', () => {
    render(wrap(<PriorAuthFormPanel {...baseProps} reviewItems={items} />))
    expect(historyTrigger()).toHaveTextContent('2 needed')
  })

  it('adds a chip as a line, leaves the caret after the colon, and counts it once answered', async () => {
    const user = userEvent.setup()
    render(wrap(<PriorAuthFormPanel {...baseProps} reviewItems={items} />))
    await user.click(historyTrigger())

    const field = screen.getByRole('textbox', {
      name: 'Patient(s) Medical History',
    }) as HTMLTextAreaElement
    expect(screen.getByText('The review asks for')).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: /Knee pain duration and laterality/ })
    )
    expect(field.value).toBe('Knee pain duration and laterality: ')
    expect(field).toHaveFocus()
    expect(field.selectionStart).toBe(field.value.length)
    // Added but unanswered: still counted.
    expect(historyTrigger()).toHaveTextContent('2 needed')
    expect(
      screen.getByRole('button', { name: /Knee pain duration and laterality/ })
    ).toHaveAttribute('data-state', 'started')

    await user.type(field, 'right knee, 8 weeks')
    expect(historyTrigger()).toHaveTextContent('1 needed')
    expect(
      screen.getByRole('button', { name: /Knee pain duration and laterality/ })
    ).toHaveAttribute('data-state', 'done')
  })

  it('jumps to an item already in the text instead of adding it twice', async () => {
    const user = userEvent.setup()
    render(wrap(<PriorAuthFormPanel {...baseProps} reviewItems={items} />))
    await user.click(historyTrigger())
    const field = screen.getByRole('textbox', {
      name: 'Patient(s) Medical History',
    }) as HTMLTextAreaElement

    await user.click(screen.getByRole('button', { name: /X-ray results/ }))
    await user.type(field, 'negative')
    await user.click(screen.getByRole('button', { name: /Knee pain duration/ }))
    const before = field.value
    // Move the caret away, then ask for the first line again.
    field.setSelectionRange(0, 0)
    await user.click(screen.getByRole('button', { name: /X-ray results/ }))
    expect(field.value).toBe(before)
    expect(field).toHaveFocus()
    expect(field.selectionStart).toBe(
      'X-ray results, if completed: negative'.length
    )
  })

  it('shows what is in the field, and Added, on the closed row', async () => {
    const user = userEvent.setup()
    render(wrap(<PriorAuthFormPanel {...baseProps} />))
    await user.click(historyTrigger())
    await user.type(
      screen.getByRole('textbox', { name: 'Patient(s) Medical History' }),
      'Knee swelling for over 3 weeks.'
    )
    // Open: the field itself is visible, so no preview.
    expect(screen.queryByTestId('history-preview')).not.toBeInTheDocument()
    await user.click(historyTrigger())
    expect(screen.getByTestId('history-preview')).toHaveTextContent(
      'Knee swelling for over 3 weeks.'
    )
    expect(historyTrigger()).toHaveTextContent('Added')
  })

  it('opens and focuses the field when the Report tab asks for it', async () => {
    const user = userEvent.setup()
    function AskForHistory() {
      const { setFocusTarget, focusTarget } = usePriorAuthUi()
      return (
        <button
          type="button"
          data-target={String(focusTarget)}
          onClick={() => setFocusTarget('patient-history')}
        >
          ask
        </button>
      )
    }
    render(
      wrap(
        <>
          <AskForHistory />
          <PriorAuthFormPanel {...baseProps} reviewItems={items} />
        </>
      )
    )
    await user.click(screen.getByRole('button', { name: 'ask' }))
    const field = await screen.findByRole('textbox', {
      name: 'Patient(s) Medical History',
    })
    await waitFor(() => expect(field).toHaveFocus())
    expect(screen.getByRole('button', { name: 'ask' })).toHaveAttribute(
      'data-target',
      'null'
    )
  })
})
