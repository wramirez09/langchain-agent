'use client';

import { cn } from '@/utils/cn'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Link from 'next/link'
import { useState } from 'react'
import { SubscribeButton } from './ui/SubscribeButton';

/**
 * Collects name + email, then hands off to `/auth/accept-terms` with the plan
 * the user picked:
 * - "Start free": no card. Terms → an email link → set a password.
 * - "Subscribe": terms → Stripe Checkout → set a password (unchanged).
 *
 * The password is set at the end of either flow, never here. (An unused
 * `supabase.auth.signUp` handler used to live here; it was never reachable
 * because the form renders no password field.)
 */
export function SignUpForm({ className, ...props }: React.ComponentPropsWithoutRef<'div'>) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')

  return (
    <div className={cn('relative space-y-6', className)} {...props}>
      {/* Enter in a field must not submit anywhere; the buttons navigate. */}
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name" className="text-sm font-medium">
              Display Name
            </Label>
            <Input
              id="name"
              type="text"
              placeholder="Michael Jordan"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="email" className="text-sm font-medium">
              Email
            </Label>
            <Input
              id="email"
              type="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <SubscribeButton
            name={name}
            email={email}
            plan="paid"
            disabled={!email}
          />
          <SubscribeButton
            name={name}
            email={email}
            plan="free"
            disabled={!email}
          />
          <p className="text-center text-xs text-muted-foreground">
            The free plan includes a limited number of screenings each month.
            No card required.
          </p>
        </div>
      </form>
      <div className="text-center text-sm text-dark dark:text-muted-foreground">
        Already have an account?{' '}
        <Link
          href="/auth/login"
          className="font-medium text-blue-600 dark:text-accent-foreground hover:underline"
        >
          Sign in
        </Link>
      </div>
    </div>
  )
}
