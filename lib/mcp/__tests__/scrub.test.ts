import fs from "fs";
import path from "path";

import { scrubLookupArgs } from "../scrub";

const query = (text: string) => scrubLookupArgs({ query: text }).query;

let warn: jest.SpyInstance;
beforeEach(() => {
  warn = jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe("scrubLookupArgs", () => {
  it.each([
    ["john wayne knee MRI", "knee MRI"],
    ["knee MRI for Mr. Smith", "knee MRI for Mr."],
    ["lumbar fusion 312-555-0142", "lumbar fusion"],
    ["lumbar fusion jane@example.com L4-L5", "lumbar fusion L4-L5"],
    ["cataract surgery 03/14/1951 left eye", "cataract surgery left eye"],
  ])("drops the identifier from %p", (typed, sent) => {
    expect(query(typed)).toBe(sent);
  });

  it("covers code and state fields, including arrays", () => {
    const out = scrubLookupArgs({
      query: "knee MRI",
      cpt: ["73721", "SSN: 123-45-6789"],
      icd10: "M17.11",
      state: "john wayne, Illinois",
    });
    expect(out.cpt[0]).toBe("73721");
    expect(out.icd10).toBe("M17.11");
    expect(JSON.stringify(out)).not.toMatch(/123-45|wayne/i);
  });

  it("leaves document ids, URLs and numbers alone", () => {
    const args = {
      documentId: "L33252",
      documentVersion: 41,
      policyUrls: ["https://policies.aetna.com/x.html"],
      maxResults: 5,
    };
    expect(scrubLookupArgs(args)).toEqual(args);
    expect(warn).not.toHaveBeenCalled();
  });

  it("never empties a required field", () => {
    expect(query("John Wayne")).toBe("[NAME]");
  });

  it("does not modify its input, and passes non-objects through", () => {
    const args = { query: "john wayne knee MRI" };
    scrubLookupArgs(args);
    expect(args.query).toBe("john wayne knee MRI");
    expect(scrubLookupArgs(undefined)).toBeUndefined();
  });

  it("logs counts, never the text", () => {
    query("john wayne knee MRI");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("removed 1"), {
      name: 1,
    });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/wayne/i);
  });

  // A scrub that rewrote ordinary clinical text would change what a lookup
  // finds. Every procedure, alias, condition, title and code in the guideline
  // corpus has to come through exactly as typed.
  it("leaves the guideline corpus vocabulary byte-identical", () => {
    const root = path.join(process.cwd(), "app/api/data");
    const files = (fs.readdirSync(root, { recursive: true }) as string[]).filter(
      (f) => f.endsWith(".md"),
    );
    const terms = files.flatMap((f) => {
      const raw = fs.readFileSync(path.join(root, f), "utf8");
      const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)?.[1] ?? "";
      return [...front.matchAll(/"([^"\n]+)"/g)].map((m) => m[1]);
    });

    expect(terms.length).toBeGreaterThan(5_000);
    expect(terms.filter((t) => query(t) !== t)).toEqual([]);
  });
});
