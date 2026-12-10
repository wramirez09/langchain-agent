/**
 * RFC 6901 JSON Pointers over the A2UI data model. Writes are immutable (they
 * return a new model) so React state updates stay cheap to detect.
 */

function unescape(token: string): string {
  return token.replace(/~1/g, "/").replace(/~0/g, "~");
}

export function parsePointer(pointer: string): string[] {
  if (pointer === "" || pointer === "/") return [];
  if (!pointer.startsWith("/")) throw new Error(`A2UI: not an absolute JSON Pointer: ${pointer}`);
  return pointer.slice(1).split("/").map(unescape);
}

export function getAt(model: unknown, pointer: string): unknown {
  let cur: unknown = model;
  for (const key of parsePointer(pointer)) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

/**
 * Upsert at `pointer`, creating missing intermediate objects (the spec's
 * updateDataModel semantics). `undefined`/`null` deletes the key. An empty
 * pointer replaces the whole model.
 */
export function setAt(
  model: Record<string, unknown>,
  pointer: string,
  value: unknown,
): Record<string, unknown> {
  const keys = parsePointer(pointer);
  if (keys.length === 0) {
    return value && typeof value === "object" && !Array.isArray(value)
      ? { ...(value as Record<string, unknown>) }
      : {};
  }
  const write = (node: unknown, i: number): Record<string, unknown> => {
    const obj: Record<string, unknown> =
      node && typeof node === "object" && !Array.isArray(node)
        ? { ...(node as Record<string, unknown>) }
        : {};
    const key = keys[i];
    if (i === keys.length - 1) {
      if (value === null || value === undefined) delete obj[key];
      else obj[key] = value;
    } else {
      obj[key] = write(obj[key], i + 1);
    }
    return obj;
  };
  return write(model, 0);
}
