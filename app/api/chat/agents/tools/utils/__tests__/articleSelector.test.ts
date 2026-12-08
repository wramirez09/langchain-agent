const mockInvoke = jest.fn()
const mockWithStructuredOutput = jest.fn(() => ({ invoke: (...a: unknown[]) => mockInvoke(...a) }))
jest.mock('@/lib/llm', () => ({
  llmArticleSelector: () => ({ withStructuredOutput: mockWithStructuredOutput }),
}))

import {
  ARTICLE_SELECTOR_SYSTEM,
  buildSelectorPrompt,
  selectArticleWithLlm,
  type SelectorModel,
} from '../articleSelector'

const candidates = [
  { documentId: '52465', title: 'Knee Orthoses - Policy Article' },
  { documentId: '57092', title: 'Billing and Coding: MRI of the Lower Extremities' },
]
const request = {
  treatment: 'Magnetic Resonance Imaging (MRI) of the knee',
  diagnosis: 'Knee pain with locking',
}

const modelAnswering = (answer: unknown): SelectorModel & { invoke: jest.Mock } => ({
  invoke: jest.fn().mockResolvedValue(answer),
})

describe('selectArticleWithLlm', () => {
  let warn: jest.SpyInstance
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    delete process.env.ARTICLE_SELECTOR_MODEL
    mockInvoke.mockReset()
    mockWithStructuredOutput.mockClear()
  })
  afterEach(() => warn.mockRestore())

  it('maps the chosen number back to its document id', async () => {
    const model = modelAnswering({ choice: 2, reason: 'MRI of the lower extremities covers the knee.' })
    await expect(selectArticleWithLlm(candidates, request, { model })).resolves.toEqual({
      documentId: '57092',
      reason: 'MRI of the lower extremities covers the knee.',
    })
  })

  it('sends the system rules and a numbered list of titles', async () => {
    const model = modelAnswering({ choice: 1, reason: 'x' })
    await selectArticleWithLlm(candidates, request, { model })
    const [messages] = model.invoke.mock.calls[0]
    expect(messages[0]).toEqual({ role: 'system', content: ARTICLE_SELECTOR_SYSTEM })
    expect(messages[1].content).toContain('1. Knee Orthoses - Policy Article')
    expect(messages[1].content).toContain('2. Billing and Coding: MRI of the Lower Extremities')
    expect(messages[1].content).toContain('Requested service: Magnetic Resonance Imaging (MRI) of the knee')
  })

  it('returns a null choice as "no article"', async () => {
    const model = modelAnswering({ choice: null, reason: 'None is about a knee MRI.' })
    await expect(selectArticleWithLlm(candidates, request, { model })).resolves.toEqual({
      documentId: null,
      reason: 'None is about a knee MRI.',
    })
  })

  it.each([
    ['a number out of range', { choice: 3, reason: 'x' }],
    ['zero', { choice: 0, reason: 'x' }],
    ['a malformed answer', { pick: '57092' }],
    ['a non-integer', { choice: 1.5, reason: 'x' }],
  ])('distrusts %s', async (_label, answer) => {
    const model = modelAnswering(answer)
    await expect(selectArticleWithLlm(candidates, request, { model })).resolves.toBeUndefined()
  })

  it('distrusts a model that throws', async () => {
    const model = { invoke: jest.fn().mockRejectedValue(new Error('rate limited')) }
    await expect(selectArticleWithLlm(candidates, request, { model })).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('rate limited'))
  })

  it('gives up after the timeout', async () => {
    const model = { invoke: () => new Promise(() => {}) }
    await expect(
      selectArticleWithLlm(candidates, request, { model, timeoutMs: 10 }),
    ).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('timed out'))
  })

  it('answers "no article" without a call when there are no candidates', async () => {
    const model = modelAnswering({ choice: 1, reason: 'x' })
    await expect(selectArticleWithLlm([], request, { model })).resolves.toEqual({
      documentId: null,
      reason: 'No candidate articles.',
    })
    expect(model.invoke).not.toHaveBeenCalled()
  })

  it('is disabled by ARTICLE_SELECTOR_MODEL=off', async () => {
    process.env.ARTICLE_SELECTOR_MODEL = 'off'
    const model = modelAnswering({ choice: 1, reason: 'x' })
    await expect(selectArticleWithLlm(candidates, request, { model })).resolves.toBeUndefined()
    expect(model.invoke).not.toHaveBeenCalled()
  })

  it('builds the structured-output model from the LLM factory by default', async () => {
    mockInvoke.mockResolvedValue({ choice: 2, reason: 'x' })
    await expect(selectArticleWithLlm(candidates, request)).resolves.toMatchObject({
      documentId: '57092',
    })
    expect(mockWithStructuredOutput).toHaveBeenCalledWith(expect.anything(), {
      name: 'choose_billing_article',
    })
  })
})

describe('buildSelectorPrompt', () => {
  it('marks missing request fields', () => {
    expect(buildSelectorPrompt(candidates, {})).toContain('Requested service: (not given)')
    expect(buildSelectorPrompt(candidates, { treatment: '  ' })).toContain('Diagnosis: (not given)')
  })
})
