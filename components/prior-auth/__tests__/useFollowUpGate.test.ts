import { act, renderHook } from '@testing-library/react'
import { useFollowUpGate } from '../useFollowUpGate'

type Props = Parameters<typeof useFollowUpGate>[0]

function setup(over: Partial<Props> = {}) {
  const save = jest.fn().mockResolvedValue(true)
  const startNew = jest.fn()
  const initialProps: Props = {
    conversationId: 'c1',
    hasAnswer: true,
    save,
    startNew,
    ...over,
  }
  const hook = renderHook((p: Props) => useFollowUpGate(p), { initialProps })
  return { ...hook, save: initialProps.save as jest.Mock, startNew, initialProps }
}

describe('useFollowUpGate', () => {
  it('sends straight away when there is no answer yet', () => {
    const { result } = setup({ hasAnswer: false })
    const send = jest.fn()
    act(() => result.current.gate('question', send))
    expect(send).toHaveBeenCalledTimes(1)
    expect(result.current.open).toBe(false)
  })

  it('holds a follow-up behind the prompt', () => {
    const { result } = setup()
    const send = jest.fn()
    act(() => result.current.gate('request', send))
    expect(send).not.toHaveBeenCalled()
    expect(result.current.open).toBe(true)
    expect(result.current.kind).toBe('request')
  })

  it('Save and continue saves, sends into the same conversation, and stops asking there', async () => {
    const { result, save, startNew, rerender, initialProps } = setup()
    const send = jest.fn()
    act(() => result.current.gate('question', send))
    await act(() => result.current.choose('save-continue'))
    expect(save).toHaveBeenCalledTimes(1)
    expect(startNew).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(1)
    expect(result.current.open).toBe(false)

    // The next question in this conversation goes straight through…
    const next = jest.fn()
    act(() => result.current.gate('question', next))
    expect(next).toHaveBeenCalledTimes(1)

    // …and a new conversation brings the prompt back.
    rerender({ ...initialProps, conversationId: 'c2' })
    const later = jest.fn()
    act(() => result.current.gate('question', later))
    expect(later).not.toHaveBeenCalled()
    expect(result.current.open).toBe(true)
  })

  it('Save and start new saves, clears the conversation, then sends', async () => {
    const { result, save, startNew } = setup()
    const order: string[] = []
    save.mockImplementation(async () => {
      order.push('save')
      return true
    })
    startNew.mockImplementation(() => order.push('startNew'))
    const send = jest.fn(() => order.push('send'))
    act(() => result.current.gate('question', send))
    await act(() => result.current.choose('save-new'))
    expect(order).toEqual(['save', 'startNew', 'send'])
  })

  it('Delete and start new clears without saving, then sends', async () => {
    const { result, save, startNew } = setup()
    const send = jest.fn()
    act(() => result.current.gate('question', send))
    await act(() => result.current.choose('delete-new'))
    expect(save).not.toHaveBeenCalled()
    expect(startNew).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('sends nothing when the save does not happen', async () => {
    const { result, save, startNew } = setup()
    save.mockResolvedValue(false)
    const send = jest.fn()
    act(() => result.current.gate('question', send))
    await act(() => result.current.choose('save-new'))
    expect(startNew).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(result.current.open).toBe(false)
    expect(result.current.busy).toBeNull()
  })

  it('reports the choice in flight and ignores a second one', async () => {
    const { result, save } = setup()
    let finish!: (ok: boolean) => void
    save.mockReturnValue(new Promise<boolean>((r) => (finish = r)))
    const send = jest.fn()
    act(() => result.current.gate('question', send))
    let first!: Promise<void>
    act(() => {
      first = result.current.choose('save-continue')
    })
    expect(result.current.busy).toBe('save-continue')
    // While busy, neither another choice nor Cancel goes through.
    await act(() => result.current.choose('delete-new'))
    act(() => result.current.cancel())
    expect(result.current.open).toBe(true)
    await act(async () => {
      finish(true)
      await first
    })
    expect(send).toHaveBeenCalledTimes(1)
    expect(result.current.busy).toBeNull()
  })

  it('Cancel drops the held send', async () => {
    const { result } = setup()
    const send = jest.fn()
    act(() => result.current.gate('question', send))
    act(() => result.current.cancel())
    expect(result.current.open).toBe(false)
    await act(() => result.current.choose('save-continue'))
    expect(send).not.toHaveBeenCalled()
  })
})
