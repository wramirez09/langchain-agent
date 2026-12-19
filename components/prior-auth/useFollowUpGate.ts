"use client";

import { useCallback, useState } from "react";
import type { FollowUpChoice, FollowUpKind } from "./FollowUpDialog";

type Send = () => unknown;

interface Pending {
  kind: FollowUpKind;
  send: Send;
}

interface Options {
  /**
   * True once the conversation holds an answer. From then on every new query
   * is a follow-up and gets the prompt, however many came before it.
   */
  hasAnswer: boolean;
  /**
   * Saves the conversation, updating its entry in Saved when it already has
   * one; false when it was not saved (Saved full, an error).
   */
  save: () => Promise<boolean>;
  /** Clears the conversation without saving. */
  startNew: () => void;
}

/**
 * Holds a question or request back while the follow-up prompt is open, then
 * carries out the choice:
 *
 *   save-continue  save, then send into the same conversation
 *   save-new       save, clear the conversation, then send
 *   delete-new     clear the conversation, then send
 *
 * The prompt comes back on every follow-up, "Save and continue" included:
 * each save updates the conversation's one entry in Saved (see `save`).
 *
 * When the save does not happen (Saved is full and opens so a slot can be
 * freed, or it fails), nothing is sent: the question stays in the box.
 */
export function useFollowUpGate({ hasAnswer, save, startNew }: Options) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState<FollowUpChoice | null>(null);

  /** Send now, or hold the send behind the prompt when it is a follow-up. */
  const gate = useCallback(
    (kind: FollowUpKind, send: Send) => {
      if (!hasAnswer) {
        void send();
        return;
      }
      setPending({ kind, send });
    },
    [hasAnswer],
  );

  const choose = useCallback(
    async (choice: FollowUpChoice) => {
      if (!pending || busy) return;
      const { send } = pending;
      setBusy(choice);
      try {
        if (choice !== "delete-new" && !(await save())) {
          setPending(null);
          return;
        }
        if (choice !== "save-continue") startNew();
        setPending(null);
        // Not awaited: a send resolves when the whole answer has streamed.
        void send();
      } finally {
        setBusy(null);
      }
    },
    [pending, busy, save, startNew],
  );

  const cancel = useCallback(() => {
    if (!busy) setPending(null);
  }, [busy]);

  return {
    open: pending !== null,
    kind: pending?.kind ?? ("question" as FollowUpKind),
    busy,
    gate,
    choose,
    cancel,
  };
}
