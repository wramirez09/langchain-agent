/**
 * @jest-environment node
 */

const listUsers = jest.fn()
const updateUserById = jest.fn()
const upsert = jest.fn()
const fromMock = jest.fn((..._a: any[]) => ({ upsert }))

jest.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: {
    auth: {
      admin: {
        listUsers: (...a: any[]) => listUsers(...a),
        updateUserById: (...a: any[]) => updateUserById(...a),
      },
    },
    from: (...a: any[]) => fromMock(...a),
  },
}))

const signInWithPassword = jest.fn()
jest.mock('@/app/utils/server', () => ({
  createClient: jest.fn().mockResolvedValue({
    auth: { signInWithPassword: (...a: any[]) => signInWithPassword(...a) },
  }),
}))

const retrieve = jest.fn()
jest.mock('@/lib/stripe', () => ({
  getStripe: () => ({ checkout: { sessions: { retrieve: (...a: any[]) => retrieve(...a) } } }),
}))

import { POST } from '../route'

function makeReq(body: any) {
  return { json: async () => body } as unknown as Request
}

// A valid Stripe checkout session that proves purchase for the given email.
function paidSession(email: string) {
  return { payment_status: 'paid', status: 'complete', customer_details: { email } }
}

// An auth user the webhook just created for checkout session `sessionId`,
// never signed in to.
function checkoutUser(id: string, email: string, sessionId: string, extra: any = {}) {
  return {
    id,
    email,
    app_metadata: { stripe_checkout_session_id: sessionId },
    created_at: new Date().toISOString(),
    last_sign_in_at: null,
    ...extra,
  }
}

function onePage(users: any[]) {
  listUsers.mockResolvedValue({ data: { users }, error: null })
}

function succeedDownstream() {
  updateUserById.mockResolvedValue({ error: null })
  upsert.mockResolvedValue({ error: null })
  signInWithPassword.mockResolvedValue({ error: null })
}

beforeEach(() => jest.clearAllMocks())

describe('setup-password POST', () => {
  it('returns 400 when email or password missing', async () => {
    const r = await POST(makeReq({}))
    expect(r.status).toBe(400)
  })

  it('returns 400 when session_id is missing (no proof of purchase)', async () => {
    const r = await POST(makeReq({ email: 'a@b', password: 'pw' }))
    expect(r.status).toBe(400)
    expect(retrieve).not.toHaveBeenCalled()
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it('returns 403 when the checkout session is not paid', async () => {
    retrieve.mockResolvedValue({ payment_status: 'unpaid', status: 'open', customer_details: { email: 'a@b' } })
    const r = await POST(makeReq({ email: 'a@b', password: 'pw', session_id: 'cs_1' }))
    expect(r.status).toBe(403)
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it('returns 403 when the session email does not match', async () => {
    retrieve.mockResolvedValue(paidSession('someone@else.com'))
    const r = await POST(makeReq({ email: 'a@b', password: 'pw', session_id: 'cs_1' }))
    expect(r.status).toBe(403)
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it('returns 403 when the session cannot be retrieved', async () => {
    retrieve.mockRejectedValue(new Error('No such session'))
    const r = await POST(makeReq({ email: 'a@b', password: 'pw', session_id: 'cs_bad' }))
    expect(r.status).toBe(403)
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it('returns 404 when user is not in supabase yet', async () => {
    retrieve.mockResolvedValue(paidSession('a@b'))
    onePage([])
    const r = await POST(makeReq({ email: 'a@b', password: 'pw', session_id: 'cs_1' }))
    expect(r.status).toBe(404)
  })

  it('sets the password on the account this checkout created, consumes the tag, signs in', async () => {
    retrieve.mockResolvedValue(paidSession('a@b'))
    onePage([checkoutUser('u1', 'a@b', 'cs_1')])
    succeedDownstream()

    const r = await POST(makeReq({ email: 'a@b', password: 'pw', session_id: 'cs_1' }))
    expect(r.status).toBe(200)
    expect(updateUserById).toHaveBeenCalledWith('u1', {
      password: 'pw',
      email_confirm: true,
      app_metadata: { stripe_checkout_session_id: null },
    })
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'u1', email: 'a@b', is_active: true }),
    )
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'a@b', password: 'pw' })
  })

  // The takeover: Stripe never verifies the email a buyer types, so a paid
  // session whose email matches proves nothing about who owns the account.
  describe('account that existed before the checkout', () => {
    it('refuses with 409 and never touches the password', async () => {
      retrieve.mockResolvedValue(paidSession('victim@x.com'))
      onePage([{ id: 'victim', email: 'victim@x.com', app_metadata: { provider: 'email' } }])

      const r = await POST(
        makeReq({ email: 'victim@x.com', password: 'attacker-pw', session_id: 'cs_attacker' }),
      )
      expect(r.status).toBe(409)
      const body = await r.json()
      expect(body.code).toBe('account_exists')
      expect(body.redirect).toBe('/auth/login')
      expect(updateUserById).not.toHaveBeenCalled()
      expect(upsert).not.toHaveBeenCalled()
      expect(signInWithPassword).not.toHaveBeenCalled()
    })

    it('refuses an account with no app_metadata at all', async () => {
      retrieve.mockResolvedValue(paidSession('victim@x.com'))
      onePage([{ id: 'victim', email: 'victim@x.com' }])

      const r = await POST(
        makeReq({ email: 'victim@x.com', password: 'pw', session_id: 'cs_attacker' }),
      )
      expect(r.status).toBe(409)
      expect(updateUserById).not.toHaveBeenCalled()
    })

    it('refuses when the account was created by a different checkout', async () => {
      retrieve.mockResolvedValue(paidSession('a@b'))
      onePage([checkoutUser('u1', 'a@b', 'cs_original')])

      const r = await POST(makeReq({ email: 'a@b', password: 'pw', session_id: 'cs_other' }))
      expect(r.status).toBe(409)
      expect(updateUserById).not.toHaveBeenCalled()
    })

    // The tag outlives a buyer who set a password through forgot-password
    // instead; the leaked session_id link must not override it.
    it('refuses once someone has signed in to the account', async () => {
      retrieve.mockResolvedValue(paidSession('a@b'))
      onePage([checkoutUser('u1', 'a@b', 'cs_1', { last_sign_in_at: new Date().toISOString() })])

      const r = await POST(makeReq({ email: 'a@b', password: 'pw2', session_id: 'cs_1' }))
      expect(r.status).toBe(409)
      expect((await r.json()).code).toBe('account_exists')
      expect(updateUserById).not.toHaveBeenCalled()
    })

    it('refuses with 410 once the setup link is stale', async () => {
      retrieve.mockResolvedValue(paidSession('a@b'))
      const createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString()
      onePage([checkoutUser('u1', 'a@b', 'cs_1', { created_at: createdAt })])

      const r = await POST(makeReq({ email: 'a@b', password: 'pw', session_id: 'cs_1' }))
      expect(r.status).toBe(410)
      const body = await r.json()
      expect(body.code).toBe('setup_link_expired')
      expect(body.redirect).toBe('/auth/login')
      expect(updateUserById).not.toHaveBeenCalled()
    })

    it('refuses a replay once the tag has been consumed', async () => {
      retrieve.mockResolvedValue(paidSession('a@b'))
      onePage([{ id: 'u1', email: 'a@b', app_metadata: { stripe_checkout_session_id: null } }])

      const r = await POST(makeReq({ email: 'a@b', password: 'pw2', session_id: 'cs_1' }))
      expect(r.status).toBe(409)
      expect(updateUserById).not.toHaveBeenCalled()
    })
  })

  it('finds the user past the first page of listUsers', async () => {
    retrieve.mockResolvedValue(paidSession('late@x.com'))
    const filler = Array.from({ length: 1000 }, (_, i) => ({
      id: `f${i}`,
      email: `filler${i}@x.com`,
    }))
    listUsers
      .mockResolvedValueOnce({ data: { users: filler }, error: null })
      .mockResolvedValueOnce({
        data: { users: [checkoutUser('late', 'late@x.com', 'cs_1')] },
        error: null,
      })
    succeedDownstream()

    const r = await POST(makeReq({ email: 'late@x.com', password: 'pw', session_id: 'cs_1' }))
    expect(r.status).toBe(200)
    expect(listUsers).toHaveBeenNthCalledWith(1, { page: 1, perPage: 1000 })
    expect(listUsers).toHaveBeenNthCalledWith(2, { page: 2, perPage: 1000 })
    expect(updateUserById).toHaveBeenCalledWith('late', expect.objectContaining({ password: 'pw' }))
  })

  it('matches the auth user email case-insensitively', async () => {
    retrieve.mockResolvedValue(paidSession('a@b.com'))
    onePage([checkoutUser('u1', 'A@B.com', 'cs_1')])
    succeedDownstream()

    const r = await POST(makeReq({ email: 'a@b.com', password: 'pw', session_id: 'cs_1' }))
    expect(r.status).toBe(200)
    expect(updateUserById).toHaveBeenCalledWith('u1', expect.anything())
  })

  it('returns 500 when listUsers fails', async () => {
    retrieve.mockResolvedValue(paidSession('a@b'))
    listUsers.mockResolvedValue({ data: { users: [] }, error: { message: 'db down' } })
    const r = await POST(makeReq({ email: 'a@b', password: 'pw', session_id: 'cs_1' }))
    expect(r.status).toBe(500)
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it('returns 500 when sign-in fails', async () => {
    retrieve.mockResolvedValue(paidSession('a@b'))
    onePage([checkoutUser('u1', 'a@b', 'cs_1')])
    succeedDownstream()
    signInWithPassword.mockResolvedValue({ error: { message: 'no' } })
    const r = await POST(makeReq({ email: 'a@b', password: 'pw', session_id: 'cs_1' }))
    expect(r.status).toBe(500)
  })
})
