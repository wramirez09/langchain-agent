"use client";

import { Bookmark, FileCheck2, Sparkles, type LucideIcon } from "lucide-react";
import { cn } from "@/utils/cn";
import { usePriorAuthUi } from "@/components/providers/PriorAuthProvider";

// The request form lives in the sidebar fly-out (RequestFormFlyout), so the
// view only switches between the assistant and the report, at every size.
const TABS: {
  value: "chat" | "output";
  label: string;
  icon: LucideIcon;
}[] = [
  { value: "chat", label: "Ai Assistant", icon: Sparkles },
  { value: "output", label: "Report", icon: FileCheck2 },
];

const tabClass = (active: boolean) =>
  cn(
    "flex items-center gap-1.5 whitespace-nowrap px-2.5 md:px-4 py-3 text-sm font-medium border-b-2 -mb-px transition-colors",
    active
      ? "border-blue-600 text-blue-600"
      : "border-transparent text-muted-foreground hover:text-foreground-soft",
  );

export function PriorAuthTabs() {
  const { activeFormTab, setActiveFormTab, setSavedSheetOpen } =
    usePriorAuthUi();
  // Anything but the report shows the assistant ("pre-auth" / "input" are
  // older tab keys that can still be set).
  const current = activeFormTab === "output" ? "output" : "chat";

  return (
    <div className="px-4 md:px-6 pt- pb-0 flex-shrink-0">
      {/* Same centred column as the chat (PriorAuthView: 960px less its
          24px padding each side), so the tabs line up with the panel. */}
      <div className="mx-auto max-w-[912px] flex items-center justify-between border-b border-border">
        {/* min-w-0 + horizontal scroll: if the narrowest phones can't fit the
            tabs beside Saved, the row scrolls rather than wrapping. */}
        <div className="hide-scrollbar flex min-w-0 overflow-x-auto">
          {TABS.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              onClick={() => setActiveFormTab(value)}
              aria-current={current === value ? "page" : undefined}
              className={tabClass(current === value)}
            >
              <Icon
                size={16}
                strokeWidth={1.7}
                aria-hidden="true"
                className="shrink-0"
              />
              {label}
            </button>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-2 pb-3">
          <button
            onClick={() => setSavedSheetOpen(true)}
            className="flex items-center gap-2 px-2.5 md:px-3 py-1.5 mt-2 bg-card border border-border rounded-lg shadow-sm hover:bg-accent transition-all duration-200"
            title="Saved"
            aria-label="Saved"
          >
            <Bookmark
              size={16}
              strokeWidth={1.7}
              className="shrink-0 text-foreground-soft"
            />
            {/* Icon-only below desktop so the tabs fit; aria-label keeps the name. */}
            <span className="hidden md:inline text-xs font-medium text-foreground-soft">
              Saved
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
