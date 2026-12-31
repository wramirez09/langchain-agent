/**
 * Split a guideline body into sections for embedding.
 *
 * `commercial_guidelines.embedding` covers a document's first 8,000 characters,
 * so criteria past that point never counted towards semantic search. Sections
 * cover the whole body, and `search_commercial_guidelines_by_section` ranks a
 * document by its best one.
 *
 * Most of the corpus has no headings to split on, so this cuts by length and
 * prefers a natural break: paragraph, then line, then sentence, then word.
 */
export const SECTION_CHARS = 4_000;
/** Repeated at the start of the next section, so a criterion that straddles a cut is whole in one of them. */
export const SECTION_OVERLAP_CHARS = 300;

const BREAKS = ["\n\n", "\n", ". ", " "];

/** Where to end a section that starts at `start`: the last good break in its second half. */
function sectionEnd(body: string, start: number): number {
  const limit = start + SECTION_CHARS;
  if (limit >= body.length) return body.length;
  const earliest = start + SECTION_CHARS / 2;
  for (const mark of BREAKS) {
    const at = body.lastIndexOf(mark, limit - mark.length);
    if (at >= earliest) return at + mark.length;
  }
  return limit;
}

export function splitIntoSections(text: string): string[] {
  const body = text.replace(/\r\n/g, "\n").trim();
  const sections: string[] = [];
  let start = 0;
  while (start < body.length) {
    const end = sectionEnd(body, start);
    const section = body.slice(start, end).trim();
    if (section) sections.push(section);
    if (end >= body.length) break;
    // Step back for the overlap, then forward to the next word.
    const back = end - SECTION_OVERLAP_CHARS;
    const space = body.slice(back, end).search(/\s/);
    start = space === -1 ? end : back + space + 1;
  }
  return sections;
}

/**
 * The texts to embed for one document, in order. Each carries the title,
 * treatment and aliases, because a section on its own rarely names the
 * procedure it is about.
 */
export function sectionEmbeddingTexts(doc: {
  title: string;
  treatment: string | null;
  aliases: string[];
  body: string;
}): string[] {
  const head = [doc.title, doc.treatment ?? "", doc.aliases.join(", ")]
    .filter(Boolean)
    .join("\n");
  return splitIntoSections(doc.body).map((s) => `${head}\n\n${s}`);
}
