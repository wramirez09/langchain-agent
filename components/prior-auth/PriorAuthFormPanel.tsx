"use client";

import React, { useEffect, useId, useMemo, useRef } from "react";
import { motion } from "framer-motion";
import { Send, LoaderCircle, Info } from "lucide-react";
import { FIELD_ICONS, type FieldIconKey } from "@/components/prior-auth/fieldIcons";
import Select from "react-select";
import CreatableSelect from "react-select/creatable";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { GuidelinesToggle } from "@/components/prior-auth/GuidelinesToggle";
import { ReviewItemChips, StatusBadge } from "@/components/prior-auth/ReviewItems";
import { cn } from "@/utils/cn";
import { data as stateData } from "@/app/agents/metaData/states";
import { ncdOptions } from "@/data/ncdOptions";
import { type SelectOption } from "@/data/selectOptions";
import {
  appendReviewItem,
  reviewItemCaret,
  reviewItemStates,
} from "@/lib/priorAuth/reviewItems";
import { usePriorAuthForm, usePriorAuthUi } from "@/components/providers/PriorAuthProvider";

function FieldIcon({ field }: { field: FieldIconKey }) {
  const { Icon, color } = FIELD_ICONS[field];
  return <Icon size={13} color={color} strokeWidth={1} />;
}

const stateOptions = stateData.map((s) => ({ value: s.description, label: s.description }));

// react-select paints through emotion, so the Tailwind tokens never reach it.
// CSS custom properties do resolve inside these style objects, so the control
// follows the theme with no JS theme detection and no re-render on switch.
// The surface keys matter: without an explicit backgroundColor, react-select
// falls back to its own white and the control stays light on Theme B.
const selectStyles = {
  control: (base: any, state: any) => ({
    ...base,
    minHeight: "36px",
    fontSize: "14px",
    backgroundColor: "hsl(var(--card))",
    borderColor: state.isFocused ? "hsl(var(--ring))" : "hsl(var(--border))",
    borderRadius: "8px",
    color: "hsl(var(--foreground))",
    boxShadow: state.isFocused ? "0 0 0 1px hsl(var(--ring))" : "none",
    "&:hover": { borderColor: "hsl(var(--primary) / 0.5)" },
  }),
  placeholder: (base: any) => ({ ...base, color: "hsl(var(--muted-foreground))" }),
  // globals.css forces <input> to 16px !important, but react-select sizes the input from a
  // hidden copy of the text at the control's 14px, so typed text outgrew its box and
  // scrolled left. Measure at 16px and let the input fill the row.
  input: (base: any) => ({
    ...base,
    color: "hsl(var(--foreground))",
    fontSize: "16px",
    gridTemplateColumns: "0 1fr",
  }),
  singleValue: (base: any) => ({ ...base, color: "hsl(var(--foreground))" }),
  multiValue: (base: any) => ({ ...base, backgroundColor: "hsl(var(--muted))" }),
  multiValueLabel: (base: any) => ({ ...base, color: "hsl(var(--foreground))" }),
  menu: (base: any) => ({
    ...base,
    borderRadius: "8px",
    overflow: "hidden",
    backgroundColor: "hsl(var(--popover))",
    border: "1px solid hsl(var(--border))",
  }),
  option: (base: any, state: any) => ({
    ...base,
    backgroundColor: state.isSelected
      ? "hsl(var(--primary))"
      : state.isFocused
        ? "hsl(var(--accent))"
        : "transparent",
    color: state.isSelected
      ? "hsl(var(--primary-foreground))"
      : "hsl(var(--popover-foreground))",
  }),
  dropdownIndicator: (base: any) => ({ ...base, color: "hsl(var(--muted-foreground))" }),
  clearIndicator: (base: any) => ({ ...base, color: "hsl(var(--muted-foreground))" }),
  indicatorSeparator: (base: any) => ({ ...base, backgroundColor: "hsl(var(--border))" }),
};

interface PriorAuthFormPanelProps {
  guidelinesOptions: SelectOption[];
  isProcessing: boolean;
  isLayoutSwapped: boolean;
  onGenerate: () => void;
  onCancel: () => void;
  /**
   * The latest report's missing items (`latestMissingItems`). Offered as
   * chips under Diagnosis and counted beside its label. Pass `[]` while a run
   * is in flight.
   */
  reviewItems?: string[];
}

const NO_REVIEW_ITEMS: string[] = [];

export function PriorAuthFormPanel({
  guidelinesOptions,
  isProcessing,
  isLayoutSwapped,
  onGenerate,
  onCancel,
  reviewItems = NO_REVIEW_ITEMS,
}: PriorAuthFormPanelProps) {
  const { formFields, updateFormField, openAccordions, setOpenAccordions } = usePriorAuthForm();
  const { activeFormTab, focusTarget, setFocusTarget } = usePriorAuthUi();
  // react-select numbers its instances with a module counter, which differs
  // between the server render and hydration. useId is stable across both.
  const selectId = useId();

  const patientHistoryRef = useRef<HTMLDivElement>(null);
  const relevantHistoryRef = useRef<HTMLDivElement>(null);
  const diagnosisRef = useRef<HTMLDivElement>(null);
  const diagnosisInputRef = useRef<HTMLTextAreaElement>(null);
  // Caret to restore once a chip's line has landed in the textarea.
  const pendingCaretRef = useRef<number | null>(null);

  // What the review asks for is answered under Diagnosis: the items define
  // the condition being screened (how long, what it is not caused by), so
  // that is where a reviewer looks for them.
  const diagnosis = formFields.diagnosis;
  const reviewStates = useMemo(
    () => reviewItemStates(diagnosis, reviewItems),
    [diagnosis, reviewItems],
  );
  const outstanding = reviewStates.filter((s) => s !== "done").length;
  const history = formFields.patientHistory;
  const historyOpen = openAccordions.includes("patient-history");
  const historyPreview = history.replace(/\s+/g, " ").trim();

  const handleGuidelinesChange = (value: string) => {
    updateFormField("guidelines", value);
    if (value === "Commercial") updateFormField("state", "");
  };

  const handleReviewItem = (index: number) => {
    if (reviewStates[index] === "open") {
      const next = appendReviewItem(diagnosis, reviewItems[index]);
      pendingCaretRef.current = next.length;
      updateFormField("diagnosis", next);
      return;
    }
    // Already in the text: jump to its line rather than add it twice.
    const caret = reviewItemCaret(diagnosis, reviewItems, index);
    const el = diagnosisInputRef.current;
    el?.focus();
    el?.setSelectionRange(caret, caret);
  };

  // Put the caret after the colon of the line a chip just added. Runs after
  // the new value is in the DOM; setting it in the click handler would be
  // undone by the re-render.
  useEffect(() => {
    const caret = pendingCaretRef.current;
    if (caret === null) return;
    pendingCaretRef.current = null;
    const el = diagnosisInputRef.current;
    el?.focus();
    el?.setSelectionRange(caret, caret);
  }, [diagnosis]);

  // "Add Missing Details" on the Report tab lands here: bring Diagnosis and
  // its review items into view and focus it. The timer lets the tab's panels
  // lay out first; the request is cleared when it runs.
  useEffect(() => {
    if (focusTarget !== "diagnosis") return;
    const timer = setTimeout(() => {
      diagnosisRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      diagnosisInputRef.current?.focus({ preventScroll: true });
      setFocusTarget(null);
    }, 200);
    return () => clearTimeout(timer);
  }, [focusTarget, setFocusTarget]);

  return (
    <motion.div
      layout
      transition={{ duration: 0.3, ease: [0.4, 0, 0.2, 1] }}
      className={cn(
        "flex flex-col flex-1 min-h-0 bg-card rounded-lg border border-border panel-shadow overflow-hidden",
        activeFormTab !== "pre-auth" && "hidden md:flex",
        isLayoutSwapped && "md:order-2"
      )}
    >
      <div className="px-6 pt-6 pb-2 flex-shrink-0 bottom-1 border-b border-border mb-2">
        <h3 className="text-sm font-semibold text-foreground">Request Details</h3>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-4 pt-2 space-y-5">
        {/* Two columns only from xl. The Guidelines toggle shows both choices
            side by side and needs ~185px; at lg this ~30%-width panel gives
            each column ~145px, which would clip "Commercial". */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <div>
            {/* A div, not a label: the radiogroup takes its name from this
                id, and a <label> would forward clicks on the text to the
                tooltip button, its only labelable descendant. */}
            <div
              id={`${selectId}-guidelines-label`}
              className="flex items-center gap-1.5 text-xs text-foreground-soft mb-1.5"
            >
              <FieldIcon field="guidelines" />
              Guidelines
              <TooltipProvider delayDuration={150}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label="About guidelines selection"
                      className="ml-auto inline-flex items-center text-faint hover:text-blue-600 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-full"
                    >
                      <Info size={13} strokeWidth={1.75} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent
                    side="top"
                    align="end"
                    style={{ maxWidth: 260 }}
                    className="whitespace-normal break-words text-xs leading-relaxed"
                  >
                    <p className="font-semibold mb-1">Choosing a guideline set</p>
                    <p>
                      Select <span className="font-medium">Medicare</span> to screen against
                      national and local coverage determinations (NCD/LCD) for traditional
                      Medicare. Choose <span className="font-medium">Commercial</span> to screen
                      against private payer medical policies. Your choice sets which coverage
                      criteria the agent applies and which fields (like State for LCDs) are
                      relevant to the prior authorization readiness check.
                    </p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
            <GuidelinesToggle
              options={guidelinesOptions}
              value={formFields.guidelines}
              onChange={handleGuidelinesChange}
              labelledBy={`${selectId}-guidelines-label`}
            />
          </div>
          <div>
            <label className="flex items-center gap-1.5 text-xs text-foreground-soft mb-1.5">
              <FieldIcon field="state" />
              State
            </label>
            <Select
              isClearable
              isDisabled={formFields.guidelines === "Commercial"}
              options={stateOptions}
              value={stateOptions.find(opt => opt.value === formFields.state) || null}
              onChange={(v) => updateFormField("state", v?.value ?? "")}
              instanceId={`${selectId}-state`}
              placeholder="FL, CA, NY, etc."
              classNamePrefix="react-select"
              styles={{
                ...selectStyles,
                control: (base: any, state: any) => ({
                  ...selectStyles.control(base, state),
                  opacity: formFields.guidelines === "Commercial" ? 0.5 : 1,
                  cursor: formFields.guidelines === "Commercial" ? "not-allowed" : "default",
                }),
              }}
            />
            {formFields.guidelines === "Commercial" && (
              <p className="text-xs text-muted-foreground mt-1">
                State selection not required for Commercial guidelines
              </p>
            )}
          </div>
        </div>

        {/* Two columns only from lg (desktop). This grid lives inside a
            ~30%-width panel; any narrower and the selects truncate to
            "Select." */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div>
            <label className="flex items-center gap-1.5 text-xs text-foreground-soft mb-1.5">
              <FieldIcon field="treatment" />
              Pre-Auth Request
            </label>
            <CreatableSelect
              isClearable
              options={ncdOptions}
              value={formFields.treatment ? { value: formFields.treatment, label: formFields.treatment } : null}
              onChange={(v) => updateFormField("treatment", v?.value ?? "")}
              instanceId={`${selectId}-treatment`}
              placeholder="arthroscopy, knee replacement, etc."
              classNamePrefix="react-select"
              styles={selectStyles}
            />
            <p className="relative text-xs text-faint mt-1">
              <span aria-hidden="true" className="absolute -left-2.5 top-0">*</span>
              Can&apos;t find what you&apos;re looking for? Type to create a new option
            </p>
          </div>
          <div>
            <label className="flex items-center gap-1.5 text-xs text-foreground-soft mb-1.5">
              <FieldIcon field="cpt" />
              CPT/HCPCS
            </label>
            <Input
              placeholder="29881, 29880, 27447"
              value={formFields.cptCodes}
              className="h-9 bg-card border-primary/20 text-foreground focus-visible:ring-primary/30 focus-visible:border-primary/40"
              onChange={(e) => updateFormField("cptCodes", e.target.value)}
            />
          </div>
        </div>

        <div ref={diagnosisRef}>
          <div className="mb-1.5 flex items-center gap-2">
            <label
              htmlFor={`${selectId}-diagnosis`}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-foreground-soft"
            >
              <FieldIcon field="diagnosis" />
              Diagnosis
            </label>
            {reviewItems.length > 0 ? (
              <StatusBadge outstanding={outstanding} done={outstanding === 0} />
            ) : null}
          </div>
          <Textarea
            id={`${selectId}-diagnosis`}
            ref={diagnosisInputRef}
            placeholder="knee pain"
            value={formFields.diagnosis}
            className="min-h-[100px] max-h-[200px] resize-y bg-card border-primary/20 text-foreground focus-visible:ring-primary/30"
            onChange={(e) => updateFormField("diagnosis", e.target.value)}
          />
          {/* Shown open, under the field, as soon as a report asks for something. */}
          <ReviewItemChips
            items={reviewItems}
            states={reviewStates}
            onSelect={handleReviewItem}
          />
        </div>

        <Accordion
          type="multiple"
          className="w-full space-y-2"
          value={openAccordions}
          onValueChange={(value) => {
            setOpenAccordions(value);
            setTimeout(() => {
              if (value.includes('patient-history') && !openAccordions.includes('patient-history')) {
                patientHistoryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }
              if (value.includes('relevant-history') && !openAccordions.includes('relevant-history')) {
                relevantHistoryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }
            }, 150);
          }}
        >
          <AccordionItem value="patient-history" className="border border-border rounded-lg px-3 py-0" ref={patientHistoryRef}>
            <AccordionTrigger className="hover:no-underline py-3 gap-2 min-w-0 text-xs font-semibold text-foreground">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-1.5">
                  <FieldIcon field="history" />
                  Patient(s) Medical History
                </span>
                {/* What's in the field, readable with the row closed. The
                    trigger's min-w-0 is what lets this truncate: without it
                    the button refuses to shrink below the text's width and
                    pushes the status badge out of the card. */}
                {!historyOpen && historyPreview ? (
                  <span
                    data-testid="history-preview"
                    className="block truncate pl-[19px] text-[11.5px] font-normal text-muted-foreground"
                  >
                    {historyPreview}
                  </span>
                ) : null}
              </span>
              <StatusBadge outstanding={0} done={historyPreview.length > 0} />
            </AccordionTrigger>
            <AccordionContent className="pb-3 pt-0">
              <Textarea
                aria-label="Patient(s) Medical History"
                placeholder="knee swelling for over 3 weeks."
                value={formFields.patientHistory}
                className="min-h-[100px] max-h-[200px] resize-y bg-card border-primary/20 text-foreground focus-visible:ring-primary/30"
                onChange={(e) => updateFormField("patientHistory", e.target.value)}
              />
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="relevant-history" className="border border-border rounded-lg px-3 py-0" ref={relevantHistoryRef}>
            <AccordionTrigger className="hover:no-underline py-3 text-xs font-semibold text-foreground">
              <span className="flex items-center gap-1.5">
                <FieldIcon field="relevantHistory" />
                Relevant Medical History
              </span>
            </AccordionTrigger>
            <AccordionContent className="pb-3 pt-0">
              <Textarea
                aria-label="Relevant Medical History"
                placeholder="previous knee pain, swelling, etc."
                value={formFields.relevantHistory}
                className="min-h-[100px] max-h-[200px] resize-y bg-card border-primary/20 text-foreground focus-visible:ring-primary/30"
                onChange={(e) => updateFormField("relevantHistory", e.target.value)}
              />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </div>

      <div className="px-6 pb-1 pt-4 flex-shrink-0 top-1 bg-card border-t border-border">
        <div className="flex items-center gap-3">
          <Button
            size="sm"
            onClick={onGenerate}
            disabled={isProcessing || !formFields.guidelines}
            className="flex-1 h-11 bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm rounded-lg"
          >
            {isProcessing ? (
              <span className="flex items-center gap-2">
                <LoaderCircle className="animate-spin size-4" strokeWidth={1} />
                Generating…
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <Send size={20} strokeWidth={1} />
                Generate Authorization
              </span>
            )}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={onCancel}
            className="h-11 px-4 text-destructive hover:text-destructive hover:bg-destructive/5 font-medium text-sm rounded-lg border border-destructive/20"
          >
            Cancel
          </Button>
        </div>
        <p className="text-center text-xs text-faint mt-3">
          © {new Date().getFullYear()} NoteDoctorAI. All rights reserved.
        </p>
      </div>
    </motion.div>
  );
}
