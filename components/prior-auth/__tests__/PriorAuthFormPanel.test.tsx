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

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PriorAuthFormPanel } from '../PriorAuthFormPanel'
import {
  PriorAuthProvider,
  usePriorAuthForm,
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

  it('starts on Medicare, so Generate is ready', () => {
    render(wrap(<PriorAuthFormPanel {...baseProps} />))
    expect(screen.getByRole('radio', { name: 'Medicare' })).toBeChecked()
    const btn = screen.getByRole('button', { name: /Generate Authorization/i })
    expect(btn).not.toBeDisabled()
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
  it('defaults to Medicare and says what it screens against', () => {
    render(wrap(<PriorAuthFormPanel {...baseProps} />))
    const group = screen.getByRole('radiogroup', { name: /Guidelines/ })
    expect(group).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Medicare' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Commercial' })).not.toBeChecked()
    expect(screen.getByText('Uses CMS NCDs and LCDs.')).toBeInTheDocument()
  })

  it('names the rule set for the choice made', async () => {
    const user = userEvent.setup()
    render(wrap(<PriorAuthFormPanel {...baseProps} />))
    await user.click(screen.getByRole('radio', { name: 'Commercial' }))
    expect(screen.getByRole('radio', { name: 'Commercial' })).toBeChecked()
    expect(
      screen.getByText('Uses private payer medical policies.')
    ).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Medicare' }))
    expect(screen.getByText('Uses CMS NCDs and LCDs.')).toBeInTheDocument()
  })

  it('asks for a choice when there is none, as on a restored query', async () => {
    const user = userEvent.setup()
    function ClearGuidelines() {
      const { updateFormField } = usePriorAuthForm()
      return (
        <button type="button" onClick={() => updateFormField('guidelines', '')}>
          clear
        </button>
      )
    }
    render(
      wrap(
        <>
          <ClearGuidelines />
          <PriorAuthFormPanel {...baseProps} />
        </>
      )
    )
    await user.click(screen.getByRole('button', { name: 'clear' }))
    expect(screen.getByRole('radio', { name: 'Medicare' })).not.toBeChecked()
    expect(
      screen.getByText('Choose the coverage rules to screen against.')
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Generate Authorization/i })
    ).toBeDisabled()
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

describe('PriorAuthFormPanel — what the review asks for, counted beside Diagnosis', () => {
  const items = [
    'Knee pain duration and laterality',
    'X-ray results, if completed',
  ]

  const diagnosisField = () =>
    screen.getByRole('textbox', { name: 'Diagnosis' }) as HTMLTextAreaElement
  const historyTrigger = () =>
    screen.getByRole('button', { name: /Patient\(s\) Medical History/ })

  it('shows no status until a report asks for something', () => {
    render(wrap(<PriorAuthFormPanel {...baseProps} />))
    expect(screen.queryByText(/needed/)).not.toBeInTheDocument()
  })

  it('counts the items beside the Diagnosis label, with no chips', () => {
    render(wrap(<PriorAuthFormPanel {...baseProps} reviewItems={items} />))
    expect(screen.getByText('2 needed')).toBeInTheDocument()
    expect(screen.queryByText('The review asks for')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Knee pain duration/ })
    ).not.toBeInTheDocument()
    // The history row doesn't carry the count.
    expect(historyTrigger()).not.toHaveTextContent(/needed/)
  })

  it('counts an item answered on its own line in Diagnosis, then Added', async () => {
    const user = userEvent.setup()
    render(wrap(<PriorAuthFormPanel {...baseProps} reviewItems={items} />))
    const field = diagnosisField()
    // A label alone doesn't answer the item.
    await user.type(field, 'Knee pain duration and laterality: ')
    expect(screen.getByText('2 needed')).toBeInTheDocument()
    await user.type(field, 'right, 8 weeks')
    expect(screen.getByText('1 needed')).toBeInTheDocument()
    await user.type(field, '{Enter}X-ray results, if completed: negative')
    expect(screen.queryByText(/needed/)).not.toBeInTheDocument()
    expect(screen.getByText('Added')).toBeInTheDocument()
  })
})

describe('PriorAuthFormPanel — Patient(s) Medical History', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = jest.fn()
  })

  const historyTrigger = () =>
    screen.getByRole('button', { name: /Patient\(s\) Medical History/ })

  it('starts with both history sections open, fields in view', () => {
    render(wrap(<PriorAuthFormPanel {...baseProps} />))
    expect(historyTrigger()).toHaveAttribute('aria-expanded', 'true')
    expect(
      screen.getByRole('button', { name: /Relevant Medical History/ })
    ).toHaveAttribute('aria-expanded', 'true')
    expect(
      screen.getByRole('textbox', { name: 'Patient(s) Medical History' })
    ).toBeVisible()
    expect(
      screen.getByRole('textbox', { name: 'Relevant Medical History' })
    ).toBeVisible()
  })

  it('shows nothing on the row while the field is empty', () => {
    render(wrap(<PriorAuthFormPanel {...baseProps} />))
    expect(historyTrigger()).not.toHaveTextContent(/needed|Added/)
  })

  it('shows what is in the field, and Added, on the closed row', async () => {
    const user = userEvent.setup()
    render(wrap(<PriorAuthFormPanel {...baseProps} />))
    await user.type(
      screen.getByRole('textbox', { name: 'Patient(s) Medical History' }),
      'Knee swelling for over 3 weeks.'
    )
    // Open: the field itself is visible, so no preview.
    expect(screen.queryByTestId('history-preview')).not.toBeInTheDocument()
    await user.click(historyTrigger())
    expect(historyTrigger()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId('history-preview')).toHaveTextContent(
      'Knee swelling for over 3 weeks.'
    )
    expect(historyTrigger()).toHaveTextContent('Added')
  })
})
