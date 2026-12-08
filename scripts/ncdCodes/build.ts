/**
 * Builds data/ncdCodes.json from the CMS NCD coding spreadsheets.
 *
 *   yarn build:ncd-codes [--cache <dir>] [--out <file>]
 *
 * Crawl: the ICD-10 NCD index page lists every coding change request since
 * 2012 as a transmittal (OTN/CP/NCD/BP). Each transmittal's PDF names the ZIP
 * of spreadsheets for that quarter. Downloads are cached (default: the OS temp
 * dir) so a rerun only fetches what is new. Older ZIPs CMS no longer serves
 * are reported and skipped; the NCDs they held are covered only if a later
 * change request revised them.
 */
import fs from "fs";
import os from "os";
import path from "path";
import {
  crFromText,
  newestPerNcd,
  parseCrZip,
  zipLinksFromPdfText,
  type NcdEntry,
} from "./parse";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfParse: (b: Buffer) => Promise<{ text: string }> = require("pdf-parse/lib/pdf-parse.js");

const ORIGIN = "https://www.cms.gov";
const INDEX = `${ORIGIN}/medicare/coverage/determination-process/basics/icd-10`;
const UA = "notedoctor-ncd-codes-builder/1.0";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const CACHE = arg("--cache", path.join(os.tmpdir(), "notedoctor-ncd-cache"));
const OUT = arg("--out", path.join(__dirname, "..", "..", "data", "ncdCodes.json"));

function cachePath(url: string): string {
  return path.join(CACHE, url.replace(/^https?:\/\//, "").replace(/[^\w.-]+/g, "_"));
}

/** GET with a disk cache. Misses (404 etc.) are cached as empty files. */
async function get(url: string): Promise<Buffer | null> {
  const file = cachePath(url);
  if (fs.existsSync(file)) {
    const b = fs.readFileSync(file);
    return b.length ? b : null;
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": UA }, redirect: "follow" });
      if (res.status === 404 || res.status === 410) {
        fs.writeFileSync(file, "");
        return null;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const b = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(file, b);
      return b;
    } catch (err) {
      if (attempt === 2) {
        console.warn(`  ! ${url}: ${(err as Error).message}`);
        return null;
      }
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
  return null;
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

const abs = (href: string) => new URL(href.replace(/&amp;/g, "&"), ORIGIN).toString();
const TRANSMITTAL_PDF = /href="([^"]*\/r\d+(?:otn|cp|ncd|bp)\.pdf)"/i;

async function transmittalLinks(): Promise<string[]> {
  const html = (await fetch(INDEX, { headers: { "user-agent": UA } }).then((r) => r.text())) ?? "";
  const links = new Set<string>();
  for (const m of html.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const text = m[2].replace(/<[^>]+>/g, "").trim();
    if (/^(R\d+(OTN|CP|NCD|BP)\b|TN\s*\d+)/i.test(text)) links.add(abs(m[1]));
  }
  return [...links];
}

async function pdfFor(link: string): Promise<string | null> {
  if (/\.pdf(\?|$)/i.test(link)) return link;
  const page = await get(link);
  const m = page && TRANSMITTAL_PDF.exec(page.toString("utf8"));
  return m ? abs(m[1]) : null;
}

async function zipsFor(pdfUrl: string): Promise<{ cr: string; url: string }[]> {
  const pdf = await get(pdfUrl);
  if (!pdf) return [];
  let text: string;
  try {
    text = (await pdfParse(pdf)).text;
  } catch {
    console.warn(`  ! unreadable PDF ${pdfUrl}`);
    return [];
  }
  const cr = crFromText(text);
  // Some PDFs went out with the template placeholder "CRXXXXX" in the link.
  const links = zipLinksFromPdfText(text).map((u) =>
    cr ? u.replace(/CRX{3,}/i, cr) : u,
  );
  if (!links.length && cr && /spreadsheet/i.test(text)) {
    links.push(`${ORIGIN}/Medicare/Coverage/DeterminationProcess/downloads/${cr}.zip`);
  }
  return links.map((url) => ({
    cr: /CR\d{4,5}/i.exec(url)?.[0].toUpperCase() ?? cr ?? path.basename(url, ".zip"),
    url,
  }));
}

async function main() {
  fs.mkdirSync(CACHE, { recursive: true });
  console.log(`cache: ${CACHE}`);

  const links = await transmittalLinks();
  console.log(`transmittals on index: ${links.length}`);

  const pdfs = [...new Set((await pool(links, 4, pdfFor)).filter((p): p is string => !!p))];
  console.log(`transmittal PDFs: ${pdfs.length}`);

  const zipMap = new Map<string, string>();
  for (const list of await pool(pdfs, 4, zipsFor)) {
    for (const z of list) zipMap.set(z.url, z.cr);
  }
  console.log(`spreadsheet ZIPs referenced: ${zipMap.size}`);

  const all: NcdEntry[] = [];
  const crsRead: string[] = [];
  const missing: string[] = [];
  await pool([...zipMap], 3, async ([url, cr]) => {
    const zip = await get(url);
    if (!zip) {
      missing.push(`${cr} ${url}`);
      return;
    }
    try {
      const { entries, skipped } = parseCrZip(new Uint8Array(zip), cr);
      all.push(...entries);
      crsRead.push(cr);
      for (const s of skipped) console.warn(`  - ${cr}: skipped ${s}`);
    } catch (err) {
      missing.push(`${cr} ${url} (${(err as Error).message})`);
    }
  });

  const entries = newestPerNcd(all);
  const head = {
    source: INDEX,
    generatedAt: new Date().toISOString().slice(0, 10),
    changeRequests: crsRead.sort(),
  };
  // One entry per line: compact, and a rebuild diffs by NCD.
  const body = entries.map((e) => JSON.stringify(e)).join(",\n");
  fs.writeFileSync(
    OUT,
    `${JSON.stringify(head).slice(0, -1)},"entries":[\n${body}\n]}\n`,
  );

  console.log(`\nZIPs read: ${crsRead.length}, unavailable: ${missing.length}`);
  for (const m of missing.sort()) console.log(`  unavailable: ${m}`);
  console.log(`NCDs: ${entries.length} -> ${OUT}`);
  for (const e of entries) {
    console.log(`  ${e.ncd.padEnd(10)} ${e.sourceCr.padEnd(8)} cpt=${String(e.cpt.length).padStart(4)} icd10=${String(e.icd10.length).padStart(5)}  ${e.title.slice(0, 60)}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
