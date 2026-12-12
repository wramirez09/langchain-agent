"use client";

import Image from "next/image";
import Link from "next/link";
import logo from "@/public/images/ndLogo.png";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { cn } from "@/utils/cn";
import { LINKS, border, linkFocus, muted, text } from "./shared";

/** Header for /auth/sign-up. Client-only because the theme toggle reads next-themes. */
export function SignUpHeader() {
  return (
    <header className="border-b border-[color:var(--nd-header-border)] bg-[var(--nd-header-bg)]">
      <div className="mx-auto box-border flex max-w-[1200px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3.5 sm:px-6">
        <Link
          href="/"
          className={cn(
            "flex items-center gap-2.5 rounded-md no-underline",
            text,
            linkFocus,
          )}
        >
          <Image src={logo} alt="" className="block h-8 w-8" priority />
          <span className="text-[17px] font-bold tracking-[-0.01em]">
            NoteDoctor.AI
          </span>
        </Link>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <ThemeToggle className={cn("bg-[var(--nd-surface)]", border)} />
          <span className={cn("hidden text-sm sm:inline", muted)}>
            Already have an account?
          </span>
          <Link
            href={LINKS.signIn}
            className={cn(
              "inline-flex h-10 items-center justify-center rounded-[9px] px-[18px] text-sm font-semibold no-underline",
              "bg-[var(--nd-signin-bg)] text-[color:var(--nd-signin-fg)] transition-opacity hover:opacity-90",
              linkFocus,
            )}
          >
            Sign In
          </Link>
        </div>
      </div>
    </header>
  );
}

const footLink = cn(
  "rounded-sm py-1.5 no-underline hover:text-[color:var(--nd-text)]",
  muted,
  linkFocus,
);

export function SignUpFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className={cn("border-t p-6", border)}>
      <div
        className={cn(
          "mx-auto flex max-w-[1100px] flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[13px] leading-[1.5]",
          muted,
        )}
      >
        <span>© {year} NoteDoctor.AI. All rights reserved.</span>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-1">
          <Link href={LINKS.terms} className={footLink}>
            Terms of Service
          </Link>
          <Link href={LINKS.privacy} className={footLink}>
            Privacy Policy
          </Link>
          <a href={LINKS.contact} className={footLink}>
            Contact
          </a>
        </nav>
      </div>
    </footer>
  );
}
