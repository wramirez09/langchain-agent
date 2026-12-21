jest.mock('stripe', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation((key: string) => ({ key })),
}))

describe('getStripe', () => {
  const oldKey = process.env.STRIPE_SECRET_KEY

  afterEach(() => {
    process.env.STRIPE_SECRET_KEY = oldKey
    jest.resetModules()
  })

  it('throws when STRIPE_SECRET_KEY is missing', () => {
    process.env.STRIPE_SECRET_KEY = ''
    jest.isolateModules(() => {
      const { getStripe } = require('../stripe')
      expect(() => getStripe()).toThrow(/STRIPE_SECRET_KEY/)
    })
  })

  it('caches stripe instance across calls', () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test'
    let stripe: any
    jest.isolateModules(() => {
      const { getStripe } = require('../stripe')
      const a = getStripe()
      const b = getStripe()
      stripe = a
      expect(a).toBe(b)
    })
    expect(stripe).toBeTruthy()
  })
})
