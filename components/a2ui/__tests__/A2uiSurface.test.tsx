import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { A2uiSurface } from '../A2uiSurface'
import { applyMessages } from '@/lib/a2ui/surface'
import { setAt } from '@/lib/a2ui/pointer'
import { SUPPORTED_CATALOG_IDS } from '@/lib/a2ui/catalog'
import { buildRequestFormMessages } from '@/lib/a2ui/priorAuthForm'
import type { ActionMessage } from '@/lib/a2ui/protocol'
import React, { useState } from 'react'

const FIELDS = {
  guidelines: 'Medicare',
  state: '',
  treatment: 'Knee arthroscopy',
  cptCodes: '29881',
  diagnosis: 'Medial meniscus tear',
  patientHistory: 'Failed PT',
  relevantHistory: '',
}

const optionSources = {
  guidelines: [
    { value: 'Medicare', label: 'Medicare' },
    { value: 'Commercial', label: 'Commercial' },
  ],
  states: [{ value: 'Texas', label: 'Texas' }],
  procedures: [{ value: 'Knee arthroscopy', label: 'Knee arthroscopy' }],
}

function Harness({
  fields = FIELDS,
  onAction,
  readOnly,
}: {
  fields?: typeof FIELDS
  onAction: (a: ActionMessage) => void
  readOnly?: boolean
}) {
  const [surface, setSurface] = useState(
    () => applyMessages({}, buildRequestFormMessages(fields, 's1'), SUPPORTED_CATALOG_IDS).s1,
  )
  return (
    <A2uiSurface
      surface={surface}
      optionSources={optionSources}
      readOnly={readOnly}
      onDataChange={(pointer, value) =>
        setSurface((s) => ({ ...s, dataModel: setAt(s.dataModel, pointer, value) }))
      }
      onAction={onAction}
    />
  )
}

describe('A2uiSurface (prior-auth request form)', () => {
  it('renders every field prefilled, in the form order', () => {
    render(<Harness onAction={() => {}} />)
    const labels = screen
      .getAllByText(/^(Guidelines|State|Pre-Auth Request|CPT\/HCPCS|Diagnosis|Patient\(s\) Medical History|Relevant Medical History)$/)
      .map((el) => el.textContent)
    expect(labels).toEqual([
      'Guidelines',
      'State',
      'Pre-Auth Request',
      'CPT/HCPCS',
      'Diagnosis',
      'Patient(s) Medical History',
      'Relevant Medical History',
    ])
    expect(screen.getByDisplayValue('29881')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Medial meniscus tear')).toBeInTheDocument()
    expect(screen.getByText('Medicare')).toBeInTheDocument()
    expect(screen.getByText('Knee arthroscopy')).toBeInTheDocument()
  })

  it('sends the edited values with Generate', async () => {
    const user = userEvent.setup()
    const onAction = jest.fn()
    render(<Harness onAction={onAction} />)
    const cpt = screen.getByDisplayValue('29881')
    await user.clear(cpt)
    await user.type(cpt, '29880')
    await user.click(screen.getByRole('button', { name: /Generate Authorization/ }))
    expect(onAction).toHaveBeenCalledTimes(1)
    const msg: ActionMessage = onAction.mock.calls[0][0]
    expect(msg.action.name).toBe('generate_authorization')
    expect(msg.action.context.cptCodes).toBe('29880')
    expect(msg.action.context.diagnosis).toBe('Medial meniscus tear')
  })

  it('blocks Generate until Guidelines is chosen', () => {
    render(<Harness fields={{ ...FIELDS, guidelines: '' }} onAction={() => {}} />)
    expect(screen.getByRole('button', { name: /Generate Authorization/ })).toBeDisabled()
    // A quiet hint until the field is touched, not an error.
    expect(screen.getByText(/Choose Medicare or Commercial/)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('Edit in form sends its own action', async () => {
    const user = userEvent.setup()
    const onAction = jest.fn()
    render(<Harness onAction={onAction} />)
    await user.click(screen.getByRole('button', { name: 'Edit in form' }))
    expect(onAction.mock.calls[0][0].action.name).toBe('open_in_form')
  })

  it('locks everything once submitted', () => {
    render(<Harness onAction={() => {}} readOnly />)
    expect(screen.getByRole('button', { name: /Generate Authorization/ })).toBeDisabled()
    expect(screen.getByDisplayValue('29881')).toHaveAttribute('readonly')
  })

  it('draws a placeholder for components outside the catalog', () => {
    const surface = applyMessages(
      {},
      [
        { version: '1.0', createSurface: { surfaceId: 'x' } },
        {
          version: '1.0',
          updateComponents: {
            surfaceId: 'x',
            components: [{ id: 'root', component: 'Video' }],
          },
        },
      ],
      SUPPORTED_CATALOG_IDS,
    ).x
    render(
      <A2uiSurface
        surface={surface}
        optionSources={optionSources}
        onDataChange={() => {}}
        onAction={() => {}}
      />,
    )
    expect(screen.getByText(/Unsupported component: Video/)).toBeInTheDocument()
  })
})
