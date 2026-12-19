"use client";

import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  ReactNode,
} from "react";
import { type Message } from "ai";
import type { DocCheckMap } from "@/lib/priorAuth/docChecks";

// ─── Form ──────────────────────────────────────────────────────────────────

interface FormFields {
  guidelines: string;
  state: string;
  treatment: string;
  cptCodes: string;
  diagnosis: string;
  patientHistory: string;
  relevantHistory: string;
}

interface FormContextState {
  formFields: FormFields;
  openAccordions: string[];
  updateFormField: (field: keyof FormFields, value: string) => void;
  setOpenAccordions: (value: string[]) => void;
  resetForm: () => void;
}

// Medicare is the default guideline set; Commercial is one tap away.
const defaultFormFields: FormFields = {
  guidelines: "Medicare",
  state: "",
  treatment: "",
  cptCodes: "",
  diagnosis: "",
  patientHistory: "",
  relevantHistory: "",
};

// Both history sections in the form panel (its AccordionItem values) start
// open, so their fields are in view without a click.
const defaultOpenAccordions: string[] = ["patient-history", "relevant-history"];

const FormContext = createContext<FormContextState | undefined>(undefined);

function FormProvider({ children }: { children: ReactNode }) {
  const [formFields, setFormFields] = useState<FormFields>(defaultFormFields);
  const [openAccordions, setOpenAccordions] = useState<string[]>(
    defaultOpenAccordions,
  );

  const updateFormField = (field: keyof FormFields, value: string) => {
    setFormFields((prev) => ({ ...prev, [field]: value }));
  };

  const resetForm = () => {
    setFormFields(defaultFormFields);
    setOpenAccordions(defaultOpenAccordions);
  };

  return (
    <FormContext.Provider
      value={{ formFields, openAccordions, updateFormField, setOpenAccordions, resetForm }}
    >
      {children}
    </FormContext.Provider>
  );
}

export function usePriorAuthForm() {
  const ctx = useContext(FormContext);
  if (!ctx) throw new Error("usePriorAuthForm must be used within a PriorAuthProvider");
  return ctx;
}

// ─── Chat ──────────────────────────────────────────────────────────────────

interface ChatContextState {
  chatMessages: Message[];
  chatInput: string;
  isLoading: boolean;
  chatIsLoading: boolean;
  intermediateStepsLoading: boolean;
  sourcesForMessages: Record<string, any>;
  // True only after a backend stream has fully completed (onFinish) for the
  // most recent query. Resets on new query, stop, clear, and page refresh
  // (in-memory state). Drives the export-button enable gate so the button
  // is enabled exactly once "all messages from the BE are in."
  responseReady: boolean;
  // Whether the most recent query originated from the form ("Generate") or the
  // raw chat input. Stamped at submit time and read when saving a query so the
  // saved record knows how to re-apply (restore form fields vs. just chat).
  lastQueryOrigin: "form" | "chat" | null;
  setChatMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  setChatInput: (value: string) => void;
  setIsLoading: (value: boolean) => void;
  setChatIsLoading: (value: boolean) => void;
  setIntermediateStepsLoading: (value: boolean) => void;
  setSourcesForMessages: (sources: Record<string, any>) => void;
  setResponseReady: (value: boolean) => void;
  setLastQueryOrigin: (origin: "form" | "chat" | null) => void;
}

const ChatContext = createContext<ChatContextState | undefined>(undefined);

function ChatProvider({ children }: { children: ReactNode }) {
  const [chatMessages, setChatMessages] = useState<Message[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [chatIsLoading, setChatIsLoading] = useState(false);
  const [intermediateStepsLoading, setIntermediateStepsLoading] = useState(false);
  const [sourcesForMessages, setSourcesForMessages] = useState<Record<string, any>>({});
  const [responseReady, setResponseReady] = useState(false);
  const [lastQueryOrigin, setLastQueryOrigin] = useState<"form" | "chat" | null>(null);

  return (
    <ChatContext.Provider
      value={{
        chatMessages,
        chatInput,
        isLoading,
        chatIsLoading,
        intermediateStepsLoading,
        sourcesForMessages,
        responseReady,
        lastQueryOrigin,
        setChatMessages,
        setChatInput,
        setIsLoading,
        setChatIsLoading,
        setIntermediateStepsLoading,
        setSourcesForMessages,
        setResponseReady,
        setLastQueryOrigin,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
}

export function usePriorAuthChat() {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error("usePriorAuthChat must be used within a PriorAuthProvider");
  return ctx;
}

// ─── Documentation checklist ───────────────────────────────────────────────

interface DocCheckContextState {
  /**
   * Reviewer toggles on the Required Documentation checkboxes, keyed by the
   * artifact's message id → item key (lib/priorAuth/docChecks.docItemKey).
   * Scoping by message id means a new query's artifact starts clean without
   * any reset wiring. Read by the PDF export so downloaded reports reflect
   * what the reviewer checked off on screen.
   */
  docChecks: Record<string, DocCheckMap>;
  setDocCheck: (messageId: string, itemKey: string, checked: boolean) => void;
}

const DocCheckContext = createContext<DocCheckContextState | undefined>(
  undefined,
);

function DocCheckProvider({ children }: { children: ReactNode }) {
  const [docChecks, setDocChecks] = useState<Record<string, DocCheckMap>>({});

  const setDocCheck = useCallback(
    (messageId: string, itemKey: string, checked: boolean) => {
      setDocChecks((prev) => ({
        ...prev,
        [messageId]: { ...prev[messageId], [itemKey]: checked },
      }));
    },
    [],
  );

  const value = useMemo(
    () => ({ docChecks, setDocCheck }),
    [docChecks, setDocCheck],
  );

  return (
    <DocCheckContext.Provider value={value}>
      {children}
    </DocCheckContext.Provider>
  );
}

export function usePriorAuthDocChecks() {
  const ctx = useContext(DocCheckContext);
  if (!ctx)
    throw new Error(
      "usePriorAuthDocChecks must be used within a PriorAuthProvider",
    );
  return ctx;
}

/**
 * Tolerant variant for components that may render outside the provider
 * (e.g. the artifact cards in isolated tests) — returns null instead of
 * throwing, and callers fall back to read-only checkboxes.
 */
export function useOptionalPriorAuthDocChecks() {
  return useContext(DocCheckContext) ?? null;
}

// ─── UI ────────────────────────────────────────────────────────────────────

type FormTab = "pre-auth" | "chat" | "input" | "output";

/**
 * A field another tab asked to bring into view. The Report tab's actions
 * switch tabs and then need a control on the Request tab focused, but that
 * tab's panels are not mounted yet when the button is clicked; the panel that
 * owns the field consumes the request when it mounts and clears it.
 */
export type FocusTarget = "diagnosis" | "chat-input";

interface UiContextState {
  activeFormTab: FormTab;
  setActiveFormTab: (tab: FormTab) => void;
  // Saved-queries palette visibility lives here (not in PriorAuthView) so the
  // sidebar's "Saved" item can open the palette from outside the view tree.
  savedSheetOpen: boolean;
  setSavedSheetOpen: (open: boolean) => void;
  focusTarget: FocusTarget | null;
  setFocusTarget: (target: FocusTarget | null) => void;
}

const UiContext = createContext<UiContextState | undefined>(undefined);

function UiProvider({ children }: { children: ReactNode }) {
  const [activeFormTab, setActiveFormTab] = useState<FormTab>("pre-auth");
  const [savedSheetOpen, setSavedSheetOpen] = useState(false);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  return (
    <UiContext.Provider
      value={{
        activeFormTab,
        setActiveFormTab,
        savedSheetOpen,
        setSavedSheetOpen,
        focusTarget,
        setFocusTarget,
      }}
    >
      {children}
    </UiContext.Provider>
  );
}

export function usePriorAuthUi() {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error("usePriorAuthUi must be used within a PriorAuthProvider");
  return ctx;
}

// ─── Composite ─────────────────────────────────────────────────────────────

export function PriorAuthProvider({ children }: { children: ReactNode }) {
  return (
    <FormProvider>
      <ChatProvider>
        <DocCheckProvider>
          <UiProvider>{children}</UiProvider>
        </DocCheckProvider>
      </ChatProvider>
    </FormProvider>
  );
}

/**
 * Composite hook for callers that still want the unified surface. New code
 * should prefer the granular hooks (usePriorAuthForm / usePriorAuthChat /
 * usePriorAuthUi) so components only re-render on the slice they read.
 */
export function usePriorAuthContext() {
  const form = usePriorAuthForm();
  const chat = usePriorAuthChat();
  const ui = usePriorAuthUi();

  const resetForm = () => {
    form.resetForm();
    chat.setChatInput("");
  };

  return { ...form, ...chat, ...ui, resetForm };
}
