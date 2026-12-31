/**
 * @jest-environment node
 */

const constructEvent = jest.fn()
const subsRetrieve = jest.fn()
const customersRetrieve = jest.fn()
const checkoutSessionsList = jest.fn()

jest.mock('@/lib/stripe', () => ({
  getStripe: () => ({
    webhooks: { constructEvent: (...a: any[]) => constructEvent(...a) },
    subscriptions: { retrieve: (...a: any[]) => subsRetrieve(...a) },
    customers: { retrieve: (...a: any[]) => customersRetrieve(...a) },
    checkout: { sessions: { list: (...a: any[]) => checkoutSessionsList(...a) } },
  }),
}))

const fromMock = jest.fn()
const adminCreateUser = jest.fn()
const adminListUsers = jest.fn()
const adminGetUserById = jest.fn()
jest.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: {
    from: (...a: any[]) => fromMock(...a),
    auth: {
      admin: {
        createUser: (...a: any[]) => adminCreateUser(...a),
        listUsers: (...a: any[]) => adminListUsers(...a),
        getUserById: (...a: any[]) => adminGetUserById(...a),
      },
    },
  },
}))

import { POST } from '../route'

function makeReq(body: string, sig = 'sig') {
  return {
    text: async () => body,
    headers: { get: (k: string) => (k === 'stripe-signature' ? sig : null) },
  } as unknown as Request
}

beforeEach(() => {
  jest.clearAllMocks()
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec'
  // Default: no pre-existing auth user, so the create path is exercised.
  adminListUsers.mockResolvedValue({ data: { users: [] }, error: null })
  // Default: the subscription did not come from Checkout.
  checkoutSessionsList.mockResolvedValue({ data: [] })
})

describe('stripe webhook POST', () => {
  it('returns 400 on invalid signature', async () => {
    constructEvent.mockImplementation(() => {
      throw new Error('bad sig')
    })
    const r = await POST(makeReq('{}'))
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({ error: 'Invalid signature' })
  })

  it('handles checkout.session.completed by creating user when none exists', async () => {
    constructEvent.mockReturnValue({
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_1',
          customer: 'cus_1',
          subscription: 'sub_1',
          customer_details: { email: 'a@b.com' },
        },
      },
    })
    subsRetrieve.mockResolvedValue({
      id: 'sub_1',
      status: 'active',
      items: {
        data: [
          {
            id: 'si_lic',
            price: { recurring: { usage_type: 'licensed' } },
          },
          {
            id: 'si_met',
            price: { recurring: { usage_type: 'metered' } },
          },
        ],
      },
      current_period_start: 1700000000,
      current_period_end: 1702000000,
    })
    customersRetrieve.mockResolvedValue({ metadata: { terms_accepted: 'true' } })

    const profilesSelectMaybe = jest.fn().mockResolvedValue({ data: null })
    const profilesEqSelect = jest.fn(() => ({ maybeSingle: profilesSelectMaybe }))
    const profilesIlike = jest.fn(() => ({
      limit: jest.fn().mockResolvedValue({ data: [], error: null }),
    }))
    const profilesSelect = jest.fn(() => ({
      eq: profilesEqSelect,
      ilike: profilesIlike,
    }))
    const profilesUpsert = jest.fn().mockResolvedValue({ error: null })
    const subsUpsert = jest.fn().mockResolvedValue({ error: null })

    fromMock.mockImplementation((tbl: string) => {
      if (tbl === 'profiles') {
        return { select: profilesSelect, upsert: profilesUpsert }
      }
      if (tbl === 'subscriptions') {
        return { upsert: subsUpsert }
      }
      throw new Error('unknown table ' + tbl)
    })
    adminCreateUser.mockResolvedValue({
      data: { user: { id: 'new-user' } },
      error: null,
    })

    const r = await POST(makeReq('{}'))
    expect(r.status).toBe(200)
    // Tagged with the creating session: setup-password only sets a password
    // on an account carrying the tag for the session it is shown.
    expect(adminCreateUser).toHaveBeenCalledWith({
      email: 'a@b.com',
      email_confirm: true,
      app_metadata: { stripe_checkout_session_id: 'cs_1' },
    })
    expect(profilesUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'new-user',
        stripe_customer_id: 'cus_1',
        is_active: true,
        term_of_agreement: true,
      }),
      { onConflict: 'id' },
    )
    expect(subsUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        stripe_subscription_id: 'sub_1',
        subscription_item_id: 'si_lic',
        metered_item_id: 'si_met',
        status: 'active',
      }),
      { onConflict: 'stripe_subscription_id' },
    )
  })

  // In-app upgrades (lib/billing/upgradeCheckout) carry the user id, so a
  // free user's subscription links to them without any email guessing.
  describe('in-app upgrade: client_reference_id', () => {
    const arrange = (clientRef: string) => {
      constructEvent.mockReturnValue({
        type: 'checkout.session.completed',
        data: {
          object: {
            customer: 'cus_up',
            subscription: 'sub_up',
            client_reference_id: clientRef,
            customer_details: { email: 'free@user.co' },
          },
        },
      })
      subsRetrieve.mockResolvedValue({
        id: 'sub_up',
        status: 'active',
        metadata: { user_id: clientRef },
        items: { data: [{ id: 'si_met', price: { recurring: { usage_type: 'metered' } } }] },
        current_period_start: 1700000000,
        current_period_end: 1702000000,
      })
      customersRetrieve.mockResolvedValue({ metadata: {} })
      const maybe = jest.fn().mockResolvedValue({ data: null })
      const profilesSelect = jest.fn(() => ({
        eq: () => ({ maybeSingle: maybe }),
        // findProfileIdByEmail: select().ilike().limit()
        ilike: () => ({
          limit: jest.fn().mockResolvedValue({ data: [], error: null }),
        }),
      }))
      const profilesUpsert = jest.fn().mockResolvedValue({ error: null })
      const subsUpsert = jest.fn().mockResolvedValue({ error: null })
      fromMock.mockImplementation((tbl: string) =>
        tbl === 'profiles' ? { select: profilesSelect, upsert: profilesUpsert } : { upsert: subsUpsert },
      )
      adminCreateUser.mockResolvedValue({ data: { user: { id: 'minted' } }, error: null })
      return { profilesSelect, subsUpsert }
    }

    it('links the subscription to the named user, with no lookup and no new user', async () => {
      const { profilesSelect, subsUpsert } = arrange('u-free')
      adminGetUserById.mockResolvedValue({ data: { user: { id: 'u-free' } }, error: null })

      expect((await POST(makeReq('{}'))).status).toBe(200)
      expect(adminGetUserById).toHaveBeenCalledWith('u-free')
      expect(profilesSelect).not.toHaveBeenCalled()
      expect(adminCreateUser).not.toHaveBeenCalled()
      expect(subsUpsert).toHaveBeenCalledWith(
        expect.objectContaining({ user_id: 'u-free', stripe_subscription_id: 'sub_up' }),
        { onConflict: 'stripe_subscription_id' },
      )
    })

    it('ignores an id that names no user and falls back to the usual resolution', async () => {
      const { profilesSelect } = arrange('ghost')
      adminGetUserById.mockResolvedValue({ data: { user: null }, error: { message: 'not found' } })

      expect((await POST(makeReq('{}'))).status).toBe(200)
      expect(profilesSelect).toHaveBeenCalled()
    })
  })

  // Regression: a Dashboard-created / invoice-billed subscription emits no
  // checkout.session.completed. Before this branch existed, such a customer
  // was charged but never provisioned — .updated only UPDATEs a row keyed on
  // stripe_subscription_id, which matched nothing.
  it('provisions a subscription created outside Checkout', async () => {
    constructEvent.mockReturnValue({
      type: 'customer.subscription.created',
      data: { object: { id: 'sub_dash', customer: 'cus_dash' } },
    })
    subsRetrieve.mockResolvedValue({
      id: 'sub_dash',
      status: 'active',
      items: {
        data: [
          { id: 'si_lic', price: { recurring: { usage_type: 'licensed' } } },
          { id: 'si_met', price: { recurring: { usage_type: 'metered' } } },
        ],
      },
      current_period_start: 1700000000,
      current_period_end: 1702000000,
    })
    customersRetrieve.mockResolvedValue({ email: 'dash@b.com', metadata: {} })

    // No profiles row, but the auth user already exists — the common shape
    // for someone who signed up before being subscribed manually.
    const profilesSelectMaybe = jest.fn().mockResolvedValue({ data: null })
    const profilesSelect = jest.fn(() => ({
      eq: jest.fn(() => ({ maybeSingle: profilesSelectMaybe })),
      ilike: jest.fn(() => ({
        limit: jest.fn().mockResolvedValue({ data: [], error: null }),
      })),
    }))
    const profilesUpsert = jest.fn().mockResolvedValue({ error: null })
    const subsUpsert = jest.fn().mockResolvedValue({ error: null })
    fromMock.mockImplementation((tbl: string) => {
      if (tbl === 'profiles') return { select: profilesSelect, upsert: profilesUpsert }
      if (tbl === 'subscriptions') return { upsert: subsUpsert }
      throw new Error('unknown table ' + tbl)
    })
    adminListUsers.mockResolvedValue({
      data: { users: [{ id: 'existing-user', email: 'dash@b.com' }] },
      error: null,
    })

    const r = await POST(makeReq('{}'))
    expect(r.status).toBe(200)
    // Reused the existing auth user rather than trying to create a duplicate.
    expect(adminCreateUser).not.toHaveBeenCalled()
    expect(subsUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'existing-user',
        stripe_customer_id: 'cus_dash',
        stripe_subscription_id: 'sub_dash',
        subscription_item_id: 'si_lic',
        metered_item_id: 'si_met',
        status: 'active',
      }),
      { onConflict: 'stripe_subscription_id' },
    )
  })

  // The customer's email is whatever the buyer typed into Checkout. Matched
  // as a LIKE pattern, `j_hn@b.com` found john@b.com's profile and wrote this
  // buyer's Stripe customer and subscription onto john's account.
  it('does not treat _ in the customer email as a wildcard', async () => {
    constructEvent.mockReturnValue({
      type: 'customer.subscription.created',
      data: { object: { id: 'sub_w', customer: 'cus_w' } },
    })
    subsRetrieve.mockResolvedValue({
      id: 'sub_w',
      status: 'active',
      items: {
        data: [{ id: 'si_lic', price: { recurring: { usage_type: 'licensed' } } }],
      },
    })
    customersRetrieve.mockResolvedValue({ email: 'j_hn@b.com', metadata: {} })

    const ilike = jest.fn(() => ({
      // What Postgres would return for the unescaped pattern.
      limit: jest
        .fn()
        .mockResolvedValue({ data: [{ id: 'victim', email: 'john@b.com' }], error: null }),
    }))
    const profilesUpsert = jest.fn().mockResolvedValue({ error: null })
    const subsUpsert = jest.fn().mockResolvedValue({ error: null })
    fromMock.mockImplementation((tbl: string) => {
      if (tbl === 'profiles') {
        return {
          select: jest.fn(() => ({
            eq: jest.fn(() => ({ maybeSingle: jest.fn().mockResolvedValue({ data: null }) })),
            ilike,
          })),
          upsert: profilesUpsert,
        }
      }
      if (tbl === 'subscriptions') return { upsert: subsUpsert }
      throw new Error('unknown table ' + tbl)
    })
    adminListUsers.mockResolvedValue({
      data: { users: [{ id: 'victim', email: 'john@b.com' }] },
      error: null,
    })
    adminCreateUser.mockResolvedValue({ data: { user: { id: 'buyer' } }, error: null })

    const r = await POST(makeReq('{}'))
    expect(r.status).toBe(200)
    expect(ilike).toHaveBeenCalledWith('email', 'j\\_hn@b.com')
    expect(adminCreateUser).toHaveBeenCalledWith({ email: 'j_hn@b.com', email_confirm: true })
    expect(profilesUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'buyer', stripe_customer_id: 'cus_w' }),
      { onConflict: 'id' },
    )
    expect(profilesUpsert).not.toHaveBeenCalledWith(
      expect.objectContaining({ id: 'victim' }),
      expect.anything(),
    )
    expect(subsUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 'buyer' }),
      expect.anything(),
    )
  })

  describe('finding an existing auth user with no profile row', () => {
    function setupDashboardSub() {
      constructEvent.mockReturnValue({
        type: 'customer.subscription.created',
        data: { object: { id: 'sub_far', customer: 'cus_far' } },
      })
      subsRetrieve.mockResolvedValue({
        id: 'sub_far',
        status: 'active',
        items: {
          data: [{ id: 'si_lic', price: { recurring: { usage_type: 'licensed' } } }],
        },
      })
      customersRetrieve.mockResolvedValue({ email: 'Far@B.com', metadata: {} })
      const subsUpsert = jest.fn().mockResolvedValue({ error: null })
      fromMock.mockImplementation((tbl: string) => {
        if (tbl === 'profiles') {
          return {
            select: jest.fn(() => ({
              eq: jest.fn(() => ({ maybeSingle: jest.fn().mockResolvedValue({ data: null }) })),
              ilike: jest.fn(() => ({
                limit: jest.fn().mockResolvedValue({ data: [], error: null }),
              })),
            })),
            upsert: jest.fn().mockResolvedValue({ error: null }),
          }
        }
        if (tbl === 'subscriptions') return { upsert: subsUpsert }
        throw new Error('unknown table ' + tbl)
      })
      return { subsUpsert }
    }

    // The scan used to stop after 10 pages of 200. A user past that point
    // fell through to createUser(), which fails "already registered" on
    // every retry, so the subscription was never provisioned.
    it('finds a user beyond the first 2000', async () => {
      const { subsUpsert } = setupDashboardSub()
      // 2400 other users, then the one we want, served honouring perPage.
      const all = [
        ...Array.from({ length: 2400 }, (_, i) => ({ id: `u${i}`, email: `user${i}@b.com` })),
        { id: 'far-user', email: 'far@b.com' },
      ]
      adminListUsers.mockImplementation(
        async ({ page, perPage }: { page: number; perPage: number }) => ({
          data: { users: all.slice((page - 1) * perPage, page * perPage) },
          error: null,
        }),
      )

      const r = await POST(makeReq('{}'))
      expect(r.status).toBe(200)
      expect(adminListUsers).toHaveBeenCalledTimes(3)
      expect(adminListUsers).toHaveBeenLastCalledWith({ page: 3, perPage: 1000 })
      expect(adminCreateUser).not.toHaveBeenCalled()
      expect(subsUpsert).toHaveBeenCalledWith(
        expect.objectContaining({ user_id: 'far-user', stripe_subscription_id: 'sub_far' }),
        { onConflict: 'stripe_subscription_id' },
      )
    })

    it('returns 500 instead of creating a user when listUsers fails', async () => {
      setupDashboardSub()
      adminListUsers.mockResolvedValue({ data: null, error: new Error('auth down') })

      const r = await POST(makeReq('{}'))
      expect(r.status).toBe(500)
      expect(adminCreateUser).not.toHaveBeenCalled()
    })
  })

  // The email on a signup checkout is whatever the buyer typed, and Stripe
  // does not verify it. Matching on it let anyone attach a subscription to
  // someone else's account and overwrite that account's Stripe ids.
  describe('a signup checkout never links to an account by email', () => {
    function setup({
      type = 'checkout.session.completed',
      customerMetadata = { terms_accepted: 'true' } as Record<string, string>,
    } = {}) {
      constructEvent.mockReturnValue(
        type === 'checkout.session.completed'
          ? {
              type,
              data: {
                object: {
                  id: 'cs_1',
                  customer: 'cus_buyer',
                  subscription: 'sub_buyer',
                  customer_details: { email: 'taken@b.com' },
                },
              },
            }
          : { type, data: { object: { id: 'sub_buyer', customer: 'cus_buyer' } } },
      )
      subsRetrieve.mockResolvedValue({
        id: 'sub_buyer',
        status: 'active',
        items: {
          data: [{ id: 'si_lic', price: { recurring: { usage_type: 'licensed' } } }],
        },
      })
      customersRetrieve.mockResolvedValue({
        email: 'taken@b.com',
        metadata: customerMetadata,
      })
      const ilike = jest.fn(() => ({
        limit: jest
          .fn()
          .mockResolvedValue({ data: [{ id: 'victim', email: 'taken@b.com' }], error: null }),
      }))
      const profilesUpsert = jest.fn().mockResolvedValue({ error: null })
      const subsUpsert = jest.fn().mockResolvedValue({ error: null })
      fromMock.mockImplementation((tbl: string) => {
        if (tbl === 'profiles') {
          return {
            select: jest.fn(() => ({
              eq: jest.fn(() => ({ maybeSingle: jest.fn().mockResolvedValue({ data: null }) })),
              ilike,
            })),
            upsert: profilesUpsert,
          }
        }
        if (tbl === 'subscriptions') return { upsert: subsUpsert }
        throw new Error('unknown table ' + tbl)
      })
      adminCreateUser.mockResolvedValue({ data: { user: { id: 'buyer' } }, error: null })
      return { ilike, profilesUpsert, subsUpsert }
    }

    let errorSpy: jest.SpyInstance
    beforeEach(() => {
      errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    })
    afterEach(() => errorSpy.mockRestore())

    it('does not look the profile up by email', async () => {
      const { ilike, profilesUpsert } = setup()
      const r = await POST(makeReq('{}'))
      expect(r.status).toBe(200)
      expect(ilike).not.toHaveBeenCalled()
      expect(profilesUpsert).not.toHaveBeenCalledWith(
        expect.objectContaining({ id: 'victim' }),
        expect.anything(),
      )
      expect(profilesUpsert).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'buyer', stripe_customer_id: 'cus_buyer' }),
        { onConflict: 'id' },
      )
    })

    it('leaves an existing account alone and does not retry', async () => {
      const { profilesUpsert, subsUpsert } = setup()
      adminListUsers.mockResolvedValue({
        data: { users: [{ id: 'victim', email: 'Taken@b.com', app_metadata: {} }] },
        error: null,
      })
      const r = await POST(makeReq('{}'))
      // 200: createUser() could never succeed, so a retry would only loop.
      expect(r.status).toBe(200)
      expect(adminCreateUser).not.toHaveBeenCalled()
      expect(profilesUpsert).not.toHaveBeenCalled()
      expect(subsUpsert).not.toHaveBeenCalled()
      // Logged for a manual refund, by id only.
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringMatching(/already has an account/),
        { stripeCustomerId: 'cus_buyer', subscriptionId: 'sub_buyer', checkoutSessionId: 'cs_1' },
      )
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('taken@b.com')
    })

    // Stripe sends checkout.session.completed and subscription.created in
    // either order; the second must use the user the first just created.
    it('uses the account this same checkout created', async () => {
      const { subsUpsert } = setup()
      adminListUsers.mockResolvedValue({
        data: {
          users: [
            {
              id: 'just-created',
              email: 'taken@b.com',
              app_metadata: { stripe_checkout_session_id: 'cs_1' },
            },
          ],
        },
        error: null,
      })
      const r = await POST(makeReq('{}'))
      expect(r.status).toBe(200)
      expect(adminCreateUser).not.toHaveBeenCalled()
      expect(subsUpsert).toHaveBeenCalledWith(
        expect.objectContaining({ user_id: 'just-created' }),
        { onConflict: 'stripe_subscription_id' },
      )
      expect(errorSpy).not.toHaveBeenCalled()
    })

    // subscription.created that cannot find its Checkout Session still
    // knows it came from signup, from the customer's metadata.
    it('recognises a signup customer when the session lookup finds nothing', async () => {
      const { ilike, subsUpsert } = setup({
        type: 'customer.subscription.created',
        customerMetadata: { signup_checkout: 'true', terms_accepted: 'true' },
      })
      adminListUsers.mockResolvedValue({
        data: { users: [{ id: 'victim', email: 'taken@b.com', app_metadata: {} }] },
        error: null,
      })
      const r = await POST(makeReq('{}'))
      expect(r.status).toBe(200)
      expect(ilike).not.toHaveBeenCalled()
      expect(adminCreateUser).not.toHaveBeenCalled()
      expect(subsUpsert).not.toHaveBeenCalled()
    })

    it('still links a Dashboard subscription by email', async () => {
      const { ilike, subsUpsert } = setup({
        type: 'customer.subscription.created',
        customerMetadata: {},
      })
      const r = await POST(makeReq('{}'))
      expect(r.status).toBe(200)
      expect(ilike).toHaveBeenCalled()
      expect(adminCreateUser).not.toHaveBeenCalled()
      expect(subsUpsert).toHaveBeenCalledWith(
        expect.objectContaining({ user_id: 'victim' }),
        { onConflict: 'stripe_subscription_id' },
      )
    })
  })

  describe('customer.subscription.created creating the user', () => {
    function setupNewUser() {
      constructEvent.mockReturnValue({
        type: 'customer.subscription.created',
        data: { object: { id: 'sub_1', customer: 'cus_1' } },
      })
      subsRetrieve.mockResolvedValue({
        id: 'sub_1',
        status: 'active',
        items: {
          data: [{ id: 'si_lic', price: { recurring: { usage_type: 'licensed' } } }],
        },
      })
      customersRetrieve.mockResolvedValue({ email: 'new@b.com', metadata: {} })
      const maybe = jest.fn().mockResolvedValue({ data: null })
      const profilesSelect = jest.fn(() => ({
        eq: jest.fn(() => ({ maybeSingle: maybe })),
        ilike: jest.fn(() => ({
          limit: jest.fn().mockResolvedValue({ data: [], error: null }),
        })),
      }))
      fromMock.mockImplementation((tbl: string) => {
        if (tbl === 'profiles') {
          return { select: profilesSelect, upsert: jest.fn().mockResolvedValue({ error: null }) }
        }
        if (tbl === 'subscriptions') return { upsert: jest.fn().mockResolvedValue({ error: null }) }
        throw new Error('unknown table ' + tbl)
      })
      adminCreateUser.mockResolvedValue({ data: { user: { id: 'new-user' } }, error: null })
    }

    // Race: a Checkout subscription emits this event too, often before
    // checkout.session.completed. Whichever creates the user must tag it,
    // or setup-password refuses the genuine buyer.
    it('tags the user with the checkout session when it arrives first', async () => {
      setupNewUser()
      checkoutSessionsList.mockResolvedValue({ data: [{ id: 'cs_race' }] })

      const r = await POST(makeReq('{}'))
      expect(r.status).toBe(200)
      expect(checkoutSessionsList).toHaveBeenCalledWith({ subscription: 'sub_1', limit: 1 })
      expect(adminCreateUser).toHaveBeenCalledWith({
        email: 'new@b.com',
        email_confirm: true,
        app_metadata: { stripe_checkout_session_id: 'cs_race' },
      })
    })

    it('creates an untagged user for a subscription made outside Checkout', async () => {
      setupNewUser()

      const r = await POST(makeReq('{}'))
      expect(r.status).toBe(200)
      expect(adminCreateUser).toHaveBeenCalledWith({
        email: 'new@b.com',
        email_confirm: true,
      })
    })
  })

  it('skips work when checkout session lacks customer or subscription', async () => {
    constructEvent.mockReturnValue({
      type: 'checkout.session.completed',
      data: { object: { customer: null, subscription: null } },
    })
    const r = await POST(makeReq('{}'))
    expect(r.status).toBe(200)
    expect(subsRetrieve).not.toHaveBeenCalled()
  })

  it('handles customer.subscription.deleted by deactivating profile', async () => {
    constructEvent.mockReturnValue({
      type: 'customer.subscription.deleted',
      data: {
        object: {
          id: 'sub_1',
          status: 'canceled',
          items: { data: [] },
        },
      },
    })
    const subsUpdateEq = jest.fn().mockResolvedValue({ error: null })
    const subsUpdate = jest.fn(() => ({ eq: subsUpdateEq }))
    const profilesUpdateEq = jest.fn().mockResolvedValue({ error: null })
    const profilesUpdate = jest.fn(() => ({ eq: profilesUpdateEq }))
    fromMock.mockImplementation((tbl: string) => {
      if (tbl === 'subscriptions') return { update: subsUpdate }
      if (tbl === 'profiles') return { update: profilesUpdate }
      throw new Error()
    })

    const r = await POST(makeReq('{}'))
    expect(r.status).toBe(200)
    expect(subsUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'canceled' }),
    )
    expect(profilesUpdate).toHaveBeenCalledWith({ is_active: false })
  })

  it('handles invoice.payment_failed by setting past_due', async () => {
    constructEvent.mockReturnValue({
      type: 'invoice.payment_failed',
      data: { object: { subscription: 'sub_x' } },
    })
    const eq = jest.fn().mockResolvedValue({ error: null })
    const update = jest.fn(() => ({ eq }))
    fromMock.mockImplementation(() => ({ update }))
    const r = await POST(makeReq('{}'))
    expect(r.status).toBe(200)
    expect(update).toHaveBeenCalledWith({ status: 'past_due' })
    expect(eq).toHaveBeenCalledWith('stripe_subscription_id', 'sub_x')
  })

  it('returns 500 when handler throws', async () => {
    constructEvent.mockReturnValue({
      type: 'customer.subscription.updated',
      data: { object: { id: 'sub_1', status: 'active', items: { data: [] } } },
    })
    fromMock.mockImplementation(() => {
      throw new Error('db down')
    })
    const r = await POST(makeReq('{}'))
    expect(r.status).toBe(500)
  })
})
