"use client";

import React, { useState, useCallback, useEffect, useMemo, useRef, FormEvent } from "react";
import { useChat } from "ai/react";
import { toast } from "sonner";
import { LayoutGroup } from "framer-motion";
import { ErrorNotificationManager, useErrorNotifications } from "@/components/ErrorNotification";
import { createClient } from "@/utils/client";
import { getInsuranceProvidersOptions, type SelectOption } from "@/data/selectOptions";
import {
  usePriorAuthForm,
  usePriorAuthChat,
  usePriorAuthUi,
} from "@/components/providers/PriorAuthProvider";
import { PriorAuthTabs } from "@/components/prior-auth/PriorAuthTabs";
import { PriorAuthFormPanel } from "@/components/prior-auth/PriorAuthFormPanel";
import { RequestFormFlyout } from "@/components/prior-auth/RequestFormFlyout";
import { A2uiChatTurn, type A2uiTurn } from "@/components/a2ui/A2uiChatTurn";
import { stateOptions } from "@/components/prior-auth/formControls";
import { ncdOptions } from "@/data/ncdOptions";
import { applyMessages, type Surfaces } from "@/lib/a2ui/surface";
import { setAt } from "@/lib/a2ui/pointer";
import { SUPPORTED_CATALOG_IDS, type OptionSource } from "@/lib/a2ui/catalog";
import {
  ACTIONS,
  GUIDED_STEPS,
  REQUEST_FIELD_ORDER,
  REVIEW_INTRO,
  buildRequestFormMessages,
  fieldsFromContext,
  guidedStepMessages,
  partialFieldsFromContext,
} from "@/lib/a2ui/priorAuthForm";
import { wantsGuidedRequest } from "@/lib/a2ui/guideIntent";
import type { ActionMessage } from "@/lib/a2ui/protocol";
import { looksLikeClinicalNote } from "@/lib/a2ui/looksLikeClinicalNote";
import type { QueryFields } from "@/lib/priorAuth/serializeQuery";
import { PriorAuthChatPanel } from "@/components/prior-auth/PriorAuthChatPanel";
import { PriorAuthOutputPanel } from "@/components/prior-auth/PriorAuthOutputPanel";
import { createChatFetchWithRetry } from "@/lib/priorAuth/chatFetchWithRetry";
import { serializeQuery } from "@/lib/priorAuth/serializeQuery";
import { redactOutgoing } from "@/lib/phi/outgoing";
import { redactionReceipt } from "@/lib/phi/redact";
import { SavedQueriesPalette } from "@/components/saved-queries/SavedQueriesPalette";
import { useCurrentUserId } from "@/lib/savedQueries/useCurrentUserId";
import { useSavedQueries } from "@/lib/savedQueries/useSavedQueries";
import {
  signatureOf,
  restoredChatMessages,
  type SavedQuery,
} from "@/lib/savedQueries/db";

/**
 * Every typed request goes through here on its way to `chat.append`, so PHI
 * is removed in the browser rather than trusted to the model's prompt. The
 * toast names a count, never what was removed.
 */
function deidentify(text: string): string {
  const { text: out, result } = redactOutgoing(text);
  if (result.total > 0) toast.info(redactionReceipt(result, "your request"));
  return out;
}

interface PriorAuthViewProps {
  pendingMessage?: string | null;
  onPendingMessageConsumed?: () => void;
}

export function PriorAuthView({
  pendingMessage,
  onPendingMessageConsumed,
}: PriorAuthViewProps) {
  const { formFields, updateFormField, resetForm: resetFormFields } = usePriorAuthForm();
  const {
    setChatMessages,
    chatInput,
    setChatInput,
    isLoading,
    setIsLoading,
    setChatIsLoading,
    intermediateStepsLoading,
    setIntermediateStepsLoading,
    sourcesForMessages,
    responseReady,
    setResponseReady,
    setSourcesForMessages,
    lastQueryOrigin,
    setLastQueryOrigin,
  } = usePriorAuthChat();
  const {
    activeFormTab,
    setActiveFormTab,
    savedSheetOpen,
    setSavedSheetOpen,
    formFlyoutOpen,
    setFormFlyoutOpen,
  } = usePriorAuthUi();
  const userId = useCurrentUserId();

  // True while a save is blocked by the 5-query cap: the sheet opens so the
  // user can free a slot, then complete the save via "Save current query".
  const [pendingSave, setPendingSave] = useState(false);
  // True during the brief staged restore of a saved query: the chat shows the
  // saved user request + an artifact skeleton until the full turn re-renders.
  const [isRestoring, setIsRestoring] = useState(false);
  const restoreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const loadingToast1Ref = useRef<NodeJS.Timeout | null>(null);
  const loadingToast2Ref = useRef<NodeJS.Timeout | null>(null);

  const [guidelinesOptions, setGuidelinesOptions] = useState<SelectOption[]>([]);

  // Typed notes become A2UI request forms in the chat (see handleTypedNote).
  // These live beside the useChat transcript: nothing in them reaches the
  // screening agent until the user presses Generate.
  const [a2uiTurns, setA2uiTurns] = useState<A2uiTurn[]>([]);
  const [a2uiSurfaces, setA2uiSurfaces] = useState<Surfaces>({});
  const optionSources = useMemo<Record<OptionSource, SelectOption[]>>(
    () => ({
      guidelines: guidelinesOptions,
      states: stateOptions,
      procedures: ncdOptions as SelectOption[],
    }),
    [guidelinesOptions],
  );

  useEffect(() => {
    const supabase = createClient();
    const load = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const email = session?.user?.email ?? "";
      setGuidelinesOptions(getInsuranceProvidersOptions({ email, isSignedIn: !!session }));
    };
    load();
  }, []);

  // Warm up the agent lambda so the user's first submission hits a hot
  // container instead of paying cold-start latency. Best-effort — failures
  // are silently ignored; chatFetchWithRetry handles the actual retry.
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/chat/agents", {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
    }).catch(() => { /* ignore */ });
    return () => controller.abort();
  }, []);

  // ⌘K / Ctrl+K toggles the saved-queries palette from anywhere in the app.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSavedSheetOpen(!savedSheetOpen);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [savedSheetOpen, setSavedSheetOpen]);

  const { errors, addError, dismissError, retryError } = useErrorNotifications();

  // A lazy `useState` initializer rather than assigning into a ref during
  // render: both build the fetch wrapper exactly once, but writing to a ref
  // mid-render is a side effect React is free to discard or replay.
  const [chatFetch] = useState<typeof fetch>(() =>
    createChatFetchWithRetry({
      onRetry: (attempt, reason) => {
        console.warn(`[chat] retry ${attempt} — ${reason}`);
      },
    }),
  );

  const chat = useChat({
    api: "/api/chat/agents",
    streamMode: "text",
    fetch: chatFetch,
    onFinish(assistantMessage) {
      setIntermediateStepsLoading(false);
      setIsLoading(false);
      setChatIsLoading(false);
      // Append the assistant message via a functional setter rather than
      // copying `chat.messages`. The `chat` reference in this closure is
      // captured from a render that may predate the streamed-in message,
      // so `chat.messages` here can be empty even after a successful run —
      // which is what was leaving FileExportView with an empty array and
      // showing "No report generated yet". Using the message argument
      // bypasses the closure entirely.
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === assistantMessage.id)) return prev;
        return [...prev, assistantMessage];
      });
      // Stream completed — flip the export-ready latch true so the sidebar
      // PDF button can enable. Reset on new query / stop / clear.
      setResponseReady(true);
    },
    onError(error) {
      setIntermediateStepsLoading(false);
      setIsLoading(false);
      setChatIsLoading(false);
      try {
        let errorData: any = error;
        if (typeof error === "string") errorData = JSON.parse(error);
        if (errorData && typeof errorData === "object" && "error" in errorData) {
          addError({
            severity: errorData.retryAttempts >= 3 ? "error" : "warning",
            userMessage: errorData.error,
            technicalMessage: errorData.technicalError,
            retryAttempts: errorData.retryAttempts,
            operation: "Chat completion",
            canRetry: errorData.canRetry ?? false,
          });
        } else {
          addError({
            severity: "error",
            userMessage: "An error occurred while processing your message",
            technicalMessage: error instanceof Error ? error.message : String(error),
            operation: "Chat completion",
            canRetry: true,
          });
        }
      } catch {
        addError({
          severity: "error",
          userMessage: "An error occurred while processing your message",
          technicalMessage: String(error),
          operation: "Chat completion",
          canRetry: true,
        });
      }
      toast.error("An error occurred while processing your message");
    },
    onResponse(response) {
      try {
        const sourcesHeader = response.headers.get("x-sources");
        let sources: any[] = [];
        if (sourcesHeader) {
          try { sources = JSON.parse(sourcesHeader); } catch { sources = []; }
        }
        const messageIndexHeader = response.headers.get("x-message-index");
        if (sources.length && messageIndexHeader !== null) {
          setSourcesForMessages((prev: Record<string, any>) => ({ ...prev, [messageIndexHeader]: sources }));
        }
        const toastHeader = response.headers.get("x-toast-notifications");
        if (toastHeader) {
          try {
            const toastData = JSON.parse(toastHeader);
            if (Array.isArray(toastData)) {
              toastData.forEach(({ message, type }: { message: string; type: string }) => {
                switch (type) {
                  case "success": toast.success(message); break;
                  case "error": toast.error(message); break;
                  case "loading": toast.loading(message); break;
                  default: toast(message);
                }
              });
            }
          } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
    },
  });

  useEffect(() => {
    setChatMessages(chat.messages);
  }, [chat.messages, setChatMessages]);

  useEffect(() => {
    setChatIsLoading(chat.isLoading);
  }, [chat.isLoading, setChatIsLoading]);

  useEffect(() => {
    if (!pendingMessage) return;
    const outgoing = deidentify(pendingMessage);
    onPendingMessageConsumed?.();
    setIsLoading(true);
    setIntermediateStepsLoading(true);
    setResponseReady(false);
    setLastQueryOrigin("chat");
    chat.append({ role: "user", content: outgoing });
    setActiveFormTab("chat");
  }, [pendingMessage]); // eslint-disable-line react-hooks/exhaustive-deps

  const clearTimeouts = useCallback(() => {
    if (loadingToast1Ref.current) { clearTimeout(loadingToast1Ref.current); loadingToast1Ref.current = null; }
    if (loadingToast2Ref.current) { clearTimeout(loadingToast2Ref.current); loadingToast2Ref.current = null; }
  }, []);

  const handleGenerateAuth = useCallback(async () => {
    const hasFormData = Object.values(formFields).some(v => v.trim());
    if (!hasFormData && !chatInput.trim()) {
      toast.error("Please fill in at least one field before generating.");
      return;
    }

    const combined = serializeQuery(formFields, { note: chatInput });
    if (!combined) return;
    const outgoing = deidentify(combined);

    setIsLoading(true);
    setIntermediateStepsLoading(true);
    setResponseReady(false);
    setLastQueryOrigin("form");
    setActiveFormTab("chat");
    // The form sits in the sidebar fly-out; close it so the answer is in view.
    setFormFlyoutOpen(false);
    toast.info("Sending request to our AI agent");

    loadingToast1Ref.current = setTimeout(() => toast.info("Processing your request"), 20000);
    loadingToast2Ref.current = setTimeout(() => toast.info("Still processing your request"), 60000);

    try {
      setChatInput("");
      await chat.append({ role: "user", content: outgoing });
    } catch (error) {
      if ((error as any)?.name !== "AbortError") {
        toast.error("Failed to send message", { description: (error as any)?.message });
      }
    } finally {
      clearTimeouts();
      setIntermediateStepsLoading(false);
      setIsLoading(false);
    }
  }, [formFields, chatInput, chat, clearTimeouts, setIsLoading, setIntermediateStepsLoading, setChatInput, setActiveFormTab, setFormFlyoutOpen]);

  /**
   * A de-identified note came back from /api/notes/extract as a serialized
   * query. Fire it exactly like a form submission -- same append, same origin
   * stamp -- so the transcript, the saved-query restore and the artifact all
   * behave identically whether the request was typed or attached.
   */
  const handleNoteQuery = useCallback(
    async (query: string) => {
      if (!query.trim()) return;
      setIsLoading(true);
      setIntermediateStepsLoading(true);
      setResponseReady(false);
      setLastQueryOrigin("form");
      setActiveFormTab("chat");
      toast.info("Sending request to our AI agent");
      try {
        await chat.append({ role: "user", content: query });
      } catch (error) {
        if ((error as any)?.name !== "AbortError") {
          toast.error("Failed to send the note");
        }
      } finally {
        setIntermediateStepsLoading(false);
        setIsLoading(false);
      }
    },
    [chat, setIsLoading, setIntermediateStepsLoading, setActiveFormTab],
  );

  /** Send already de-identified text to the assistant as a chat message. */
  const sendChatMessage = useCallback(async (message: string) => {
    setIsLoading(true);
    setIntermediateStepsLoading(true);
    setResponseReady(false);
    setLastQueryOrigin("chat");
    toast.info("Sending request to our AI agent");

    loadingToast1Ref.current = setTimeout(() => toast.info("Processing your request"), 20000);
    loadingToast2Ref.current = setTimeout(() => toast.info("Still processing your request"), 60000);

    try {
      await chat.append({ role: "user", content: message });
    } catch (error) {
      if ((error as any)?.name !== "AbortError") {
        toast.error("Failed to send message");
      }
    } finally {
      clearTimeouts();
      setIntermediateStepsLoading(false);
      setIsLoading(false);
    }
  }, [chat, clearTimeouts, setIntermediateStepsLoading, setIsLoading, setResponseReady, setLastQueryOrigin]);

  /** Copy a request into the sidebar form, so it shows the same values. */
  const prefillForm = useCallback(
    (fields: Partial<QueryFields>) => {
      for (const f of REQUEST_FIELD_ORDER) {
        if (f in fields) updateFormField(f, fields[f] ?? "");
      }
    },
    [updateFormField],
  );

  /**
   * A clinical note typed into the chat. Instead of screening the raw note,
   * the note is de-identified, its fields are extracted, and the assistant
   * answers with the request form prefilled (an A2UI surface) for the user to
   * check -- the same fields, in the same order, as the sidebar form, which is
   * prefilled too. Generate on that form then screens it like a form request.
   *
   * If nothing could be read out of the text it was probably a question, so it
   * goes to the assistant as an ordinary message instead.
   */
  const handleTypedNote = useCallback(
    async (raw: string) => {
      const { text, result } = redactOutgoing(raw);
      if (result.total > 0) toast.info(redactionReceipt(result, "your note"));
      setChatInput("");
      setActiveFormTab("chat");

      const id = `a2ui-${Date.now().toString(36)}`;
      setA2uiTurns((t) => [...t, { id, kind: "note", note: text, afterIndex: chat.messages.length, status: "loading" }]);
      const update = (patch: Partial<A2uiTurn>) =>
        setA2uiTurns((t) => t.map((x) => (x.id === id ? { ...x, ...patch } : x)));
      const drop = () => setA2uiTurns((t) => t.filter((x) => x.id !== id));

      let res: Response;
      try {
        res = await fetch("/api/notes/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, sourceKind: "paste", redactionCount: result.total, format: "a2ui" }),
        });
      } catch {
        drop();
        await sendChatMessage(text);
        return;
      }

      const data = await res.json().catch(() => null);
      if (res.ok && data?.a2ui?.data) {
        const messages: unknown[] = data.a2ui.data;
        const created = messages.find(
          (m): m is { createSurface: { surfaceId: string } } =>
            !!m && typeof m === "object" && "createSurface" in m,
        );
        setA2uiSurfaces((all) => applyMessages(all, messages, SUPPORTED_CATALOG_IDS));
        update({ status: "ready", surfaceId: created?.createSurface.surfaceId, receipt: data.receipt });
        if (data.fields) prefillForm(data.fields);
        return;
      }

      if (data?.error === "PHI_DETECTED") {
        update({
          status: "error",
          error:
            "This note still looks like it contains patient identifiers. Remove names, dates of birth and record numbers, then try again.",
        });
        return;
      }
      if (data?.error === "RATE_LIMIT_EXCEEDED") {
        update({
          status: "error",
          error: "You've reached today's limit for reading notes. Try again later, or use the request form.",
        });
        return;
      }
      // Nothing extractable (or the extractor is unavailable): treat it as chat.
      drop();
      await sendChatMessage(text);
    },
    [chat.messages.length, prefillForm, sendChatMessage, setActiveFormTab, setChatInput],
  );

  /** Add one A2UI turn (a guided step or the review) built from messages. */
  const pushSurfaceTurn = useCallback(
    (turn: Omit<A2uiTurn, "id" | "afterIndex" | "status" | "surfaceId">, build: (surfaceId: string) => unknown[]) => {
      const id = `a2ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const surfaceId = `${turn.kind}-${id}`;
      setA2uiSurfaces((all) => applyMessages(all, build(surfaceId), SUPPORTED_CATALOG_IDS));
      setA2uiTurns((t) => [...t, { ...turn, id, surfaceId, afterIndex: chat.messages.length, status: "ready" }]);
    },
    [chat.messages.length],
  );

  /**
   * Walk the user through the request in the chat, one step at a time, in the
   * sidebar form's order (Guidelines | State, Pre-Auth Request | CPT/HCPCS,
   * Diagnosis, Patient history, Relevant history), then show the whole request
   * for review. Each step is an A2UI surface built from the same field
   * components as the form, seeded with anything already filled in.
   */
  const startGuide = useCallback(
    (userText?: string) => {
      setActiveFormTab("chat");
      setFormFlyoutOpen(false);
      pushSurfaceTurn({ kind: "guide", step: 0, userText }, (sid) => guidedStepMessages(0, formFields, sid));
    },
    [formFields, pushSurfaceTurn, setActiveFormTab, setFormFlyoutOpen],
  );

  const handleChatInputSubmit = useCallback(async (e?: FormEvent) => {
    e?.preventDefault();
    const raw = chatInput.trim();
    if (!raw || chat.isLoading || intermediateStepsLoading) return;
    if (wantsGuidedRequest(raw)) {
      setChatInput("");
      startGuide(raw);
      return;
    }
    if (looksLikeClinicalNote(raw)) {
      await handleTypedNote(raw);
      return;
    }
    const message = deidentify(raw);
    setChatInput("");
    await sendChatMessage(message);
  }, [chatInput, chat.isLoading, intermediateStepsLoading, handleTypedNote, sendChatMessage, setChatInput, startGuide]);

  /** Screen a request built from fields (the A2UI form's Generate). */
  const generateFromFields = useCallback(
    async (fields: QueryFields, receipt?: string) => {
      const combined = serializeQuery(fields, receipt ? { deidentification: receipt } : {});
      if (!combined) return;
      const outgoing = deidentify(combined);

      setIsLoading(true);
      setIntermediateStepsLoading(true);
      setResponseReady(false);
      setLastQueryOrigin("form");
      setActiveFormTab("chat");
      setFormFlyoutOpen(false);
      toast.info("Sending request to our AI agent");

      loadingToast1Ref.current = setTimeout(() => toast.info("Processing your request"), 20000);
      loadingToast2Ref.current = setTimeout(() => toast.info("Still processing your request"), 60000);

      try {
        await chat.append({ role: "user", content: outgoing });
      } catch (error) {
        if ((error as any)?.name !== "AbortError") {
          toast.error("Failed to send message", { description: (error as any)?.message });
        }
      } finally {
        clearTimeouts();
        setIntermediateStepsLoading(false);
        setIsLoading(false);
      }
    },
    [chat, clearTimeouts, setIsLoading, setIntermediateStepsLoading, setResponseReady, setLastQueryOrigin, setActiveFormTab, setFormFlyoutOpen],
  );

  /** Two-way binding from an A2UI input into its surface's data model. */
  const handleA2uiDataChange = useCallback((surfaceId: string, pointer: string, value: unknown) => {
    setA2uiSurfaces((all) => {
      const surface = all[surfaceId];
      if (!surface) return all;
      let model = setAt(surface.dataModel, pointer, value);
      // Same rule as the sidebar form: State does not apply to Commercial.
      if (pointer === "/request/guidelines" && value === "Commercial") {
        model = setAt(model, "/request/state", "");
      }
      return { ...all, [surfaceId]: { ...surface, dataModel: model } };
    });
  }, []);

  /** A button on an A2UI request form was pressed. */
  const handleA2uiAction = useCallback(
    (turnId: string, message: ActionMessage) => {
      const { name, context } = message.action;
      const turn = a2uiTurns.find((t) => t.id === turnId);

      if (name === ACTIONS.guideNext && turn?.kind === "guide") {
        // Keep the answers, lock this step, and ask the next question -- or,
        // after the last one, show the whole request for review.
        const answers = partialFieldsFromContext(context);
        prefillForm(answers);
        const sofar = { ...formFields, ...answers };
        setA2uiTurns((t) => t.map((x) => (x.id === turnId ? { ...x, status: "submitted" } : x)));
        const next = (turn.step ?? 0) + 1;
        if (next < GUIDED_STEPS.length) {
          pushSurfaceTurn({ kind: "guide", step: next }, (sid) => guidedStepMessages(next, sofar, sid));
        } else {
          pushSurfaceTurn({ kind: "review" }, (sid) => buildRequestFormMessages(sofar, sid, REVIEW_INTRO));
        }
        return;
      }

      const fields = fieldsFromContext(context);
      prefillForm(fields);
      if (name === ACTIONS.openInForm) {
        setFormFlyoutOpen(true);
        return;
      }
      if (name === ACTIONS.generate) {
        if (chat.isLoading || intermediateStepsLoading) {
          toast.info("Wait for the current request to finish.");
          return;
        }
        setA2uiTurns((t) => t.map((x) => (x.id === turnId ? { ...x, status: "submitted" } : x)));
        void generateFromFields(fields, turn?.receipt);
      }
    },
    [a2uiTurns, chat.isLoading, intermediateStepsLoading, formFields, generateFromFields, prefillForm, pushSurfaceTurn, setFormFlyoutOpen],
  );

  const cancelRestore = useCallback(() => {
    if (restoreTimerRef.current) {
      clearTimeout(restoreTimerRef.current);
      restoreTimerRef.current = null;
    }
    setIsRestoring(false);
  }, []);

  const handleStop = useCallback(() => {
    cancelRestore();
    chat.stop();
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    clearTimeouts();
    setIsLoading(false);
    setIntermediateStepsLoading(false);
    setChatIsLoading(false);
    setResponseReady(false);
    toast.info("Request stopped");
  }, [cancelRestore, chat, clearTimeouts, setIsLoading, setIntermediateStepsLoading, setChatIsLoading, setResponseReady]);

  const clearChat = useCallback(() => {
    cancelRestore();
    if (chat.isLoading) {
      chat.stop();
      abortControllerRef.current?.abort();
      clearTimeouts();
      setIntermediateStepsLoading(false);
      setIsLoading(false);
      setResponseReady(false);
      toast.info("Request stopped");
      return;
    }
    chat.setMessages([]);
    setSourcesForMessages({});
    setA2uiTurns([]);
    setA2uiSurfaces({});
    resetFormFields();
    setChatInput("");
    setResponseReady(false);
    setLastQueryOrigin(null);
    toast.success("Chat cleared successfully");
  }, [cancelRestore, chat, clearTimeouts, resetFormFields, setIntermediateStepsLoading, setIsLoading, setSourcesForMessages, setChatInput, setResponseReady, setLastQueryOrigin]);

  const hasAssistantResponse = chat.messages.some(
    (m) => m.role === "assistant" && m.content,
  );
  const canSave = responseReady && hasAssistantResponse && !!userId;

  // Drive the Save button's color: green once the current turn is already in the
  // saved library (saved this session or re-applied), red while it's saveable
  // but not yet saved. Derived from the stored signature so it self-resets when
  // a new query produces a different turn.
  const { queries: savedQueries } = useSavedQueries(userId);
  const currentSignature = useMemo(
    () => signatureOf(chat.messages),
    [chat.messages],
  );
  const alreadySaved =
    canSave && savedQueries.some((q) => q.signature === currentSignature);

  const handleSaveQuery = useCallback(async () => {
    if (!userId || !hasAssistantResponse) return;
    try {
      const { saveQuery } = await import("@/lib/savedQueries/db");
      const { duplicate } = await saveQuery({
        userId,
        origin: lastQueryOrigin ?? "chat",
        formFields: { ...formFields },
        chatMessages: chat.messages.map((m) => ({ ...m })),
      });
      // A save (or de-duped no-op) succeeded — clear any pending state and
      // dismiss the sheet if it was opened solely to free a slot.
      setPendingSave(false);
      setSavedSheetOpen(false);
      toast.success(duplicate ? "Already saved" : "Query saved");
      return;
    } catch (error) {
      const { QueryLimitReachedError } = await import("@/lib/savedQueries/db");
      if (error instanceof QueryLimitReachedError) {
        // Block-and-replace: surface the list so the user can delete one, then
        // complete the save via the sheet's "Save current query" button.
        setPendingSave(true);
        setSavedSheetOpen(true);
        toast.info("You've saved the max of 5 — delete one to make room.");
        return;
      }
      toast.error("Could not save query", {
        description: (error as Error)?.message,
      });
    }
  }, [userId, hasAssistantResponse, lastQueryOrigin, formFields, chat.messages]);

  const handleReapply = useCallback(
    (saved: SavedQuery) => {
      // Restore the conversation WITHOUT re-querying the agent: set both the
      // useChat store and the context mirror, never chat.append.
      //
      // Staged for perceived responsiveness: show the saved user request +
      // an artifact skeleton immediately, then swap in the full turn (with
      // the artifact rebuilt from the saved JSON) once the sheet has closed —
      // rendering the large artifact mid-animation janks the sheet exit.
      if (restoreTimerRef.current) clearTimeout(restoreTimerRef.current);
      const userMessages = saved.chatMessages.filter((m) => m.role === "user");
      setA2uiTurns([]);
      setA2uiSurfaces({});
      chat.setMessages(userMessages);
      setChatMessages(userMessages);
      setSourcesForMessages({});
      setChatInput("");
      setResponseReady(false);
      setLastQueryOrigin(saved.origin);
      setIsRestoring(true);

      if (saved.origin === "form") {
        const f = saved.formFields;
        updateFormField("guidelines", f.guidelines);
        updateFormField("state", f.state);
        updateFormField("treatment", f.treatment);
        updateFormField("cptCodes", f.cptCodes);
        updateFormField("diagnosis", f.diagnosis);
        updateFormField("patientHistory", f.patientHistory);
        updateFormField("relevantHistory", f.relevantHistory);
      }
      // The restored fields wait in the sidebar form; the skeleton shows in
      // the assistant until the report lands.
      setActiveFormTab("chat");

      setSavedSheetOpen(false);

      restoreTimerRef.current = setTimeout(() => {
        restoreTimerRef.current = null;
        // Rebuilds the artifact message from the saved JSON if the stored
        // text is unusable, so the artifact always re-renders completely.
        const restored = restoredChatMessages(saved);
        chat.setMessages(restored);
        setChatMessages(restored);
        setResponseReady(true);
        setIsRestoring(false);
        // Land on the rendered report. The Output panel mounts fresh, so it
        // opens scrolled to the top with Request Overview active in the TOC.
        setActiveFormTab("output");
        toast.success("Query re-applied");
      }, 450);
    },
    [
      chat,
      setChatMessages,
      setSourcesForMessages,
      setChatInput,
      setResponseReady,
      setLastQueryOrigin,
      updateFormField,
      setActiveFormTab,
    ],
  );

  // Never leave a dangling restore timer (or a stuck skeleton) on unmount.
  useEffect(() => {
    return () => {
      if (restoreTimerRef.current) clearTimeout(restoreTimerRef.current);
    };
  }, []);

  const isProcessing = chat.isLoading || intermediateStepsLoading || isLoading;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <ErrorNotificationManager errors={errors} onRetry={retryError} onDismiss={dismissError} />

      <PriorAuthTabs />

      <RequestFormFlyout
        open={formFlyoutOpen}
        onClose={() => setFormFlyoutOpen(false)}
      >
        <PriorAuthFormPanel
          guidelinesOptions={guidelinesOptions}
          isProcessing={isProcessing}
          onGenerate={handleGenerateAuth}
          onCancel={isProcessing ? handleStop : clearChat}
        />
      </RequestFormFlyout>

      <SavedQueriesPalette
        open={savedSheetOpen}
        onOpenChange={(open) => {
          setSavedSheetOpen(open);
          if (!open) setPendingSave(false);
        }}
        onReapply={handleReapply}
        pendingSave={pendingSave}
        onSaveCurrent={handleSaveQuery}
      />

      <div className="flex-1 overflow-hidden">
        {(activeFormTab === "pre-auth" || activeFormTab === "chat" || activeFormTab === "input") && (
          <LayoutGroup>
            {/* The chat reads best at a comfortable line length, so it sits in a
                centred column rather than spanning the whole view. Keep
                max-w in step with the tab bar in PriorAuthTabs. */}
            <div className="h-full w-full max-w-[960px] mx-auto flex flex-col p-4 md:p-6 overflow-hidden relative">
              <PriorAuthChatPanel
                messages={chat.messages}
                sourcesForMessages={sourcesForMessages}
                isProcessing={isProcessing}
                isRestoring={isRestoring}
                onSubmit={handleChatInputSubmit}
                onStop={handleStop}
                onClear={clearChat}
                canSave={canSave}
                saved={alreadySaved}
                onSaveQuery={handleSaveQuery}
                onNoteQuery={handleNoteQuery}
                onStartGuide={() => startGuide()}
                extraTurns={a2uiTurns.map((turn) => ({
                  key: turn.id,
                  afterIndex: turn.afterIndex,
                  node: (
                    <A2uiChatTurn
                      turn={turn}
                      surface={turn.surfaceId ? a2uiSurfaces[turn.surfaceId] : undefined}
                      optionSources={optionSources}
                      onDataChange={(pointer, value) => {
                        if (turn.surfaceId) handleA2uiDataChange(turn.surfaceId, pointer, value);
                      }}
                      onAction={(action) => handleA2uiAction(turn.id, action)}
                    />
                  ),
                }))}
              />
            </div>
          </LayoutGroup>
        )}

        {activeFormTab === "output" && (
          <PriorAuthOutputPanel
            messages={chat.messages}
            isProcessing={isProcessing}
            canSave={canSave}
            saved={alreadySaved}
            onSaveQuery={handleSaveQuery}
          />
        )}
      </div>
    </div>
  );
}
