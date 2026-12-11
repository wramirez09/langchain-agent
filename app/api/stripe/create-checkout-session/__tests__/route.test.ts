/**
 * @jest-environment node
 */

const customersList = jest.fn()
const customersCreate = jest.fn()
const sessionsCreate = jest.fn()

jest.mock('stripe', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    customers: { list: customersList, create: customersCreate },
    checkout: { sessions: { create: sessionsCreate } },
  })),
}))

const emailHasAccount = jest.fn()
jest.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { tag: 'admin' } }))
jest.mock('@/lib/billing/existingAccount', () => ({
  emailHasAccount: (...a: unknown[]) => emailHasAccount(...a),
}))

import { POST } from '../route'

function makeReq(body: any, headers: Record<string, string> = {}) {
  return {
    json: async () => body,
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
  } as unknown as Request
}

beforeEach(() => {
  jest.clearAllMocks()
  customersCreate.mockResolvedValue({ id: 'cus_new' })
  emailHasAccount.mockResolvedValue(false)
  process.env.STRIPE_SECRET_KEY = 'sk_test'
  process.env.STRIPE_SUBSCRIPTION_PRICE_ID = 'price_sub'
  process.env.STRIPE_METERED_PRICE_ID = 'price_met'
  process.env.NEXT_PUBLIC_SITE_URL = 'https://example.com'
  delete process.env.VERCEL_URL
})

describe('create-checkout-session POST', () => {
  it('returns 400 when input fails validation', async () => {
    const r = await POST(makeReq({ email: 'bad', name: '' }))
    expect(r.status).toBe(400)
  })

  // The route is unauthenticated and the email is whatever the caller typed.
  // Reusing the customer that already has it opened a checkout on someone
  // else's Stripe customer, which the webhook then maps to their profile.
  it('never reuses an existing customer with the same email', async () => {
    customersList.mockResolvedValue({ data: [{ id: 'cus_victim' }] })
    sessionsCreate.mockResolvedValue({ url: 'https://checkout/x' })
    const r = await POST(makeReq({ email: 'a@b.com', name: 'A' }))
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ url: 'https://checkout/x' })
    expect(customersList).not.toHaveBeenCalled()
    expect(customersCreate).toHaveBeenCalledTimes(1)
    expect(sessionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({ customer: 'cus_new', mode: 'subscription' }),
    )
    expect(sessionsCreate).not.toHaveBeenCalledWith(
      expect.objectContaining({ customer: 'cus_victim' }),
    )
  })

  it('creates the customer with terms metadata', async () => {
    sessionsCreate.mockResolvedValue({ url: 'https://checkout/y' })
    await POST(makeReq({ email: 'a@b.com', name: 'A' }))
    expect(customersCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'a@b.com',
        metadata: expect.objectContaining({ terms_accepted: 'true' }),
      }),
    )
  })

  it('uses mobile success URL when client header is mobile', async () => {
    customersList.mockResolvedValue({ data: [{ id: 'cus_1' }] })
    sessionsCreate.mockResolvedValue({ url: 'https://checkout/z' })
    await POST(
      makeReq({ email: 'a@b.com', name: 'A' }, { 'x-client': 'mobile' }),
    )
    const args = sessionsCreate.mock.calls[0][0]
    expect(args.success_url).toMatch(/UpdatePassword\?mobile=true/)
  })

  // Regression: NEXT_PUBLIC_BASE_URL_PROD was stored as "app.notedoctor.ai/",
  // so `https://${it}` + "/auth/..." produced a doubled slash in the URL Stripe
  // redirects the buyer to after paying.
  it('builds redirect URLs with no doubled slash when the origin has a trailing slash', async () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://example.com/'
    customersList.mockResolvedValue({ data: [{ id: 'cus_1' }] })
    sessionsCreate.mockResolvedValue({ url: 'https://checkout/y' })
    await POST(makeReq({ email: 'a@b.com', name: 'A' }))
    const args = sessionsCreate.mock.calls[0][0]
    expect(args.success_url).toContain('https://example.com/auth/update-password')
    expect(args.success_url).not.toContain('example.com//')
    expect(args.cancel_url).not.toContain('example.com//')
  })

  // Regression: preview deployments run with NODE_ENV=production, so the old
  // ternary sent them to the production origin — a checkout begun on a preview
  // build returned the buyer to the live site with a real session_id.
  it('returns preview deployments to themselves, not to production', async () => {
    delete process.env.NEXT_PUBLIC_SITE_URL
    process.env.VERCEL_URL = 'feat-branch-abc123.vercel.app'
    customersList.mockResolvedValue({ data: [{ id: 'cus_1' }] })
    sessionsCreate.mockResolvedValue({ url: 'https://checkout/p' })
    await POST(makeReq({ email: 'a@b.com', name: 'A' }))
    const args = sessionsCreate.mock.calls[0][0]
    expect(args.success_url).toContain('https://feat-branch-abc123.vercel.app/')
    expect(args.cancel_url).toContain('https://feat-branch-abc123.vercel.app/')
  })

  it('returns 500 when stripe omits checkout url', async () => {
    customersList.mockResolvedValue({ data: [{ id: 'cus_1' }] })
    sessionsCreate.mockResolvedValue({ url: null })
    const r = await POST(makeReq({ email: 'a@b.com', name: 'A' }))
    expect(r.status).toBe(500)
  })

  // A checkout never attaches to an existing account, so paying with an
  // email that has one would leave the buyer charged with nothing to sign in
  // to. Refuse before any Stripe object is created.
  it('refuses an email that already has an account, before payment', async () => {
    emailHasAccount.mockResolvedValue(true)
    const r = await POST(makeReq({ email: 'taken@b.com', name: 'A' }))
    expect(r.status).toBe(409)
    expect(await r.json()).toEqual({
      error: expect.stringMatching(/already exists/),
      code: 'account_exists',
      redirect: '/auth/login',
    })
    expect(emailHasAccount).toHaveBeenCalledWith({ tag: 'admin' }, 'taken@b.com')
    expect(customersCreate).not.toHaveBeenCalled()
    expect(sessionsCreate).not.toHaveBeenCalled()
  })

  it('returns 500 without creating anything when the account lookup fails', async () => {
    emailHasAccount.mockRejectedValue(new Error('auth down'))
    const r = await POST(makeReq({ email: 'a@b.com', name: 'A' }))
    expect(r.status).toBe(500)
    expect(customersCreate).not.toHaveBeenCalled()
    expect(sessionsCreate).not.toHaveBeenCalled()
  })

  it('marks the customer as created by the signup checkout', async () => {
    sessionsCreate.mockResolvedValue({ url: 'https://checkout/m' })
    await POST(makeReq({ email: 'a@b.com', name: 'A' }))
    expect(customersCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({ signup_checkout: 'true' }),
      }),
    )
  })
})
