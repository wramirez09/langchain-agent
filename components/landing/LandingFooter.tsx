import Image from "next/image";
import Link from "next/link";
import logo from "@/public/images/ndLogo.png";
import { cn } from "@/utils/cn";
import { LINKS, border, linkFocus, muted } from "./shared";

const footLink = cn(
  "rounded-sm py-2 no-underline hover:text-[color:var(--nd-text)]",
  muted,
  linkFocus,
);

export function LandingFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className={cn("border-t px-6 py-7", border)}>
      <div
        className={cn(
          "mx-auto flex max-w-[1100px] flex-wrap items-center justify-between gap-4 text-[13px] leading-[1.5]",
          muted,
        )}
      >
        <div className="flex items-center gap-2.5">
          <Image src={logo} alt="" className="block h-[22px] w-[22px]" />
          <span>© {year} NoteDoctor.AI. All rights reserved.</span>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-1">
          <Link href={LINKS.terms} className={footLink}>
            Terms of Service
          </Link>
          <Link href={LINKS.privacy} className={footLink}>
            Privacy Policy
          </Link>
          <Link href={LINKS.apiDocs} className={footLink}>
            API Docs
          </Link>
          <a href={LINKS.contact} className={footLink}>
            Contact
          </a>
        </nav>
      </div>
    </footer>
  );
}
