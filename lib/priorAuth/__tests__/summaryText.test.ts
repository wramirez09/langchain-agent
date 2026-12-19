import { renderSummaryText, VERIFY_LINE } from '../summaryText'
import { makeArtifact } from '../__fixtures__/artifact'

describe('renderSummaryText', () => {
  it('renders the summary as plain text a portal field will take', () => {
    const a = makeArtifact()
    expect(renderSummaryText(a)).toBe(
      [
        a.title,
        // determinationText, as the PDF and markdown print it: the example's
        // phrase does not name its code (more_info_needed), so it is prefixed.
        'Determination: More information needed — Conditional — additional documentation needed',
        '',
        a.summary!.rationale,
        '',
        'To strengthen the request:',
        '- Knee pain duration and laterality',
        '- Failed conservative care for at least 4 to 6 weeks',
        '- Physical exam findings suggesting internal derangement',
        '- X-ray results, if completed',
        '',
        VERIFY_LINE,
      ].join('\n')
    )
  })

  it('names the coded determination when the phrase does not', () => {
    const text = renderSummaryText(
      makeArtifact({
        summary: {
          determination: 'likely_denial',
          determinationLabel: 'Likely not medically necessary as submitted',
          rationale: '',
          missingItems: [],
        },
      })
    )
    expect(text).toContain(
      'Determination: Likely denial — Likely not medically necessary as submitted'
    )
    expect(text).not.toContain('To strengthen the request')
  })

  it('falls back to the phrase for a determination it does not know', () => {
    const text = renderSummaryText({
      summary: { determination: 'pending' as any, determinationLabel: 'Pending review' },
    })
    expect(text).toBe(['Determination: Pending review', '', VERIFY_LINE].join('\n'))
  })

  it('has nothing to copy before the summary arrives', () => {
    expect(renderSummaryText({})).toBe('')
    expect(renderSummaryText({ title: 'Knee MRI' })).toBe('')
    expect(renderSummaryText({ title: 'Knee MRI', summary: {} })).toBe('')
  })

  it('copies the rationale alone when that is all there is', () => {
    expect(renderSummaryText({ summary: { rationale: ' Covered. ' } })).toBe(
      ['Covered.', '', VERIFY_LINE].join('\n')
    )
  })

  it('copies the items alone when that is all there is', () => {
    expect(
      renderSummaryText({ summary: { missingItems: ['X-ray results', ''] } })
    ).toBe(
      ['To strengthen the request:', '- X-ray results', '', VERIFY_LINE].join('\n')
    )
  })
})
