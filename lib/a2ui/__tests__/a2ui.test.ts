/** @jest-environment node */

import { getAt, setAt } from "../pointer";
import { applyMessages, buildAction, evaluate, failingChecks } from "../surface";
import { PRIOR_AUTH_CATALOG_ID, dataPart } from "../protocol";
import {
  ACTIONS,
  REQUEST_FIELD_ORDER,
  buildRequestFormMessages,
  fieldsFromContext,
} from "../priorAuthForm";
import { SUPPORTED_CATALOG_IDS } from "../catalog";
import { looksLikeClinicalNote } from "../looksLikeClinicalNote";

const FIELDS = {
  guidelines: "Medicare",
  state: "Texas",
  treatment: "Knee arthroscopy",
  cptCodes: "29881",
  diagnosis: "Medial meniscus tear (M23.221)",
  patientHistory: "Failed 8 weeks of PT",
  relevantHistory: "No prior knee surgery",
};

const surfaceFor = (fields: Partial<typeof FIELDS> = FIELDS) => {
  const msgs = buildRequestFormMessages(fields, "s1");
  return applyMessages({}, msgs, SUPPORTED_CATALOG_IDS).s1;
};

describe("JSON Pointer", () => {
  it("reads nested values and escaped keys", () => {
    expect(getAt({ a: { "b/c": { "d~e": 1 } } }, "/a/b~1c/d~0e")).toBe(1);
    expect(getAt({ a: 1 }, "/missing/deep")).toBeUndefined();
  });

  it("upserts immutably, creating intermediate objects", () => {
    const before = { a: { b: 1 } };
    const after = setAt(before, "/a/c/d", 2);
    expect(after).toEqual({ a: { b: 1, c: { d: 2 } } });
    expect(before).toEqual({ a: { b: 1 } });
  });

  it("deletes on null and replaces the root on an empty pointer", () => {
    expect(setAt({ a: 1, b: 2 }, "/a", null)).toEqual({ b: 2 });
    expect(setAt({ a: 1 }, "/", { z: 9 })).toEqual({ z: 9 });
  });

  it("rejects relative pointers at the root", () => {
    expect(() => getAt({}, "a/b")).toThrow();
  });
});

describe("applyMessages", () => {
  it("creates a surface, indexes components and seeds the model", () => {
    const s = surfaceFor();
    expect(s.catalogId).toBe(PRIOR_AUTH_CATALOG_ID);
    expect(s.components.root.component).toBe("Column");
    expect(s.dataModel).toEqual({ request: FIELDS });
  });

  it("skips other protocol versions and unsupported catalogs", () => {
    const out = applyMessages(
      {},
      [
        { version: "0.8", createSurface: { surfaceId: "old" } },
        { version: "1.0", createSurface: { surfaceId: "x", catalogId: "https://other/catalog.json" } },
        { version: "1.0", updateComponents: { surfaceId: "nope", components: [] } },
        null,
        "junk",
      ],
      SUPPORTED_CATALOG_IDS,
    );
    expect(out).toEqual({});
  });

  it("applies updateDataModel and deleteSurface", () => {
    let all = applyMessages({}, buildRequestFormMessages(FIELDS, "s1"), SUPPORTED_CATALOG_IDS);
    all = applyMessages(
      all,
      [{ version: "1.0", updateDataModel: { surfaceId: "s1", path: "/request/cptCodes", value: "29880" } }],
      SUPPORTED_CATALOG_IDS,
    );
    expect(getAt(all.s1.dataModel, "/request/cptCodes")).toBe("29880");
    all = applyMessages(all, [{ version: "1.0", deleteSurface: { surfaceId: "s1" } }], SUPPORTED_CATALOG_IDS);
    expect(all.s1).toBeUndefined();
  });
});

describe("the prior-auth request form", () => {
  it("lays fields out in the sidebar form's order, left to right then top to bottom", () => {
    const s = surfaceFor();
    const fieldPaths: string[] = [];
    const walk = (id: string) => {
      const c = s.components[id];
      const v = c.value as { "@path"?: string } | undefined;
      if (v?.["@path"]) fieldPaths.push(v["@path"]);
      for (const child of (c.children as string[] | undefined) ?? []) walk(child);
    };
    walk("root");
    expect(fieldPaths).toEqual(REQUEST_FIELD_ORDER.map((f) => `/request/${f}`));
  });

  it("pairs Guidelines|State and Pre-Auth Request|CPT in rows, like the form's grid", () => {
    const s = surfaceFor();
    expect(s.components.row_payer.children).toEqual(["guidelines", "state"]);
    expect(s.components.row_procedure.children).toEqual(["treatment", "cpt"]);
  });

  it("uses the form's own controls", () => {
    const s = surfaceFor();
    expect(s.components.guidelines.component).toBe("RequestSelect");
    expect(s.components.state.component).toBe("RequestSelect");
    expect(s.components.treatment.component).toBe("RequestCreatableSelect");
    expect(s.components.cpt).toMatchObject({ component: "TextField", variant: "shortText" });
    expect(s.components.diagnosis).toMatchObject({ component: "TextField", variant: "longText" });
  });

  it("requires Guidelines before Generate, as the form does", () => {
    expect(failingChecks(surfaceFor({ ...FIELDS, guidelines: "" }))).toHaveLength(1);
    expect(failingChecks(surfaceFor())).toHaveLength(0);
  });

  it("disables State for Commercial", () => {
    const s = surfaceFor({ ...FIELDS, guidelines: "Commercial" });
    expect(evaluate(s.components.state.disabled, s.dataModel)).toBe(true);
    expect(evaluate(surfaceFor().components.state.disabled, surfaceFor().dataModel)).toBe(false);
  });

  it("Generate sends every field, resolved at click time", () => {
    const s = surfaceFor();
    const msg = buildAction(s, s.components.generate_btn, new Date("2026-11-29T10:00:00Z"));
    expect(msg).toEqual({
      version: "1.0",
      action: {
        name: ACTIONS.generate,
        surfaceId: "s1",
        sourceComponentId: "generate_btn",
        timestamp: "2026-11-29T10:00:00.000Z",
        context: FIELDS,
      },
    });
  });

  it("reads fields back from an action context, dropping State for Commercial and non-strings", () => {
    expect(fieldsFromContext({ ...FIELDS, guidelines: "Commercial", cptCodes: 123 })).toEqual({
      ...FIELDS,
      guidelines: "Commercial",
      state: "",
      cptCodes: "",
    });
  });

  it("wraps messages in an A2A-style data part", () => {
    const part = dataPart(buildRequestFormMessages(FIELDS, "s1"));
    expect(part.metadata.mimeType).toBe("application/a2ui+json");
    expect(part.data).toHaveLength(2);
  });
});

describe("looksLikeClinicalNote", () => {
  it("accepts a typical note", () => {
    expect(
      looksLikeClinicalNote(
        "68 y/o F presents with 6 months of right knee pain and mechanical locking.\n" +
          "Failed 8 weeks of PT and NSAIDs. MRI shows medial meniscus tear.\n" +
          "Plan: arthroscopic partial meniscectomy, CPT 29881. Dx M23.221. Medicare, Texas.",
      ),
    ).toBe(true);
  });

  it("rejects short or interrogative text", () => {
    expect(looksLikeClinicalNote("Is prior auth required for a knee arthroscopy?")).toBe(false);
    expect(
      looksLikeClinicalNote(
        "What documentation does Medicare require for a lumbar spine MRI, and how long does approval usually take for that?",
      ),
    ).toBe(false);
    expect(looksLikeClinicalNote("knee pain")).toBe(false);
  });
});
