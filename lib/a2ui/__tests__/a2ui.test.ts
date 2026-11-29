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

import { GUIDED_STEPS, guidedStepMessages, partialFieldsFromContext, REVIEW_INTRO } from "../priorAuthForm";
import { wantsGuidedRequest } from "../guideIntent";

describe("guided walkthrough", () => {
  const stepSurface = (i: number, fields = {}) =>
    applyMessages({}, guidedStepMessages(i, fields, `g${i}`), SUPPORTED_CATALOG_IDS)[`g${i}`];

  it("asks for the fields in the sidebar form's order", () => {
    expect(GUIDED_STEPS.flatMap((s) => s.fields)).toEqual([...REQUEST_FIELD_ORDER]);
  });

  it("keeps paired fields side by side, like the form's rows", () => {
    expect(stepSurface(0).components.step_row.children).toEqual(["guidelines", "state"]);
    expect(stepSurface(1).components.step_row.children).toEqual(["treatment", "cpt"]);
    expect(stepSurface(2).components.step_row).toBeUndefined();
  });

  it("Continue sends only the step's own fields", () => {
    const s = stepSurface(1, { ...FIELDS });
    const msg = buildAction(s, s.components.next_btn)!;
    expect(msg.action.name).toBe(ACTIONS.guideNext);
    expect(msg.action.context).toEqual({ treatment: FIELDS.treatment, cptCodes: FIELDS.cptCodes });
  });

  it("seeds each step with what the request already holds", () => {
    expect(getAt(stepSurface(2, FIELDS).dataModel, "/request/diagnosis")).toBe(FIELDS.diagnosis);
  });

  it("requires Guidelines on the first step only", () => {
    expect(failingChecks(stepSurface(0))).toHaveLength(1);
    expect(failingChecks(stepSurface(0, { guidelines: "Medicare" }))).toHaveLength(0);
    expect(failingChecks(stepSurface(3))).toHaveLength(0);
  });

  it("labels the last step's button Review request", () => {
    const last = stepSurface(GUIDED_STEPS.length - 1);
    expect(last.components.next_btn_label.text).toBe("Review request");
    expect(stepSurface(0).components.next_btn_label.text).toBe("Continue");
  });

  it("ends with the whole form for review", () => {
    const s = applyMessages({}, buildRequestFormMessages(FIELDS, "r", REVIEW_INTRO), SUPPORTED_CATALOG_IDS).r;
    expect(s.components.intro.text).toBe(REVIEW_INTRO);
    expect(s.components.generate_btn).toBeDefined();
  });

  it("reads a step's partial context without inventing the other fields", () => {
    expect(partialFieldsFromContext({ diagnosis: "x" })).toEqual({ diagnosis: "x" });
    expect(partialFieldsFromContext({ guidelines: "Commercial", state: "Texas" })).toEqual({
      guidelines: "Commercial",
      state: "",
    });
  });
});

describe("wantsGuidedRequest", () => {
  it.each(["start a new request", "Help me fill out a prior auth", "guide me", "create a PA request", "New request"])(
    "starts the walkthrough for %p",
    (t) => expect(wantsGuidedRequest(t)).toBe(true),
  );
  it.each([
    "Is prior authorization required for a knee arthroscopy?",
    "What documentation does Medicare require for a lumbar spine MRI?",
    "knee pain",
  ])("leaves %p to the assistant", (t) => expect(wantsGuidedRequest(t)).toBe(false));
});
