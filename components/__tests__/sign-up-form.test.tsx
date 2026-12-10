jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href }: any) => <a href={href}>{children}</a>,
}))

// Stub the SubscribeButton because it uses window.location & isn't the focus here.
jest.mock('../ui/SubscribeButton', () => ({
  SubscribeButton: ({ disabled, plan }: any) => (
    <button disabled={disabled} aria-label={plan === 'free' ? 'Start free' : 'Subscribe'}>
      {plan === 'free' ? 'Start free' : 'Subscribe'}
    </button>
  ),
}))

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SignUpForm } from '../sign-up-form'

describe('SignUpForm', () => {
  it('renders required fields and link to login', () => {
    render(<SignUpForm />)
    expect(screen.getByLabelText(/Display Name/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Email/i)).toBeInTheDocument()
    expect(screen.getByText('Sign in')).toHaveAttribute('href', '/auth/login')
  })

  it('offers both the paid and the free plan', () => {
    render(<SignUpForm />)
    expect(screen.getByLabelText('Subscribe')).toBeInTheDocument()
    expect(screen.getByLabelText('Start free')).toBeInTheDocument()
    expect(screen.getByText(/No card required/i)).toBeInTheDocument()
  })

  it('both plans are disabled until email is entered', async () => {
    const user = userEvent.setup()
    render(<SignUpForm />)
    expect(screen.getByLabelText('Subscribe')).toBeDisabled()
    expect(screen.getByLabelText('Start free')).toBeDisabled()
    await user.type(screen.getByLabelText(/Email/i), 'a@b.com')
    expect(screen.getByLabelText('Subscribe')).not.toBeDisabled()
    expect(screen.getByLabelText('Start free')).not.toBeDisabled()
  })
})
