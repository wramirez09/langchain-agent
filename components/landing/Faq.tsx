"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/utils/cn";
import { Eyebrow, border, linkFocus, muted, text } from "./shared";

export type FaqItem = { q: string; a: string };

/**
 * Single-open accordion; the first item starts open. Answers are built on the
 * server (they carry the free-plan numbers) and passed in as strings.
 */
export function Faq({ items }: { items: FaqItem[] }) {
  const [open, setOpen] = useState<number>(0);
  const baseId = useId();

  return (
    <section
      id="faq"
      className="scroll-mt-[88px] bg-[var(--nd-bg2)] px-6 py-24"
    >
      <div className="mx-auto flex max-w-[1100px] flex-wrap items-start gap-x-20 gap-y-12">
        <div className="min-w-0 flex-[1_1_280px]">
          <Eyebrow>FAQ</Eyebrow>
          <h2 className="m-0 mb-4 text-[clamp(28px,3.5vw,44px)] font-extrabold leading-[1.12] tracking-[-0.025em]">
            Frequently Asked Questions
          </h2>
          <p className={cn("m-0 text-[15px] leading-[1.65]", muted)}>
            Plans, privacy and how screening works.
          </p>
        </div>

        <div className={cn("min-w-0 flex-[2_1_480px] border-t", border)}>
          {items.map((item, i) => {
            const isOpen = open === i;
            const buttonId = `${baseId}-q${i}`;
            const panelId = `${baseId}-a${i}`;
            return (
              <div key={item.q} className={cn("border-b", border)}>
                <h3 className="m-0">
                  <button
                    type="button"
                    id={buttonId}
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpen(isOpen ? -1 : i)}
                    className={cn(
                      "flex w-full cursor-pointer items-center justify-between gap-4 border-0 bg-transparent py-5 text-left text-[15px] font-medium leading-[1.5]",
                      text,
                      linkFocus,
                    )}
                  >
                    {item.q}
                    <ChevronDown
                      aria-hidden="true"
                      size={20}
                      strokeWidth={2}
                      className={cn(
                        "flex-shrink-0 transition-transform duration-200 motion-reduce:transition-none",
                        isOpen
                          ? "rotate-180 text-[color:var(--nd-blue-mid)]"
                          : "text-[color:var(--nd-muted)]",
                      )}
                    />
                  </button>
                </h3>
                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  hidden={!isOpen}
                >
                  <p className={cn("m-0 pb-5 text-sm leading-[1.7]", muted)}>
                    {item.a}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
