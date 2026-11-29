"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { A2uiSurface, type A2uiSurfaceProps } from "@/components/a2ui/A2uiSurface";
import type { SurfaceState } from "@/lib/a2ui/surface";
import { GUIDED_STEPS } from "@/lib/a2ui/priorAuthForm";

/**
 * One assistant turn that shows form elements in the chat (A2UI surfaces):
 *
 *  - "note":   a typed clinical note, then the request form prefilled from it;
 *  - "guide":  one step of the guided walkthrough (a question + its fields);
 *  - "review": the whole request, for a last check before Generate.
 *
 * These live beside the useChat transcript rather than inside it: nothing here
 * is sent to the screening agent until the user presses Generate, which then
 * appends an ordinary form request.
 */

export type A2uiTurnStatus = "loading" | "ready" | "submitted" | "error";

export interface A2uiTurn {
  id: string;
  kind: "note" | "guide" | "review";
  /** Index into the chat messages this turn follows. */
  afterIndex: number;
  status: A2uiTurnStatus;
  surfaceId?: string;
  /** "note": the note as sent, after de-identification. */
  note?: string;
  /** "guide": what the user typed to start the walkthrough, if they typed it. */
  userText?: string;
  /** "guide": which step this is. */
  step?: number;
  /** De-identification receipt, carried into the screening request. */
  receipt?: string;
  error?: string;
}

interface A2uiChatTurnProps
  extends Pick<A2uiSurfaceProps, "optionSources" | "onDataChange" | "onAction"> {
  turn: A2uiTurn;
  surface?: SurfaceState;
}

const NOTE_PREVIEW_CHARS = 320;

const USER_CARD =
  "rounded-[14px] border border-border bg-card px-5 py-4 text-foreground-soft shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_28px_-18px_rgba(16,24,40,0.18)]";

function headerFor(turn: A2uiTurn): { label: string; done: string } {
  if (turn.kind === "guide") {
    const step = GUIDED_STEPS[turn.step ?? 0];
    return {
      label: `Step ${(turn.step ?? 0) + 1} of ${GUIDED_STEPS.length} · ${step?.title ?? ""}`,
      done: "Done",
    };
  }
  if (turn.kind === "review") return { label: "Review request", done: "Sent for screening" };
  return { label: "Request Details", done: "Sent for screening" };
}

export function A2uiChatTurn({ turn, surface, ...surfaceProps }: A2uiChatTurnProps) {
  const [expanded, setExpanded] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const note = turn.note ?? "";
  const long = note.length > NOTE_PREVIEW_CHARS;
  const shown = expanded || !long ? note : `${note.slice(0, NOTE_PREVIEW_CHARS).trimEnd()}…`;
  const { label, done } = headerFor(turn);

  // Each new step of the walkthrough scrolls into view as it appears.
  useEffect(() => {
    if (turn.kind !== "note") ref.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, [turn.kind]);

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className="mb-3 flex flex-col gap-3"
      data-testid="a2ui-turn"
      data-kind={turn.kind}
    >
      {turn.kind === "note" && (
        <div className={USER_CARD}>
          <div className="mb-2.5 text-[11.5px] font-bold uppercase tracking-[0.09em] text-muted-foreground">
            Your Note
          </div>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{shown}</p>
          {long && (
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              className="mt-2 text-xs font-medium text-blue-600 hover:underline"
            >
              {expanded ? "Show less" : "Show full note"}
            </button>
          )}
        </div>
      )}

      {turn.kind === "guide" && turn.userText && (
        <div className={`${USER_CARD} self-end max-w-[80%] py-2.5`}>
          <p className="text-sm">{turn.userText}</p>
        </div>
      )}

      <div
        className={
          turn.status === "submitted" && turn.kind === "guide"
            ? "rounded-2xl border border-border bg-card/60 px-5 py-4 text-foreground"
            : "rounded-2xl border border-primary/10 bg-card px-5 py-4 text-foreground shadow-sm"
        }
      >
        <div className="mb-3 flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.09em] text-muted-foreground">
          {label}
          {turn.status === "submitted" && (
            <span className="ml-auto inline-flex items-center gap-1 normal-case tracking-normal font-semibold text-success">
              <CheckCircle2 size={14} strokeWidth={2} aria-hidden />
              {done}
            </span>
          )}
        </div>

        {turn.status === "loading" && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin text-blue-500" strokeWidth={1.5} />
            Reading your note and filling in the request…
          </div>
        )}

        {turn.status === "error" && (
          <div className="flex items-start gap-2 text-sm text-destructive" role="alert">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" strokeWidth={1.7} />
            {turn.error ?? "Couldn't read that note."}
          </div>
        )}

        {(turn.status === "ready" || turn.status === "submitted") && surface && (
          <A2uiSurface
            surface={surface}
            readOnly={turn.status === "submitted"}
            {...surfaceProps}
          />
        )}
      </div>
    </motion.div>
  );
}
