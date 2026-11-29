/**
 * Renderer-side A2UI state: applies agent messages to surfaces and evaluates
 * dynamic values. Pure functions, no React.
 */

import {
  A2UI_VERSION,
  isFunctionCall,
  isPathBinding,
  type ActionMessage,
  type ButtonAction,
  type ComponentNode,
  type DynamicValue,
  type ServerMessage,
} from "./protocol";
import { getAt, setAt } from "./pointer";

export interface SurfaceState {
  surfaceId: string;
  catalogId?: string;
  components: Record<string, ComponentNode>;
  dataModel: Record<string, unknown>;
}

export type Surfaces = Record<string, SurfaceState>;

/**
 * Apply messages in order. Messages for an unknown surface (other than
 * createSurface), or with another protocol version, are skipped rather than
 * thrown: a renderer must keep working when an agent sends something it does
 * not understand.
 */
export function applyMessages(
  surfaces: Surfaces,
  messages: readonly unknown[],
  supportedCatalogIds: readonly string[],
): Surfaces {
  let next = { ...surfaces };
  for (const raw of messages) {
    if (!raw || typeof raw !== "object") continue;
    const msg = raw as ServerMessage;
    if (msg.version !== A2UI_VERSION) continue;

    if ("createSurface" in msg) {
      const c = msg.createSurface;
      if (!c?.surfaceId) continue;
      if (c.catalogId && !supportedCatalogIds.includes(c.catalogId)) continue;
      next[c.surfaceId] = {
        surfaceId: c.surfaceId,
        catalogId: c.catalogId,
        components: indexComponents({}, c.components ?? []),
        dataModel: c.dataModel ? { ...c.dataModel } : {},
      };
    } else if ("updateComponents" in msg) {
      const u = msg.updateComponents;
      const s = next[u?.surfaceId];
      if (!s) continue;
      next[u.surfaceId] = { ...s, components: indexComponents(s.components, u.components ?? []) };
    } else if ("updateDataModel" in msg) {
      const u = msg.updateDataModel;
      const s = next[u?.surfaceId];
      if (!s) continue;
      next[u.surfaceId] = { ...s, dataModel: setAt(s.dataModel, u.path ?? "/", u.value) };
    } else if ("deleteSurface" in msg) {
      const id = msg.deleteSurface?.surfaceId;
      if (id && next[id]) {
        next = { ...next };
        delete next[id];
      }
    }
  }
  return next;
}

function indexComponents(
  existing: Record<string, ComponentNode>,
  list: readonly ComponentNode[],
): Record<string, ComponentNode> {
  const out = { ...existing };
  for (const c of list) {
    if (c && typeof c.id === "string" && typeof c.component === "string") out[c.id] = c;
  }
  return out;
}

/* --------------------------- Dynamic evaluation -------------------------- */

/** Catalog functions the renderer implements. */
const FUNCTIONS: Record<string, (args: Record<string, unknown>) => unknown> = {
  // basic catalog
  required: ({ value }) =>
    Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null && String(value).trim() !== "",
  not: ({ value }) => !value,
  and: ({ values }) => Array.isArray(values) && values.every(Boolean),
  or: ({ values }) => Array.isArray(values) && values.some(Boolean),
  // prior-auth catalog
  equals: ({ a, b }) => a === b,
};

export function evaluate(value: DynamicValue | unknown, model: Record<string, unknown>): unknown {
  if (isPathBinding(value)) return getAt(model, value["@path"]);
  if (isFunctionCall(value)) {
    const fn = FUNCTIONS[value["@call"]];
    if (!fn) return undefined;
    const args: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value.args ?? {})) {
      args[k] = Array.isArray(v) ? v.map((x) => evaluate(x, model)) : evaluate(v, model);
    }
    return fn(args);
  }
  return value;
}

export function evaluateString(value: unknown, model: Record<string, unknown>): string {
  const v = evaluate(value, model);
  if (v === undefined || v === null) return "";
  return Array.isArray(v) ? v.join(", ") : String(v);
}

/** Failing `@checks` messages across the surface, in component order. */
export function failingChecks(surface: SurfaceState): { componentId: string; message: string }[] {
  const out: { componentId: string; message: string }[] = [];
  for (const c of Object.values(surface.components)) {
    for (const check of c["@checks"] ?? []) {
      if (!evaluate(check.condition, surface.dataModel)) {
        out.push({ componentId: c.id, message: check.message });
      }
    }
  }
  return out;
}

/** Build the renderer -> agent `action` message for a pressed Button. */
export function buildAction(
  surface: SurfaceState,
  button: ComponentNode,
  now: Date = new Date(),
): ActionMessage | null {
  const event = (button.action as ButtonAction | undefined)?.event;
  if (!event?.name) return null;
  const context: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(event.context ?? {})) {
    context[k] = evaluate(v, surface.dataModel);
  }
  return {
    version: A2UI_VERSION,
    action: {
      name: event.name,
      surfaceId: surface.surfaceId,
      sourceComponentId: button.id,
      timestamp: now.toISOString(),
      context,
    },
  };
}
