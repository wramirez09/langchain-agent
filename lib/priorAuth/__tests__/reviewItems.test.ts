import {
  appendReviewItem,
  cleanItems,
  latestMissingItems,
  outstandingReviewItems,
  reviewItemCaret,
  reviewItemStates,
} from '../reviewItems'
import { ARTIFACT_JSON_EXAMPLE } from '../artifactSchema'
import { encodeFrame } from '../streamFrames'
import { makeArtifact } from '../__fixtures__/artifact'

const EXAMPLE_ITEMS = [
  'Knee pain duration and laterality',
  'Failed conservative care for at least 4 to 6 weeks',
  'Physical exam findings suggesting internal derangement',
  'X-ray results, if completed',
]

const assistant = (id: string, content: string) =>
  ({ id, role: 'assistant', content }) as any
const user = (id: string, content: string) =>
  ({ id, role: 'user', content }) as any

describe('latestMissingItems', () => {
  it('reads the newest report', () => {
    expect(
      latestMissingItems([user('1', 'knee MRI'), assistant('2', ARTIFACT_JSON_EXAMPLE)])
    ).toEqual(EXAMPLE_ITEMS)
  })

  it('reads a report that arrived behind progress frames', () => {
    const framed =
      encodeFrame({ t: 'tool', name: 'search', status: 'done' } as any) +
      ARTIFACT_JSON_EXAMPLE
    expect(latestMissingItems([assistant('1', framed)])).toEqual(EXAMPLE_ITEMS)
  })

  it('walks back past a plain-text follow-up answer to the last report', () => {
    expect(
      latestMissingItems([
        assistant('1', ARTIFACT_JSON_EXAMPLE),
        user('2', 'explain in plain words'),
        assistant('3', 'Plain-language summary.'),
      ])
    ).toEqual(EXAMPLE_ITEMS)
  })

  it('takes the newer of two reports', () => {
    const newer = JSON.stringify(
      makeArtifact({
        summary: {
          determination: 'conditional',
          determinationLabel: 'Conditional',
          rationale: 'r',
          missingItems: ['Only this'],
        },
      })
    )
    expect(
      latestMissingItems([
        assistant('1', ARTIFACT_JSON_EXAMPLE),
        assistant('2', newer),
      ])
    ).toEqual(['Only this'])
  })

  it('reads text the SDK put in parts rather than content', () => {
    const msg = {
      id: '1',
      role: 'assistant',
      content: '{',
      parts: [{ type: 'text', text: ARTIFACT_JSON_EXAMPLE }],
    } as any
    expect(latestMissingItems([msg])).toEqual(EXAMPLE_ITEMS)
  })

  it('is empty without a report, or when the report asks for nothing', () => {
    expect(latestMissingItems([])).toEqual([])
    expect(latestMissingItems([user('1', 'hi'), assistant('2', 'hello')])).toEqual([])
    const none = JSON.stringify(
      makeArtifact({
        summary: {
          determination: 'meets_criteria',
          determinationLabel: 'Meets criteria',
          rationale: 'r',
          missingItems: [],
        },
      })
    )
    expect(latestMissingItems([assistant('1', none)])).toEqual([])
  })

  it('skips a message that only looks like a report', () => {
    expect(
      latestMissingItems([assistant('1', '{"kind": ')])
    ).toEqual([])
  })

  it('scrubs identifiers the model copied into an item, like the report card', () => {
    const leaky = JSON.stringify(
      makeArtifact({
        summary: {
          determination: 'more_info_needed',
          determinationLabel: 'More info',
          rationale: 'r',
          missingItems: ['Call 312-555-0142 for the X-ray report'],
        },
      })
    )
    const [item] = latestMissingItems([assistant('1', leaky)])
    expect(item).not.toContain('312-555-0142')
    expect(item).toMatch(/X-ray report/)
  })
})

describe('cleanItems', () => {
  it('trims, collapses whitespace, drops blanks and non-strings, de-duplicates', () => {
    expect(
      cleanItems(['  Pain   duration ', '', 'pain duration', 3, null, 'X-ray'])
    ).toEqual(['Pain duration', 'X-ray'])
  })

  it('is empty for anything that is not an array', () => {
    expect(cleanItems(undefined)).toEqual([])
    expect(cleanItems('Pain duration')).toEqual([])
  })
})

describe('reviewItemStates', () => {
  const items = ['Pain duration', 'X-ray results']

  it('is open until the item is in the text', () => {
    expect(reviewItemStates('', items)).toEqual(['open', 'open'])
    expect(reviewItemStates('swelling for 3 weeks', items)).toEqual(['open', 'open'])
  })

  it('is started when the line has the item and nothing after it', () => {
    expect(reviewItemStates('Pain duration: ', items)).toEqual(['started', 'open'])
    expect(reviewItemStates('pain   DURATION —', items)).toEqual(['started', 'open'])
  })

  it('is done once a detail follows the item on its line', () => {
    expect(
      reviewItemStates('Pain duration: 8 weeks\nX-ray results:', items)
    ).toEqual(['done', 'started'])
  })

  it('does not take the next line as the answer', () => {
    expect(reviewItemStates('Pain duration:\n8 weeks', items)).toEqual([
      'started',
      'open',
    ])
  })

  it('stays done when the item appears again on an empty line', () => {
    expect(
      reviewItemStates('Pain duration: 8 weeks\nPain duration:', items)
    ).toEqual(['done', 'open'])
  })

  it('gives a line to the longest item it contains', () => {
    const nested = ['X-ray results', 'X-ray results, if completed']
    // Not "X-ray results" answered with ", if completed:".
    expect(reviewItemStates('X-ray results, if completed: ', nested)).toEqual([
      'open',
      'started',
    ])
    expect(
      reviewItemStates('X-ray results, if completed: negative', nested)
    ).toEqual(['open', 'done'])
  })
})

describe('outstandingReviewItems', () => {
  it('lists the items without a detail yet', () => {
    expect(
      outstandingReviewItems('Pain duration: 8 weeks\nX-ray results: ', [
        'Pain duration',
        'X-ray results',
        'Exam findings',
      ])
    ).toEqual(['X-ray results', 'Exam findings'])
  })
})

describe('appendReviewItem', () => {
  it('starts the field with the item when it is empty', () => {
    expect(appendReviewItem('', 'Pain duration')).toBe('Pain duration: ')
    expect(appendReviewItem('  \n', 'Pain duration')).toBe('Pain duration: ')
  })

  it('adds the item on a new line after trimming trailing space', () => {
    expect(appendReviewItem('Swelling for 3 weeks.  \n', '  Pain   duration ')).toBe(
      'Swelling for 3 weeks.\nPain duration: '
    )
  })
})

describe('reviewItemCaret', () => {
  const items = ['Pain duration', 'X-ray results']
  const text = 'Swelling.\nPain duration: 8 weeks\nX-ray results: '

  it('points at the end of the line that holds the item', () => {
    expect(reviewItemCaret(text, items, 0)).toBe(
      'Swelling.\nPain duration: 8 weeks'.length
    )
    expect(reviewItemCaret(text, items, 1)).toBe(text.length)
  })

  it('falls back to the end of the text', () => {
    expect(reviewItemCaret('Swelling.', items, 0)).toBe('Swelling.'.length)
  })
})
