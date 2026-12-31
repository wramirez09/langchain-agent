import fs from "fs";
import path from "path";

import {
  SECTION_CHARS,
  sectionEmbeddingTexts,
  splitIntoSections,
} from "@/lib/guidelineSections";

const CORPUS = path.join(process.cwd(), "app", "api", "data");

function corpusFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return corpusFiles(full);
    return /\.(md|txt)$/i.test(e.name) ? [full] : [];
  });
}

describe("splitIntoSections", () => {
  it("returns a short body as one section and an empty body as none", () => {
    expect(splitIntoSections("  Criteria: 6 weeks of therapy.\n")).toEqual([
      "Criteria: 6 weeks of therapy.",
    ]);
    expect(splitIntoSections(" \n ")).toEqual([]);
  });

  it("prefers a paragraph break over a hard cut", () => {
    const first = "a ".repeat(1500).trim();
    const second = "b ".repeat(1500).trim();
    expect(splitIntoSections(`${first}\n\n${second}`)[0]).toBe(first);
  });

  it("cuts text that has no break at all, without looping or losing any", () => {
    const sections = splitIntoSections("x".repeat(SECTION_CHARS * 2 + 10));
    expect(sections.map((s) => s.length)).toEqual([
      SECTION_CHARS,
      SECTION_CHARS,
      10,
    ]);
  });

  it("repeats the end of a section at the start of the next", () => {
    const body = Array.from({ length: 2000 }, (_, i) => `w${i}`).join(" ");
    const [one, two] = splitIntoSections(body);
    expect(one).toContain(two.slice(0, 200));
  });

  it("covers every line of every corpus document", () => {
    const files = corpusFiles(CORPUS);
    expect(files.length).toBeGreaterThan(90);
    for (const file of files) {
      const body = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
      const sections = splitIntoSections(body);
      expect(Math.max(...sections.map((s) => s.length))).toBeLessThanOrEqual(
        SECTION_CHARS,
      );
      const words = new Set(sections.flatMap((s) => s.split(/\s+/)));
      const missing = body.split(/\s+/).filter((w) => w && !words.has(w));
      expect({ file, missing }).toEqual({ file, missing: [] });
    }
  });
});

describe("sectionEmbeddingTexts", () => {
  it("puts the title, treatment and aliases on every section", () => {
    const texts = sectionEmbeddingTexts({
      title: "Cervical Laminectomy",
      treatment: "Laminectomy",
      aliases: ["posterior decompression"],
      body: "word ".repeat(2000),
    });
    expect(texts.length).toBeGreaterThan(1);
    for (const t of texts) {
      expect(t).toMatch(
        /^Cervical Laminectomy\nLaminectomy\nposterior decompression\n\nword/,
      );
    }
  });
});
