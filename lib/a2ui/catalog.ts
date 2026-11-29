/**
 * The prior-auth A2UI catalog: which components and functions an agent may
 * place on a surface this app renders. The renderer
 * (`components/a2ui/A2uiSurface`) implements exactly these; anything else is
 * drawn as an "unsupported" placeholder instead of being trusted.
 *
 * Layout, text and the plain inputs follow the v1.0 basic catalog's names and
 * properties. The two dropdowns are app components so the agent gets the same
 * react-select controls the sidebar form uses; their `options` property names
 * an option source the client owns (the user's guideline list, the MAC state
 * list, the procedure list) rather than shipping hundreds of options over the
 * wire.
 */

import { PRIOR_AUTH_CATALOG_ID } from "./protocol";

export const SUPPORTED_CATALOG_IDS = [PRIOR_AUTH_CATALOG_ID] as const;

export const OPTION_SOURCES = ["guidelines", "states", "procedures"] as const;
export type OptionSource = (typeof OPTION_SOURCES)[number];

/** Summary of the catalog, for an agent prompt or the capabilities handshake. */
export const PRIOR_AUTH_CATALOG = {
  catalogId: PRIOR_AUTH_CATALOG_ID,
  protocolVersion: "1.0",
  title: "NoteDoctor prior-auth form",
  instructions:
    "Lay the request out in the sidebar form's order: Guidelines | State, Pre-Auth Request | CPT/HCPCS, " +
    "Diagnosis, Patient(s) Medical History, Relevant Medical History, then the actions. Bind every input " +
    "under /request. Use RequestSelect for Guidelines (options: guidelines) and State (options: states), " +
    "RequestCreatableSelect for the procedure (options: procedures), TextField shortText for CPT/HCPCS and " +
    "longText for the narrative fields.",
  components: {
    Column: ["children"],
    Row: ["children", "justify"],
    Card: ["child"],
    Divider: [],
    Text: ["text", "variant"],
    TextField: ["label", "value", "placeholder", "variant"],
    Button: ["child", "action", "variant"],
    RequestSelect: ["label", "value", "options", "placeholder", "disabled"],
    RequestCreatableSelect: ["label", "value", "options", "placeholder", "helperText"],
  },
  functions: ["required", "not", "and", "or", "equals"],
} as const;
