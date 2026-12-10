/**
 * A2UI v1.0 (https://a2ui.org/specification/v1.0-a2ui/) -- the subset this app
 * speaks.
 *
 * An agent describes UI as a stream of JSON messages, each carrying
 * `"version": "1.0"` and exactly one operation. The renderer keeps one
 * "surface" per `surfaceId`: a flat component list (an adjacency list rooted
 * at the component whose id is "root") plus a JSON data model the inputs bind
 * to with `{"@path": "/json/pointer"}`. A Button's action comes back to the
 * agent as an `action` message whose `context` bindings are resolved to the
 * values at click time.
 *
 * Kept free of React so the server can build messages with the same types the
 * client renders from.
 */

export const A2UI_VERSION = "1.0" as const;

/** MIME type for A2UI payloads carried inside another transport (A2A DataPart). */
export const A2UI_MIME_TYPE = "application/a2ui+json" as const;

/**
 * The app's catalog. It extends the basic catalog's layout/text/input set with
 * the prior-auth form's own controls (the react-select dropdowns), so the
 * agent places exactly the elements the sidebar form uses. See `catalog.ts`.
 */
export const PRIOR_AUTH_CATALOG_ID =
  "https://notedoctor.ai/a2ui/catalogs/prior-auth/v1.0/catalog.json" as const;

/* ----------------------------- Dynamic values ---------------------------- */

/** `{"@path": "/a/b"}` -- an RFC 6901 JSON Pointer into the surface model. */
export interface PathBinding {
  "@path": string;
}

/** `{"@call": "required", "args": {...}}` -- a catalog function call. */
export interface FunctionCall {
  "@call": string;
  args?: Record<string, DynamicValue>;
}

export type DynamicValue =
  | string
  | number
  | boolean
  | null
  | string[]
  | PathBinding
  | FunctionCall;

/* ------------------------------- Components ------------------------------ */

export interface Check {
  condition: DynamicValue;
  message: string;
}

/** One entry of an `updateComponents` list. */
export interface ComponentNode {
  id: string;
  component: string;
  "@catalogId"?: string;
  "@metadata"?: Record<string, unknown>;
  "@checks"?: Check[];
  [prop: string]: unknown;
}

export interface ButtonAction {
  event?: { name: string; context?: Record<string, DynamicValue> };
}

/* -------------------------------- Messages ------------------------------- */

export interface CreateSurface {
  surfaceId: string;
  catalogId?: string;
  sendDataModel?: boolean;
  components?: ComponentNode[];
  dataModel?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export interface UpdateComponents {
  surfaceId: string;
  components: ComponentNode[];
}

export interface UpdateDataModel {
  surfaceId: string;
  path?: string;
  value: unknown;
}

export interface DeleteSurface {
  surfaceId: string;
}

export type ServerMessage =
  | { version: typeof A2UI_VERSION; createSurface: CreateSurface }
  | { version: typeof A2UI_VERSION; updateComponents: UpdateComponents }
  | { version: typeof A2UI_VERSION; updateDataModel: UpdateDataModel }
  | { version: typeof A2UI_VERSION; deleteSurface: DeleteSurface };

/** Renderer -> agent: a Button was pressed. */
export interface ActionMessage {
  version: typeof A2UI_VERSION;
  action: {
    name: string;
    surfaceId: string;
    sourceComponentId: string;
    timestamp: string;
    context: Record<string, unknown>;
  };
}

/** How A2UI rides inside a JSON response: an A2A-style DataPart. */
export interface A2uiDataPart {
  kind: "data";
  metadata: { mimeType: typeof A2UI_MIME_TYPE };
  data: ServerMessage[];
}

export function dataPart(messages: ServerMessage[]): A2uiDataPart {
  return { kind: "data", metadata: { mimeType: A2UI_MIME_TYPE }, data: messages };
}

export function isPathBinding(v: unknown): v is PathBinding {
  return !!v && typeof v === "object" && typeof (v as PathBinding)["@path"] === "string";
}

export function isFunctionCall(v: unknown): v is FunctionCall {
  return !!v && typeof v === "object" && typeof (v as FunctionCall)["@call"] === "string";
}
