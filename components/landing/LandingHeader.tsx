"use client";

import Image from "next/image";
import Link from "next/link";
import logo from "@/public/images/ndLogo.png";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { cn } from "@/utils/cn";
import { LINKS, btnPrimary, linkFocus, text } from "./shared";

const NAV = [
  { href: "#how", label: "How It Works" },
  { href: "#features", label: "Features" },
  { href: "#pricing", label: "Pricing" },
  { href: "#developers", label: "Developers" },
  { href: "#faq", label: "FAQ" },
];

/**
 * Sticky header for the landing page. Client-only because the theme toggle
 * reads next-themes; it sits inside the `.nd-landing` scroll container, so
 * `sticky` pins it to that container rather than the (non-scrolling) body.
 */
export function LandingHeader() {
  return (
    <header className="sticky top-0 z-20 border-b border-[color:var(--nd-header-border)] bg-[var(--nd-header-bg)] backdrop-blur-[12px]">
      <div className="mx-auto box-border flex max-w-[1200px] flex-wrap items-center justify-between gap-x-3 gap-y-3 px-4 md:gap-x-7 py-3.5 sm:px-6">
        <a
          href="#top"
          className={cn(
            "flex items-center gap-2.5 rounded-md no-underline",
            text,
            linkFocus,
          )}
        >
          <Image src={logo} alt="" className="block h-8 w-8" priority />
          <span className="hidden text-[17px] font-bold tracking-[-0.01em] sm:inline">
            NoteDoctor.AI
          </span>
          <span className="sr-only sm:hidden">NoteDoctor.AI</span>
        </a>

        <nav
          aria-label="Main"
          className="hidden flex-wrap items-center gap-x-7 gap-y-1 md:flex"
        >
          {NAV.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className={cn(
                "rounded-sm py-2 text-sm font-medium text-[color:var(--nd-nav)] no-underline transition-colors hover:text-[color:var(--nd-text)]",
                linkFocus,
              )}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2 sm:gap-2.5">
          <ThemeToggle />
          <Link
            href={LINKS.signIn}
            className={cn(
              "inline-flex h-10 items-center justify-center rounded-[9px] px-3 text-sm font-semibold no-underline sm:px-[18px]",
              "bg-[var(--nd-signin-bg)] text-[color:var(--nd-signin-fg)] transition-opacity hover:opacity-90",
              linkFocus,
            )}
          >
            Sign In
          </Link>
          <Link
            href={LINKS.signUp}
            className={cn(btnPrimary, "h-10 px-3 text-sm sm:px-[18px]")}
          >
            Sign Up Free
          </Link>
        </div>
      </div>
    </header>
  );
}
