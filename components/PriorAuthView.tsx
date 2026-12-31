"use client";

import { FREE_MONTHS } from "@/lib/billing/freeLimits";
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
import { PriorAuthChatPanel } from "@/components/prior-auth/PriorAuthChatPanel";
import { PriorAuthOutputPanel } from "@/components/prior-auth/PriorAuthOutputPanel";
import { FollowUpDialog } from "@/components/prior-auth/FollowUpDialog";
import { useFollowUpGate } from "@/components/prior-auth/useFollowUpGate";
import { createChatFetchWithRetry } from "@/lib/priorAuth/chatFetchWithRetry";
import { parseQuotaExceeded } from "@/lib/billing/quotaError";
import { openBillingPortal } from "@/lib/billing/openBillingPortal";
import { serializeQuery } from "@/lib/priorAuth/serializeQuery";
import { latestMissingItems } from "@/lib/priorAuth/reviewItems";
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

const NO_REVIEW_ITEMS: string[] = [];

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
    setFocusTarget,
  } = usePriorAuthUi();
  const userId = useCurrentUserId();

  const [isLayoutSwapped, setIsLayoutSwapped] = useState(false);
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

      // Free-plan cap (402 from /api/chat/agents). Not an error the user can
      // retry their way out of: say so plainly and offer the upgrade.
      const quota = parseQuotaExceeded(error);
      if (quota) {
        toast.error(
          quota.expired
            ? `Your ${FREE_MONTHS}-month free plan has ended.`
            : "You’ve used all your free queries this month.",
          {
            description: quota.resetsAt
              ? `Your allowance resets ${new Date(quota.resetsAt).toLocaleString()}. Upgrade to continue now.`
              : "Upgrade to Pro to keep running queries.",
            action: { label: "Upgrade", onClick: () => void openBillingPortal() },
            duration: 15000,
          },
        );
        return;
      }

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

  const sendFormRequest = useCallback(async () => {
    const combined = serializeQuery(formFields, { note: chatInput });
    if (!combined) return;
    const outgoing = deidentify(combined);

    setIsLoading(true);
    setIntermediateStepsLoading(true);
    setResponseReady(false);
    setLastQueryOrigin("form");
    setActiveFormTab("chat");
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
  }, [formFields, chatInput, chat, clearTimeouts, setIsLoading, setIntermediateStepsLoading, setChatInput, setActiveFormTab]);

  /**
   * A de-identified note came back from /api/notes/extract as a serialized
   * query. Fire it exactly like a form submission -- same append, same origin
   * stamp -- so the transcript, the saved-query restore and the artifact all
   * behave identically whether the request was typed or attached.
   */
  const sendNoteQuery = useCallback(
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

  const sendChatQuestion = useCallback(async () => {
    if (!chatInput.trim() || chat.isLoading || intermediateStepsLoading) return;

    const message = deidentify(chatInput.trim());
    setChatInput("");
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
  }, [chatInput, chat, intermediateStepsLoading, clearTimeouts, setChatInput, setIntermediateStepsLoading, setIsLoading]);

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

  const saveCurrentQuery = useCallback(async (
    { updateConversation = false }: { updateConversation?: boolean } = {},
  ): Promise<boolean> => {
    if (!userId || !hasAssistantResponse) return false;
    try {
      const { saveQuery } = await import("@/lib/savedQueries/db");
      const { duplicate, updated } = await saveQuery({
        userId,
        origin: lastQueryOrigin ?? "chat",
        formFields: { ...formFields },
        chatMessages: chat.messages.map((m) => ({ ...m })),
        updateConversation,
      });
      // A save (or de-duped no-op) succeeded — clear any pending state and
      // dismiss the sheet if it was opened solely to free a slot.
      setPendingSave(false);
      setSavedSheetOpen(false);
      toast.success(
        duplicate ? "Already saved" : updated ? "Saved query updated" : "Query saved",
      );
      return true;
    } catch (error) {
      const { QueryLimitReachedError } = await import("@/lib/savedQueries/db");
      if (error instanceof QueryLimitReachedError) {
        // Block-and-replace: surface the list so the user can delete one, then
        // complete the save via the sheet's "Save current query" button.
        setPendingSave(true);
        setSavedSheetOpen(true);
        toast.info("You've saved the max of 5 — delete one to make room.");
        return false;
      }
      toast.error("Could not save query", {
        description: (error as Error)?.message,
      });
      return false;
    }
  }, [userId, hasAssistantResponse, lastQueryOrigin, formFields, chat.messages]);

  const handleSaveQuery = useCallback(() => {
    void saveCurrentQuery();
  }, [saveCurrentQuery]);

  // A fresh conversation for the follow-up prompt's "start new" choices. The
  // form and the typed question are left alone: they are what gets sent next.
  const startNewConversation = useCallback(() => {
    cancelRestore();
    chat.setMessages([]);
    setChatMessages([]);
    setSourcesForMessages({});
    setResponseReady(false);
    setLastQueryOrigin(null);
  }, [cancelRestore, chat, setChatMessages, setSourcesForMessages, setResponseReady, setLastQueryOrigin]);

  // Every new question or request after an answer is a follow-up: hold it
  // until the user says what happens to the last query. Its saves keep one
  // entry per conversation, so answering the prompt on every follow-up
  // doesn't fill Saved with snapshots of the same conversation.
  const saveForFollowUp = useCallback(
    () => saveCurrentQuery({ updateConversation: true }),
    [saveCurrentQuery],
  );
  const followUp = useFollowUpGate({
    hasAnswer: hasAssistantResponse,
    save: saveForFollowUp,
    startNew: startNewConversation,
  });
  const gateFollowUp = followUp.gate;

  // An attached note is a request like the form's, so after an answer it
  // gets the same prompt. Cancel drops the extracted query; the note can be
  // attached again.
  const handleNoteQuery = useCallback(
    (query: string) => {
      if (!query.trim()) return;
      gateFollowUp("request", () => sendNoteQuery(query));
    },
    [gateFollowUp, sendNoteQuery],
  );

  const handleGenerateAuth = useCallback(() => {
    // Guidelines is set from the start (it defaults to Medicare) and a State
    // alone is nothing to screen, so neither counts as a request.
    const { treatment, cptCodes, diagnosis, patientHistory, relevantHistory } = formFields;
    const hasRequest = [treatment, cptCodes, diagnosis, patientHistory, relevantHistory].some(
      (v) => v.trim(),
    );
    if (!hasRequest && !chatInput.trim()) {
      toast.error("Please fill in at least one field before generating.");
      return;
    }
    gateFollowUp("request", sendFormRequest);
  }, [formFields, chatInput, gateFollowUp, sendFormRequest]);

  const handleChatInputSubmit = useCallback(
    (e?: FormEvent) => {
      e?.preventDefault();
      if (!chatInput.trim() || chat.isLoading || intermediateStepsLoading) return;
      gateFollowUp("question", sendChatQuestion);
    },
    [chatInput, chat.isLoading, intermediateStepsLoading, gateFollowUp, sendChatQuestion],
  );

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
        // "pre-auth" is valid on both mobile and desktop layouts.
        setActiveFormTab("pre-auth");
      } else {
        setActiveFormTab("chat");
      }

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

  // What the latest report asks for, offered back under Patient(s) Medical
  // History. Empty while a run is in flight: a newer report is on its way, and
  // re-parsing the artifact on every streamed token is wasted work.
  const reviewItems = useMemo(
    () => (isProcessing ? NO_REVIEW_ITEMS : latestMissingItems(chat.messages)),
    [isProcessing, chat.messages],
  );

  // Report tab → Request tab. The target panel is not mounted yet, so the
  // focus request rides in context and the panel consumes it on mount.
  // "chat" is the conversation on phones and the Request tab on desktop.
  const handleAskFollowUp = useCallback(() => {
    setFocusTarget("chat-input");
    setActiveFormTab("chat");
  }, [setFocusTarget, setActiveFormTab]);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <ErrorNotificationManager errors={errors} onRetry={retryError} onDismiss={dismissError} />

      <PriorAuthTabs
        isLayoutSwapped={isLayoutSwapped}
        setIsLayoutSwapped={setIsLayoutSwapped}
      />

      <FollowUpDialog
        open={followUp.open}
        kind={followUp.kind}
        busy={followUp.busy}
        onChoose={followUp.choose}
        onCancel={followUp.cancel}
      />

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
            <div
              className={`h-full flex flex-col md:grid gap-4 md:gap-6 p-4 md:p-6 overflow-hidden relative ${
                isLayoutSwapped ? "md:grid-cols-[3fr_2fr]" : "md:grid-cols-[2fr_3fr]"
              }`}
            >
              <PriorAuthFormPanel
                guidelinesOptions={guidelinesOptions}
                isProcessing={isProcessing}
                isLayoutSwapped={isLayoutSwapped}
                onGenerate={handleGenerateAuth}
                onCancel={isProcessing ? handleStop : clearChat}
                reviewItems={reviewItems}
              />
              <PriorAuthChatPanel
                messages={chat.messages}
                sourcesForMessages={sourcesForMessages}
                isProcessing={isProcessing}
                isRestoring={isRestoring}
                isLayoutSwapped={isLayoutSwapped}
                onSubmit={handleChatInputSubmit}
                onStop={handleStop}
                onClear={clearChat}
                canSave={canSave}
                saved={alreadySaved}
                onSaveQuery={handleSaveQuery}
                onNoteQuery={handleNoteQuery}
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
            onAskFollowUp={handleAskFollowUp}
          />
        )}
      </div>
    </div>
  );
}
