'use client';

import { useEffect, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { TermsAcceptanceForm } from '@/components/TermsAcceptanceForm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { LoaderCircle } from 'lucide-react';
import { toast } from 'sonner';

function AcceptTermsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  // "free" skips Stripe entirely; anything else is the paid checkout.
  const [plan, setPlan] = useState<'free' | 'paid'>('paid');
  const [emailSent, setEmailSent] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    const emailParam = searchParams.get('email');
    const nameParam = searchParams.get('name');
    // The stored plan belongs with the stored email/name: only fall back to it
    // on the same path, so a leftover from an abandoned free signup can't turn
    // a later link without `plan` into the free flow.
    const restoring = !emailParam || !nameParam;
    const planParam =
      searchParams.get('plan') ?? (restoring ? localStorage.getItem('signup_plan') : null);
    setPlan(planParam === 'free' ? 'free' : 'paid');
    if (planParam) localStorage.setItem('signup_plan', planParam === 'free' ? 'free' : 'paid');

    if (!emailParam || !nameParam) {
      const storedEmail = localStorage.getItem('signup_email');
      const storedName = localStorage.getItem('signup_name');

      if (storedEmail && storedName) {
        // Reads localStorage, unavailable during SSR, so this cannot be a
        // lazy state initializer.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setEmail(storedEmail);
        setName(storedName);
        setIsLoading(false);
      } else {
        router.push('/auth/sign-up');
      }
    } else {
      setEmail(emailParam);
      setName(nameParam);
      localStorage.setItem('signup_email', emailParam);
      localStorage.setItem('signup_name', nameParam);
      setIsLoading(false);
    }
  }, [searchParams, router]);

  const clearStoredSignup = () => {
    localStorage.removeItem('signup_email');
    localStorage.removeItem('signup_name');
    localStorage.removeItem('signup_plan');
  };

  // Free plan: no Stripe. The server sends a Supabase email link; clicking it
  // verifies the address and lands on the password form.
  const startFreeSignup = async () => {
    setSubmitError(null);
    try {
      const response = await fetch('/api/auth/free-signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, name, termsAccepted: true }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Could not start your free account.');
      }
      clearStoredSignup();
      setEmailSent(true);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not start your free account.';
      // The inline box sits above the documents, out of view from the button
      // the user just pressed; the toast is what they actually see.
      setSubmitError(message);
      toast.error(message);
    }
  };

  const handleAccepted = async () => {
    if (plan === 'free') return startFreeSignup();
    try {
      const response = await fetch('/api/stripe/create-checkout-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, name }),
      });

      if (!response.ok) {
        throw new Error('Failed to create checkout session');
      }

      const data = await response.json();
      if (!data.url) throw new Error('Failed to create checkout session');
      clearStoredSignup();
      window.location.href = data.url;
    } catch (error) {
      console.error('Error creating checkout session:', error);
      toast.error('Could not start checkout. Please try again.');
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <LoaderCircle className="animate-spin h-8 w-8 text-blue-600" />
      </div>
    );
  }

  if (emailSent) {
    return (
      <div className="h-screen bg-muted dark:bg-transparent overflow-y-auto">
        <div className="w-full max-w-xl mx-auto px-4 py-16">
          <Card>
            <CardHeader>
              <CardTitle className="text-2xl text-dark dark:text-foreground font-semibold">
                Check your email
              </CardTitle>
              <CardDescription className="text-dark dark:text-muted-foreground font-medium">
                We sent a link to {email}. Open it in this browser to verify your
                address and set a password.
              </CardDescription>
            </CardHeader>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen bg-muted dark:bg-transparent overflow-y-auto">
      <div className="w-full max-w-3xl mx-auto px-4 py-8 pb-24">
        <Card>
          <CardHeader>
            <CardTitle className="text-2xl text-dark dark:text-foreground font-semibold">
              Accept Terms & Privacy Policy
            </CardTitle>
            <CardDescription className="text-dark dark:text-muted-foreground font-medium">
              {plan === 'free'
                ? 'Before creating your free account, please review and accept our legal agreements'
                : 'Before proceeding to payment, please review and accept our legal agreements'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {submitError && (
              <div className="mb-4 rounded-md bg-destructive/5 p-4 text-sm text-destructive">
                {submitError}
              </div>
            )}
            <TermsAcceptanceForm
              email={email}
              name={name}
              plan={plan}
              onAccepted={handleAccepted}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function AcceptTermsPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center">
        <LoaderCircle className="animate-spin h-8 w-8 text-blue-600" />
      </div>
    }>
      <AcceptTermsContent />
    </Suspense>
  );
}
