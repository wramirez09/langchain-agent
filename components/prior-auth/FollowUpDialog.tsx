"use client";

import { useRef } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  Bookmark,
  ChevronRight,
  LoaderCircle,
  Reply,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/utils/cn";

export type FollowUpChoice = "save-continue" | "save-new" | "delete-new";

/** What is waiting to be sent: a typed question, or a re-run of the form. */
export type FollowUpKind = "question" | "request";

const SUBTITLE: Record<FollowUpKind, string> = {
  question:
    "Choose what happens to your last query before your question is sent.",
  request:
    "Choose what happens to your last query before your request is sent.",
};

const NOTE: Record<FollowUpKind, Record<FollowUpChoice, string>> = {
  question: {
    "save-continue": "Keeps it in Saved and answers your question using it.",
    "save-new": "Keeps it in Saved and answers your question as a new query.",
    "delete-new":
      "Removes it and answers your question as a new query. This can't be undone.",
  },
  request: {
    "save-continue": "Keeps it in Saved and runs your request using it.",
    "save-new": "Keeps it in Saved and runs your request as a new query.",
    "delete-new":
      "Removes it and runs your request as a new query. This can't be undone.",
  },
};

type Tone = "primary" | "neutral" | "danger";

const CHOICES: {
  id: FollowUpChoice;
  title: string;
  icon: LucideIcon;
  tone: Tone;
}[] = [
  {
    id: "save-continue",
    title: "Save and continue",
    icon: Reply,
    tone: "primary",
  },
  {
    id: "save-new",
    title: "Save and start new",
    icon: Bookmark,
    tone: "neutral",
  },
  {
    id: "delete-new",
    title: "Delete and start new",
    icon: Trash2,
    tone: "danger",
  },
];

const ROW: Record<Tone, string> = {
  primary: "border-primary/40 bg-primary/5 hover:bg-primary/10",
  neutral: "border-border bg-card hover:bg-accent",
  danger: "border-destructive/20 bg-card hover:bg-destructive/5",
};

const ICON: Record<Tone, string> = {
  primary: "bg-primary/10 text-primary",
  neutral: "bg-muted text-foreground-soft",
  danger: "bg-destructive/10 text-destructive",
};

/**
 * Asked when a new question or request would follow a report: keep the last
 * query as context, or start over, and whether it goes to Saved first.
 * Nothing is sent until a choice is made; Cancel, Escape and the close button
 * leave the question where it was.
 *
 * The highlighted default, Save and continue, takes focus on open, as most
 * follow-ups are about the same request.
 */
export function FollowUpDialog({
  open,
  kind,
  busy = null,
  onChoose,
  onCancel,
}: {
  open: boolean;
  kind: FollowUpKind;
  /** The choice being carried out, while its save is in flight. */
  busy?: FollowUpChoice | null;
  onChoose: (choice: FollowUpChoice) => void;
  onCancel: () => void;
}) {
  const defaultRef = useRef<HTMLButtonElement>(null);

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onCancel();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-900/[0.45] dark:bg-black/60 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          role="alertdialog"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            defaultRef.current?.focus();
          }}
          className="fixed left-1/2 top-1/2 z-50 flex w-[calc(100%-2rem)] max-w-[600px] -translate-x-1/2 -translate-y-1/2 flex-col gap-5 rounded-xl border border-border bg-card p-6 shadow-[0_24px_48px_-12px_rgba(15,23,42,0.35),0_1px_2px_rgba(15,23,42,0.06)] focus:outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
        >
          <DialogPrimitive.Close
            aria-label="Close"
            disabled={Boolean(busy)}
            className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </DialogPrimitive.Close>

          <div className="flex flex-col gap-1.5 pr-9">
            <DialogPrimitive.Title className="text-lg font-bold leading-[26px] text-foreground">
              This looks like a follow-up
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="text-xs text-foreground-soft">
              {SUBTITLE[kind]}
            </DialogPrimitive.Description>
          </div>

          <div className="flex flex-col gap-2">
            {CHOICES.map(({ id, title, icon: Icon, tone }) => (
              <button
                key={id}
                ref={id === "save-continue" ? defaultRef : undefined}
                type="button"
                onClick={() => onChoose(id)}
                disabled={Boolean(busy)}
                aria-busy={busy === id || undefined}
                className={cn(
                  "flex min-h-[60px] w-full items-center gap-3 rounded-lg border px-3.5 py-2.5 text-left shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
                  ROW[tone],
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                    ICON[tone],
                  )}
                >
                  <Icon size={16} strokeWidth={2} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span
                    className={cn(
                      "text-sm font-semibold",
                      tone === "danger"
                        ? "text-destructive"
                        : "text-foreground",
                    )}
                  >
                    {title}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {NOTE[kind][id]}
                  </span>
                </span>
                {busy === id ? (
                  <LoaderCircle
                    size={16}
                    className="shrink-0 animate-spin text-muted-foreground"
                    aria-hidden="true"
                  />
                ) : tone !== "danger" ? (
                  <ChevronRight
                    size={16}
                    strokeWidth={2}
                    aria-hidden="true"
                    className={cn(
                      "shrink-0",
                      tone === "primary" ? "text-primary" : "text-faint",
                    )}
                  />
                ) : null}
              </button>
            ))}
          </div>

          <div className="flex justify-end">
            <DialogPrimitive.Close
              disabled={Boolean(busy)}
              className="h-9 rounded-lg border border-destructive/20 bg-card px-3.5 text-sm font-medium text-destructive shadow-sm transition-colors hover:bg-destructive/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              Cancel
            </DialogPrimitive.Close>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
