/**
 * @jest-environment node
 */

const resolveMock = jest.fn()
const rateMock = jest.fn()
const runChatMock = jest.fn()
const accessMock = jest.fn()
const quotaMock = jest.fn()
beforeEach(() => { quotaMock.mockReset().mockResolvedValue(null) })

jest.mock('@/lib/auth/resolveApiAuth', () => ({
  resolveApiAuth: (...a: any[]) => resolveMock(...a),
  touchApiKey: jest.fn(),
}))
jest.mock('@/lib/rateLimit', () => ({ checkRateLimit: (...a: any[]) => rateMock(...a) }))
jest.mock('@/lib/billing/planGate', () => ({ planGate: (...a: any[]) => accessMock(...a), quotaGate: (...a: any[]) => quotaMock(...a) }))
jest.mock('@/lib/handlers/runChat', () => ({
  runChat: (...a: any[]) => runChatMock(...a),
  ChatStreamError: class ChatStreamError extends Error {},
}))
jest.mock('@vercel/functions', () => ({ waitUntil: jest.fn() }))

// In-memory Upstash so the idempotency layer is exercised end-to-end.
const redisStore = new Map<string, any>()
jest.mock('@/lib/redis', () => ({
  getRedis: () => ({
    get: async (k: string) => (redisStore.has(k) ? redisStore.get(k) : null),
    set: async (k: string, v: any, opts?: { nx?: boolean }) => {
      if (opts?.nx && redisStore.has(k)) return null
      redisStore.set(k, v)
      return 'OK'
    },
    del: async (k: string) => (redisStore.delete(k) ? 1 : 0),
  }),
}))

import { POST } from '../route'

const req = (
  body: any = { messages: [{ role: 'user', content: 'hi' }] },
  headers: Record<string, string> = {},
) =>
  ({
    json: async () => body,
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
  }) as any

const authFor = (scopes: string[], environment: 'live' | 'test' = 'live') => ({
  ok: true,
  auth: { orgId: 'org1', apiKeyId: 'k1', createdBy: 'u1', environment, scopes, tier: 'standard' },
})
const okLimit = { success: true, limit: 60, remaining: 59, retryAfterSeconds: 0 }
const stream = () => new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('hi')); c.close() } })

describe('POST /api/v1/chat — gate rails', () => {
  beforeEach(() => {
    resolveMock.mockReset(); rateMock.mockReset(); runChatMock.mockReset(); accessMock.mockReset()
    accessMock.mockImplementation(async (_u: string, tier: string) => ({ ok: true, plan: 'paid', tier }))
  })

  it('401 for an invalid key (never runs chat)', async () => {
    resolveMock.mockResolvedValue({ ok: false, status: 401, code: 'unauthorized', message: 'x' })
    const r = await POST(req())
    expect(r.status).toBe(401)
    expect(rateMock).not.toHaveBeenCalled()
    expect(runChatMock).not.toHaveBeenCalled()
  })

  it('403 when the key lacks the chat scope', async () => {
    resolveMock.mockResolvedValue(authFor(['agents']))
    const r = await POST(req())
    expect(r.status).toBe(403)
    expect(runChatMock).not.toHaveBeenCalled()
  })

  it('402 when a free caller is over the lookup quota', async () => {
    resolveMock.mockResolvedValue(authFor(['chat']))
    accessMock.mockResolvedValue({ ok: true, plan: 'free', tier: 'free' })
    rateMock.mockResolvedValue(okLimit)
    quotaMock.mockResolvedValue(new Response('{}', { status: 402 }))
    const r = await POST(req())
    expect(r.status).toBe(402)
    expect(runChatMock).not.toHaveBeenCalled()
  })

  it('429 when rate limited, with Retry-After', async () => {
    resolveMock.mockResolvedValue(authFor(['chat']))
    rateMock.mockResolvedValue({ success: false, limit: 60, remaining: 0, retryAfterSeconds: 42 })
    const r = await POST(req())
    expect(r.status).toBe(429)
    expect(r.headers.get('Retry-After')).toBe('42')
    expect(runChatMock).not.toHaveBeenCalled()
  })

  it('400 on a body that fails validation (empty messages)', async () => {
    resolveMock.mockResolvedValue(authFor(['chat']))
    rateMock.mockResolvedValue(okLimit)
    const r = await POST(req({ messages: [] }))
    expect(r.status).toBe(400)
    expect(quotaMock).not.toHaveBeenCalled()
    expect(runChatMock).not.toHaveBeenCalled()
  })

  it('defaults to buffered JSON as the org (source=api)', async () => {
    resolveMock.mockResolvedValue(authFor(['chat']))
    rateMock.mockResolvedValue(okLimit)
    runChatMock.mockResolvedValue(stream())

    const r = await POST(req())
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toContain('application/json')
    expect(await r.json()).toEqual({ message: { role: 'assistant', content: 'hi' } })
    expect(runChatMock).toHaveBeenCalledTimes(1)
    expect(runChatMock.mock.calls[0][0].identity).toMatchObject({
      orgId: 'org1', apiKeyId: 'k1', source: 'api',
    })
  })

  // identity.environment tags every usage_logs row, so the route dropping it
  // would mislabel test traffic as live in the rollups.
  it.each(['live', 'test'] as const)('forwards the key environment (%s) to the handler', async (env) => {
    resolveMock.mockResolvedValue(authFor(['chat'], env))
    rateMock.mockResolvedValue(okLimit)
    runChatMock.mockResolvedValue(stream())

    await POST(req())

    expect(runChatMock.mock.calls[0][0].identity.environment).toBe(env)
  })

  it('streams text/plain when the caller opts in with stream:true', async () => {
    resolveMock.mockResolvedValue(authFor(['chat']))
    rateMock.mockResolvedValue(okLimit)
    runChatMock.mockResolvedValue(stream())

    const r = await POST(req({ messages: [{ role: 'user', content: 'hi' }], stream: true }))
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toContain('text/plain')
  })

  it('treats a non-boolean stream value as false (buffered JSON)', async () => {
    resolveMock.mockResolvedValue(authFor(['chat']))
    rateMock.mockResolvedValue(okLimit)
    runChatMock.mockResolvedValue(stream())

    const r = await POST(req({ messages: [{ role: 'user', content: 'hi' }], stream: 'yes' }))
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toContain('application/json')
  })
})

describe('POST /api/v1/chat — idempotency', () => {
  const body = { messages: [{ role: 'user', content: 'hi' }] }

  beforeEach(() => {
    redisStore.clear()
    resolveMock.mockReset(); rateMock.mockReset(); runChatMock.mockReset(); accessMock.mockReset()
    accessMock.mockImplementation(async (_u: string, tier: string) => ({ ok: true, plan: 'paid', tier }))
    resolveMock.mockResolvedValue(authFor(['chat']))
    rateMock.mockResolvedValue(okLimit)
    runChatMock.mockImplementation(async () => stream())
  })

  it('replays a retried request instead of running (and billing) the model twice', async () => {
    const first = await POST(req(body, { 'idempotency-key': 'abc' }))
    expect(first.status).toBe(200)
    expect(await first.json()).toEqual({ message: { role: 'assistant', content: 'hi' } })

    const second = await POST(req(body, { 'idempotency-key': 'abc' }))
    expect(second.status).toBe(200)
    expect(quotaMock).toHaveBeenCalledTimes(1)
    expect(second.headers.get('Idempotency-Replayed')).toBe('true')
    expect(await second.json()).toEqual({ message: { role: 'assistant', content: 'hi' } })
    expect(runChatMock).toHaveBeenCalledTimes(1)
  })

  it('runs normally when no Idempotency-Key is sent', async () => {
    await POST(req(body))
    await POST(req(body))
    expect(runChatMock).toHaveBeenCalledTimes(2)
  })

  it('422s the same key reused with a different body', async () => {
    await POST(req(body, { 'idempotency-key': 'abc' }))
    const r = await POST(
      req({ messages: [{ role: 'user', content: 'different' }] }, { 'idempotency-key': 'abc' }),
    )
    expect(r.status).toBe(422)
    expect((await r.json()).error.code).toBe('idempotency_key_reuse')
    expect(runChatMock).toHaveBeenCalledTimes(1)
  })

  it('does not store a failed run, so the same key can be retried', async () => {
    runChatMock.mockRejectedValueOnce(new Error('upstream blew up'))
    const failed = await POST(req(body, { 'idempotency-key': 'abc' }))
    expect(failed.status).toBe(500)

    const retry = await POST(req(body, { 'idempotency-key': 'abc' }))
    expect(retry.status).toBe(200)
    expect(runChatMock).toHaveBeenCalledTimes(2)
  })

  it('rejects an over-long Idempotency-Key before doing any work', async () => {
    const r = await POST(req(body, { 'idempotency-key': 'x'.repeat(256) }))
    expect(r.status).toBe(400)
    expect(quotaMock).not.toHaveBeenCalled()
    expect(runChatMock).not.toHaveBeenCalled()
  })
})
