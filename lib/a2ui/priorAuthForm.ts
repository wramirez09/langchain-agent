/**
 * The prior-auth request form as an A2UI surface.
 *
 * Built server-side from fields extracted out of a de-identified note, and
 * rendered in the chat by `components/a2ui/A2uiSurface`. The layout follows
 * the sidebar form exactly -- top to bottom, left to right:
 *
 *   Guidelines | State
 *   Pre-Auth Request | CPT/HCPCS
 *   Diagnosis
 *   Patient(s) Medical History
 *   Relevant Medical History
 *   [Generate Authorization] [Edit in form]
 *
 * so a clinician reviewing the prefilled values reads them in the order they
 * would have typed them.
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
} as const;

const MODEL_ROOT = "/request";
const p = (field: keyof QueryFields) => ({ "@path": `${MODEL_ROOT}/${field}` });

/** Every field, bound -- the context both buttons send back. */
const FIELD_CONTEXT = Object.fromEntries(REQUEST_FIELD_ORDER.map((f) => [f, p(f)]));

export function requestFormComponents(): ComponentNode[] {
  return [
    {
      id: "root",
      component: "Column",
      children: ["intro", "row_payer", "row_procedure", "diagnosis", "patient_history", "relevant_history", "actions"],
    },
    {
      id: "intro",
      component: "Text",
      variant: "body",
      text: "I read your note and filled in the request. Check each field, then generate the authorization.",
    },

    // Row 1: Guidelines | State
    { id: "row_payer", component: "Row", children: ["guidelines", "state"] },
    {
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
    {
      id: "state",
      component: "RequestSelect",
      label: "State",
      options: "states",
      placeholder: "FL, CA, NY, etc.",
      value: p("state"),
      disabled: { "@call": "equals", args: { a: p("guidelines"), b: "Commercial" } },
      "@metadata": { fieldIcon: "state" },
    },

    // Row 2: Pre-Auth Request | CPT/HCPCS
    { id: "row_procedure", component: "Row", children: ["treatment", "cpt"] },
    {
      id: "treatment",
      component: "RequestCreatableSelect",
      label: "Pre-Auth Request",
      options: "procedures",
      placeholder: "arthroscopy, knee replacement, etc.",
      helperText: "Can't find what you're looking for? Type to create a new option",
      value: p("treatment"),
      "@metadata": { fieldIcon: "treatment" },
    },
    {
      id: "cpt",
      component: "TextField",
      label: "CPT/HCPCS",
      variant: "shortText",
      placeholder: "29881, 29880, 27447",
      value: p("cptCodes"),
      "@metadata": { fieldIcon: "cpt" },
    },

    {
      id: "diagnosis",
      component: "TextField",
      label: "Diagnosis",
      variant: "longText",
      placeholder: "knee pain",
      value: p("diagnosis"),
      "@metadata": { fieldIcon: "diagnosis" },
    },
    {
      id: "patient_history",
      component: "TextField",
      label: "Patient(s) Medical History",
      variant: "longText",
      placeholder: "knee swelling for over 3 weeks.",
      value: p("patientHistory"),
      "@metadata": { fieldIcon: "history" },
    },
    {
      id: "relevant_history",
      component: "TextField",
      label: "Relevant Medical History",
      variant: "longText",
      placeholder: "previous knee pain, swelling, etc.",
      value: p("relevantHistory"),
      "@metadata": { fieldIcon: "relevantHistory" },
    },

    { id: "actions", component: "Row", justify: "start", children: ["generate_btn", "edit_btn"] },
    { id: "generate_label", component: "Text", text: "Generate Authorization" },
    {
      id: "generate_btn",
      component: "Button",
      variant: "primary",
      weight: 1,
      child: "generate_label",
      action: { event: { name: ACTIONS.generate, context: FIELD_CONTEXT } },
    },
    { id: "edit_label", component: "Text", text: "Edit in form" },
    {
      id: "edit_btn",
      component: "Button",
      variant: "default",
      child: "edit_label",
      action: { event: { name: ACTIONS.openInForm, context: FIELD_CONTEXT } },
    },
  ];
}

/**
 * The full message sequence for a prefilled request form: create the surface
 * (seeding the data model with the extracted values), then send its
 * components.
 */
export function buildRequestFormMessages(
  fields: Partial<QueryFields>,
  surfaceId: string,
): ServerMessage[] {
  const request = Object.fromEntries(REQUEST_FIELD_ORDER.map((f) => [f, fields[f] ?? ""]));
  return [
    {
      version: A2UI_VERSION,
      createSurface: {
        surfaceId,
        catalogId: PRIOR_AUTH_CATALOG_ID,
        dataModel: { request },
      },
    },
    {
      version: A2UI_VERSION,
      updateComponents: { surfaceId, components: requestFormComponents() },
    },
  ];
}

/**
 * Read the seven fields back out of an action's resolved context. Anything
 * that is not a string becomes "" so a malformed context cannot inject
 * structure into the serialized query.
 */
export function fieldsFromContext(context: Record<string, unknown>): QueryFields {
  const out = {} as QueryFields;
  for (const f of REQUEST_FIELD_ORDER) {
    const v = context[f];
    out[f] = typeof v === "string" ? v : "";
  }
  // Same rule as the sidebar form: State does not apply to Commercial.
  if (out.guidelines === "Commercial") out.state = "";
  return out;
}
