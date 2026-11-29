/**
 * The prior-auth request form as A2UI surfaces.
 *
 * Two shapes share the same field components, so both look exactly like the
 * sidebar form:
 *
 *  - the whole form, prefilled -- built server-side from a typed note, and as
 *    the review step that ends the guided flow;
 *  - the guided flow (`guidedStepMessages`), one step at a time, in the form's
 *    order.
 *
 * The layout follows the sidebar form -- top to bottom, left to right:
 *
 *   Guidelines | State
 *   Pre-Auth Request | CPT/HCPCS
 *   Diagnosis
 *   Patient(s) Medical History
 *   Relevant Medical History
 *   [Generate Authorization] [Edit in form]
 */

import type { QueryFields } from "@/lib/priorAuth/serializeQuery";
import {
  A2UI_VERSION,
  PRIOR_AUTH_CATALOG_ID,
  type ComponentNode,
  type ServerMessage,
} from "./protocol";

export const REQUEST_FIELD_ORDER = [
  "guidelines",
  "state",
  "treatment",
  "cptCodes",
  "diagnosis",
  "patientHistory",
  "relevantHistory",
] as const satisfies readonly (keyof QueryFields)[];

/** Action names the request form's buttons send. */
export const ACTIONS = {
  generate: "generate_authorization",
  openInForm: "open_in_form",
  guideNext: "guide_next",
} as const;

const MODEL_ROOT = "/request";
const p = (field: keyof QueryFields) => ({ "@path": `${MODEL_ROOT}/${field}` });

/** Every field, bound -- the context the full form's buttons send back. */
const FIELD_CONTEXT = Object.fromEntries(REQUEST_FIELD_ORDER.map((f) => [f, p(f)]));

/** The seven field components, keyed by component id. */
const FIELD_NODES: Record<string, ComponentNode> = {
  guidelines: {
    id: "guidelines",
    component: "RequestSelect",
    label: "Guidelines",
    options: "guidelines",
    placeholder: "medicare or commercial",
    value: p("guidelines"),
    "@metadata": { fieldIcon: "guidelines" },
    "@checks": [
      {
        condition: { "@call": "required", args: { value: p("guidelines") } },
        message: "Choose Medicare or Commercial guidelines.",
      },
    ],
  },
  state: {
    id: "state",
    component: "RequestSelect",
    label: "State",
    options: "states",
    placeholder: "FL, CA, NY, etc.",
    value: p("state"),
    disabled: { "@call": "equals", args: { a: p("guidelines"), b: "Commercial" } },
    "@metadata": { fieldIcon: "state" },
  },
  treatment: {
    id: "treatment",
    component: "RequestCreatableSelect",
    label: "Pre-Auth Request",
    options: "procedures",
    placeholder: "arthroscopy, knee replacement, etc.",
    helperText: "Can't find what you're looking for? Type to create a new option",
    value: p("treatment"),
    "@metadata": { fieldIcon: "treatment" },
  },
  cpt: {
    id: "cpt",
    component: "TextField",
    label: "CPT/HCPCS",
    variant: "shortText",
    placeholder: "29881, 29880, 27447",
    value: p("cptCodes"),
    "@metadata": { fieldIcon: "cpt" },
  },
  diagnosis: {
    id: "diagnosis",
    component: "TextField",
    label: "Diagnosis",
    variant: "longText",
    placeholder: "knee pain",
    value: p("diagnosis"),
    "@metadata": { fieldIcon: "diagnosis" },
  },
  patient_history: {
    id: "patient_history",
    component: "TextField",
    label: "Patient(s) Medical History",
    variant: "longText",
    placeholder: "knee swelling for over 3 weeks.",
    value: p("patientHistory"),
    "@metadata": { fieldIcon: "history" },
  },
  relevant_history: {
    id: "relevant_history",
    component: "TextField",
    label: "Relevant Medical History",
    variant: "longText",
    placeholder: "previous knee pain, swelling, etc.",
    value: p("relevantHistory"),
    "@metadata": { fieldIcon: "relevantHistory" },
  },
};

const text = (id: string, value: string, variant: "body" | "caption" = "body"): ComponentNode => ({
  id,
  component: "Text",
  variant,
  text: value,
});

const button = (
  id: string,
  label: string,
  name: string,
  context: Record<string, unknown>,
  opts: { primary?: boolean; grow?: boolean; icon?: "send" | "next" } = {},
): ComponentNode[] => [
  text(`${id}_label`, label),
  {
    id,
    component: "Button",
    variant: opts.primary ? "primary" : "default",
    ...(opts.grow ? { weight: 1 } : {}),
    ...(opts.icon ? { "@metadata": { icon: opts.icon } } : {}),
    child: `${id}_label`,
    action: { event: { name, context } },
  },
];

export const NOTE_INTRO =
  "I read your note and filled in the request. Check each field, then generate the authorization.";
export const REVIEW_INTRO =
  "Here's your request. Check each field, then generate the authorization.";

export function requestFormComponents(intro: string = NOTE_INTRO): ComponentNode[] {
  return [
    {
      id: "root",
      component: "Column",
      children: ["intro", "row_payer", "row_procedure", "diagnosis", "patient_history", "relevant_history", "actions"],
    },
    text("intro", intro),
    { id: "row_payer", component: "Row", children: ["guidelines", "state"] },
    FIELD_NODES.guidelines,
    FIELD_NODES.state,
    { id: "row_procedure", component: "Row", children: ["treatment", "cpt"] },
    FIELD_NODES.treatment,
    FIELD_NODES.cpt,
    FIELD_NODES.diagnosis,
    FIELD_NODES.patient_history,
    FIELD_NODES.relevant_history,
    { id: "actions", component: "Row", justify: "start", children: ["generate_btn", "edit_btn"] },
    ...button("generate_btn", "Generate Authorization", ACTIONS.generate, FIELD_CONTEXT, {
      primary: true,
      grow: true,
      icon: "send",
    }),
    ...button("edit_btn", "Edit in form", ACTIONS.openInForm, FIELD_CONTEXT),
  ];
}

function seededModel(fields: Partial<QueryFields>) {
  return { request: Object.fromEntries(REQUEST_FIELD_ORDER.map((f) => [f, fields[f] ?? ""])) };
}

/**
 * The full message sequence for a prefilled request form: create the surface
 * (seeding the data model with the values), then send its components.
 */
export function buildRequestFormMessages(
  fields: Partial<QueryFields>,
  surfaceId: string,
  intro: string = NOTE_INTRO,
): ServerMessage[] {
  return [
    {
      version: A2UI_VERSION,
      createSurface: { surfaceId, catalogId: PRIOR_AUTH_CATALOG_ID, dataModel: seededModel(fields) },
    },
    {
      version: A2UI_VERSION,
      updateComponents: { surfaceId, components: requestFormComponents(intro) },
    },
  ];
}

/* ------------------------------ Guided flow ------------------------------ */

export interface GuidedStep {
  /** Short name shown in the step header. */
  title: string;
  /** What the assistant asks. */
  prompt: string;
  /** Field component ids, laid out left to right (two share a row). */
  fieldIds: (keyof typeof FIELD_NODES)[];
  /** Model fields this step collects, in order. */
  fields: (keyof QueryFields)[];
}

/** The form, one step per row, in its own order. */
export const GUIDED_STEPS: readonly GuidedStep[] = [
  {
    title: "Payer",
    prompt: "Let's build your request. First, which guidelines should I screen against, and for which state?",
    fieldIds: ["guidelines", "state"],
    fields: ["guidelines", "state"],
  },
  {
    title: "Procedure",
    prompt: "What procedure or service needs authorization? Add the CPT/HCPCS codes if you have them.",
    fieldIds: ["treatment", "cpt"],
    fields: ["treatment", "cptCodes"],
  },
  {
    title: "Diagnosis",
    prompt: "What's the diagnosis? Include ICD-10 codes if you have them.",
    fieldIds: ["diagnosis"],
    fields: ["diagnosis"],
  },
  {
    title: "Patient history",
    prompt: "Tell me about the patient's medical history: symptoms, how long, and what's been tried.",
    fieldIds: ["patient_history"],
    fields: ["patientHistory"],
  },
  {
    title: "Relevant history",
    prompt: "Anything else relevant, such as imaging, prior surgery or failed treatments? Leave it blank if not.",
    fieldIds: ["relevant_history"],
    fields: ["relevantHistory"],
  },
];

/**
 * One guided step as a surface: the assistant's question, the step's fields
 * (seeded with whatever the request already holds), and Continue. Continue
 * sends only this step's fields; the last step's says "Review request".
 */
export function guidedStepMessages(
  stepIndex: number,
  fields: Partial<QueryFields>,
  surfaceId: string,
): ServerMessage[] {
  const step = GUIDED_STEPS[stepIndex];
  if (!step) throw new Error(`A2UI: no guided step ${stepIndex}`);
  const last = stepIndex === GUIDED_STEPS.length - 1;
  const fieldBlock = step.fieldIds.length > 1 ? ["step_row"] : [...step.fieldIds];
  const context = Object.fromEntries(step.fields.map((f) => [f, p(f)]));

  const components: ComponentNode[] = [
    { id: "root", component: "Column", children: ["prompt", ...fieldBlock, "actions"] },
    text("prompt", step.prompt),
    ...(step.fieldIds.length > 1
      ? [{ id: "step_row", component: "Row", children: [...step.fieldIds] } as ComponentNode]
      : []),
    ...step.fieldIds.map((id) => FIELD_NODES[id]),
    { id: "actions", component: "Row", justify: "start", children: ["next_btn"] },
    ...button("next_btn", last ? "Review request" : "Continue", ACTIONS.guideNext, context, {
      primary: true,
      icon: "next",
    }),
  ];

  return [
    {
      version: A2UI_VERSION,
      createSurface: {
        surfaceId,
        catalogId: PRIOR_AUTH_CATALOG_ID,
        dataModel: seededModel(fields),
        metadata: { guidedStep: stepIndex, guidedSteps: GUIDED_STEPS.length },
      },
    },
    { version: A2UI_VERSION, updateComponents: { surfaceId, components } },
  ];
}

/**
 * Read fields back out of an action's resolved context. Only keys present in
 * the context are returned (a guided step sends just its own). Anything that
 * is not a string becomes "" so a malformed context cannot inject structure
 * into the serialized query.
 */
export function partialFieldsFromContext(context: Record<string, unknown>): Partial<QueryFields> {
  const out: Partial<QueryFields> = {};
  for (const f of REQUEST_FIELD_ORDER) {
    if (!(f in context)) continue;
    const v = context[f];
    out[f] = typeof v === "string" ? v : "";
  }
  if (out.guidelines === "Commercial") out.state = "";
  return out;
}

/** All seven fields from a full form's action context. */
export function fieldsFromContext(context: Record<string, unknown>): QueryFields {
  const partial = partialFieldsFromContext(context);
  const out = {} as QueryFields;
  for (const f of REQUEST_FIELD_ORDER) out[f] = partial[f] ?? "";
  return out;
}
