"use client";

import React, { useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { A2uiSurface, type A2uiSurfaceProps } from "@/components/a2ui/A2uiSurface";
import type { SurfaceState } from "@/lib/a2ui/surface";

/**
 * One "typed note -> prefilled form" exchange in the chat transcript.
 *
 * Lives beside the useChat transcript rather than inside it: nothing here is
 * sent to the screening agent until the user presses Generate, which then
 * appends an ordinary form request.
 */

export type A2uiTurnStatus = "loading" | "ready" | "submitted" | "error";

export interface A2uiTurn {
  id: string;
  /** The note as sent, after de-identification. */
  note: string;
  /** Index into the chat messages this turn follows. */
  afterIndex: number;
  status: A2uiTurnStatus;
  surfaceId?: string;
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

const CARD =
  "rounded-[14px] border border-border bg-card px-5 py-4 text-foreground-soft shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_28px_-18px_rgba(16,24,40,0.18)]";

export function A2uiChatTurn({ turn, surface, ...surfaceProps }: A2uiChatTurnProps) {
  const [expanded, setExpanded] = useState(false);
  const long = turn.note.length > NOTE_PREVIEW_CHARS;
  const shown = expanded || !long ? turn.note : `${turn.note.slice(0, NOTE_PREVIEW_CHARS).trimEnd()}…`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className="mb-3 flex flex-col gap-3"
      data-testid="a2ui-turn"
    >
      {/* The note, as the assistant received it (identifiers already removed). */}
      <div className={CARD}>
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

      <div className="rounded-2xl border border-primary/10 bg-card px-5 py-4 text-foreground shadow-sm">
        <div className="mb-3 flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.09em] text-muted-foreground">
          Request Details
          {turn.status === "submitted" && (
            <span className="ml-auto inline-flex items-center gap-1 normal-case tracking-normal font-semibold text-success">
              <CheckCircle2 size={14} strokeWidth={2} aria-hidden />
              Sent for screening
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
