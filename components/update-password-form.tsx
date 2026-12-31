"use client";

import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { createClient } from "@/utils/client";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";

// This page serves two distinct flows on the same URL:
//  - "recovery": a password reset. /auth/callback has already exchanged the
//    PKCE code, so a Supabase session exists and we update the password on it.
//    With `?welcome=1` it is instead the end of a free-plan signup (the email
//    link verified the address) and also writes the profile row.
//  - "setup": post-Stripe-checkout account setup. No session yet; we hand the
//    checkout session_id to the server, which verifies the paid session before
//    setting the password via admin.
type Mode = "loading" | "recovery" | "setup";

function UpdatePasswordFormCore() {
  const params = useSearchParams();
  const router = useRouter();
  const sessionId = params.get("session_id");
  // Set by /api/auth/free-signup's email link: a new free-plan account.
  const isWelcome = params.get("welcome") === "1";
  const [mode, setMode] = useState<Mode>("loading");
  const [email, setEmail] = useState((params.get("email") ?? "").toLowerCase());
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [accountExists, setAccountExists] = useState(false);
  const [loading, setLoading] = useState(false);

  // A live Supabase session means we arrived via the recovery callback; without
  // one we're in the checkout-setup flow and rely on the session_id instead.
  useEffect(() => {
    let active = true;
    const supabase = createClient();
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setMode(data.session ? "recovery" : "setup");
    });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setAccountExists(false);

    try {
      setLoading(true);

      if (mode === "recovery") {
        // The recovery session is already established; set the new password on it.
        const supabase = createClient();
        const { error: updateError } = await supabase.auth.updateUser({
          password,
        });
        if (updateError) throw new Error(updateError.message);
        if (isWelcome) {
          // Free-plan signup: the email link was the verification; now write
          // the profile (name + terms) the Stripe webhook writes for paid ones.
          const res = await fetch("/api/auth/complete-signup", { method: "POST" });
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(data.error || "Could not finish setting up your account.");
          }
        }
        router.push("/agents");
        return;
      }

      // Checkout-setup flow: the server verifies the Stripe session_id before
      // setting the password, so the account can only be claimed by whoever paid.
      if (!email) {
        setError("Email is missing from link — please retry the signup process.");
        return;
      }
      if (!sessionId) {
        setError("Missing checkout session. Please use the link from your email.");
        return;
      }

      const res = await fetch("/api/stripe/setup-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, session_id: sessionId }),
      });

      const data = await res.json();
      // The account predates this checkout, is already in use, or the link is
      // stale. The server will not set its password from a checkout link; the
      // owner signs in or resets it, which proves they control the inbox.
      if (
        data.code === "account_exists" ||
        data.code === "setup_link_expired"
      ) {
        setAccountExists(true);
        setError(data.error);
        return;
      }
      if (!res.ok) throw new Error(data.error || "Failed to set up password.");

      // API already signed user in; just follow redirect
      router.push(data.redirect || "/protected");
    } catch (err: any) {
      console.error("Update password error:", err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // A free-plan welcome is a recovery-mode session, but reads as account setup.
  const isRecovery = mode === "recovery" && !isWelcome;

  return (
    <div className="flex  items-center justify-center bg-muted p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-xl font-semibold text-center">
            {isRecovery ? "Reset Your Password" : "Set Your Password"}
          </CardTitle>
          <CardDescription className="text-center">
            {isRecovery
              ? "Choose a new password for your account."
              : "Complete your account setup to access your dashboard."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <p className="text-sm text-center text-destructive">{error}</p>
            )}
            {accountExists && (
              <p className="text-sm text-center">
                <Link href="/auth/login" className="underline">
                  Sign in
                </Link>
                {" or "}
                <Link href="/auth/forgot-password" className="underline">
                  reset your password
                </Link>
              </p>
            )}

            {mode === "setup" && (
              <div>
                <Label>Email</Label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value.toLowerCase())}
                  placeholder="Enter your email"
                />
              </div>
            )}

            <div>
              <Label>New Password</Label>
              <PasswordInput
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a secure password"
              />
            </div>

            <Button
              type="submit"
              disabled={loading || mode === "loading"}
              className="w-full mt-2 bg-blue-600 text-white"
            >
              {loading
                ? "Saving..."
                : isRecovery
                  ? "Update Password"
                  : "Finish Setup"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export function UpdatePasswordForm() {
  return <Suspense><UpdatePasswordFormCore /></Suspense>
}
