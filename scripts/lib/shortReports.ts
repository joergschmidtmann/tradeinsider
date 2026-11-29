/**
 * Short-seller research reports ("Short-Reports"): parsers for the public
 * report listings of activist short sellers. Only metadata is extracted —
 * title, date, target company/ticker and the link to the original. The
 * reports themselves are copyrighted and are never copied or hosted.
 *
 * Pure functions (no network), tested against excerpts of the real pages in
 * shortReports.test.ts. Fetching lives in shortReportSources.ts.
 */
import { XMLParser } from "fast-xml-parser";
import { normalizeCompanyName } from "./normalizeCompanyName";

export interface ShortReport {
  source: string; // stable slug, e.g. "muddy_waters"
  shortSeller: string; // display name
  title: string;
  url: string;
  publishedOn: string; // YYYY-MM-DD
  company: string | null;
  ticker: string | null;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/** "Nov 27, 2026" / "November 27, 2026" / RFC 822 / ISO → YYYY-MM-DD. */
export function toIsoDate(raw: string): string | null {
  const s = raw.trim();
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const m = /([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(s) ?? /(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})/.exec(s);
  if (!m) return null;
  const [monthName, day] = /^\d/.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]];
  const month = MONTHS[monthName.toLowerCase().slice(0, monthName.toLowerCase().startsWith("sept") ? 4 : 3)];
  if (!month) return null;
  return `${m[3]}-${String(month).padStart(2, "0")}-${String(Number(day)).padStart(2, "0")}`;
}

export function decodeEntities(s: string): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Ticker aus typischen Klammerangaben: "(NVDA US)", "(US EIX)",
 * "(NASDAQ: ENSG)", "(TPEx: 3293)", "(6963 JP)", "(BLLN)". */
export function extractTicker(title: string): string | null {
  const groups = [...title.matchAll(/\(([^()]{1,30})\)/g)].map((m) => m[1].trim());
  for (const g of groups.reverse()) {
    let m = /^(?:NASDAQ|NYSE|NYSE American|TSX|TSXV|ASX|LSE|AIM|TPEx|TWSE|HKEX|SGX|OTC)\s*:\s*([A-Z0-9.\-]{1,10})$/i.exec(g);
    if (m) return m[1].toUpperCase();
    m = /^([A-Z0-9.\-]{1,8})\s+(?:US|LN|GR|GY|FP|NA|SW|JP|HK|CN|AU|CA|IM|SM|SS|TT)$/.exec(g);
    if (m) return m[1];
    m = /^(?:US|LN|GR|JP|HK|CA|AU)\s+([A-Z0-9.\-]{1,8})$/.exec(g);
    if (m) return m[1];
    if (/^[A-Z]{1,6}$/.test(g)) return g;
  }
  return null;
}

function cleanCompany(name: string): string {
  return name
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/[:.,;\s]+$/, "")
    .trim();
}

/** Firmenname aus Titeln wie "X is Short Y", "Short Y – …", "Y: …", "Y – …". */
export function companyFromTitle(title: string, strict = false): string | null {
  let m = /\bis Short\s+(.+?)(?:\s*[:–—]|\s+-\s|\s*\(|$)/i.exec(title);
  if (m) return cleanCompany(m[1]);
  m = /\bUpdate on\s+(.+?)(?:\s*[:–—]|\s+-\s|\s*\(|$)/i.exec(title);
  if (m) return cleanCompany(m[1]);
  m = /\bInitiating Coverage on\s+(.+?)(?:\s*[–—]|\s+-\s|\s*\(|$)/i.exec(title);
  if (m) return cleanCompany(m[1]);
  if (strict) {
    // Kurzes Präfix vor ":" ("NQ: Oops", "Vivion: Exchanging Reality") — nur
    // wenn es wie ein Name aussieht, nicht wie ein Satzanfang.
    m = /^([A-Z][\w&.'’ -]{1,24}?)(?:\s+Part\s+[IVX\d]+)?:\s/.exec(title);
    if (m && m[1].split(/\s+/).length <= 3 && !/\b(MW|Muddy|Letter|Dear|How|Here|Why|What|New|Stop|Open)\b/i.test(m[1])) {
      return cleanCompany(m[1].replace(/[’']s$/, ""));
    }
    return null;
  }
  m = /^(.{2,60}?)\s*(?:\(|:|\s[–—-]\s)/.exec(title);
  if (m) return cleanCompany(m[1].replace(/^Short\s+/i, ""));
  return null;
}

const NOT_A_SHORT = /\bis Long\b|ロング|\bMedia Coverage\b|\bmedia and third[- ]party\b|\bInterview(?:ed|s)?\b|\bPodcast\b/i;

/** RSS-Kategorien, die auf Presse/News statt eines eigenen Berichts hindeuten. */
const NEWS_CATEGORY = /^(news|press|media|in the news|interviews?)$/i;

/** Long-Empfehlungen und reine Presseschau-Einträge sind keine Short-Reports. */
export function isShortReport(title: string): boolean {
  return !NOT_A_SHORT.test(title);
}

// ---------------------------------------------------------------------------
// RSS (WordPress/Ghost): Blue Orca, Grizzly, Fuzzy Panda, Morpheus

interface RssItem {
  title?: string;
  link?: string;
  pubDate?: string;
  category?: string | string[];
}

export function parseRss(
  xml: string,
  source: string,
  shortSeller: string,
  opts: { companyFromCategory?: boolean } = {}
): ShortReport[] {
  const parser = new XMLParser({ ignoreAttributes: true, processEntities: true, htmlEntities: true });
  const doc = parser.parse(xml);
  const raw = doc?.rss?.channel?.item;
  const items: RssItem[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out: ShortReport[] = [];
  for (const it of items) {
    const title = decodeEntities(String(it.title ?? ""));
    const url = String(it.link ?? "").trim();
    const publishedOn = toIsoDate(String(it.pubDate ?? ""));
    if (!title || !url || !publishedOn || !isShortReport(title)) continue;
    const allCategories = (Array.isArray(it.category) ? it.category : it.category ? [it.category] : []).map((c) =>
      decodeEntities(String(c))
    );
    if (allCategories.some((c) => NEWS_CATEGORY.test(c))) continue;
    const categories = allCategories.filter((c) => !/^(Reports?|Research|Uncategorized)$/i.test(c));
    const company = opts.companyFromCategory && categories.length > 0 ? categories[0] : companyFromTitle(title);
    out.push({ source, shortSeller, title, url, publishedOn, company, ticker: extractTicker(title) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Muddy Waters: Tabelle (#research-table) mit Titel, Jahr, Datum

export function parseMuddyWaters(html: string): ShortReport[] {
  const out: ShortReport[] = [];
  const rowRe = /<tr>\s*<td class="first">([\s\S]*?)<\/td>[\s\S]*?<td class="last">\s*([^<]+?)\s*<\/td>\s*<\/tr>/g;
  for (const m of html.matchAll(rowRe)) {
    const link = /<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(m[1]);
    const publishedOn = toIsoDate(m[2]);
    if (!link || !publishedOn) continue;
    const title = decodeEntities(link[2]);
    if (!isShortReport(title)) continue;
    out.push({
      source: "muddy_waters",
      shortSeller: "Muddy Waters",
      title,
      url: link[1],
      publishedOn,
      // Nur "MW is Short X" ist verlässlich; Folgeberichte bekommen den Namen
      // über den Ticker (fillCompaniesByTicker).
      company: companyFromTitle(title, true),
      ticker: extractTicker(title),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Viceroy Research: Karten mit <h3>Titel</h3> und <time>… Nov 27, 2026</time>

export function parseViceroy(html: string): ShortReport[] {
  const out: ShortReport[] = [];
  const cardRe = /<a href="(https:\/\/viceroyresearch\.org\/publications\/[^"]+)"[^>]*>[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>[\s\S]*?<time[^>]*>([\s\S]*?)<\/time>/g;
  for (const m of html.matchAll(cardRe)) {
    const title = decodeEntities(m[2]);
    const publishedOn = toIsoDate(decodeEntities(m[3]));
    if (!title || !publishedOn || !isShortReport(title)) continue;
    const company = /^(.+?)\s+[-–—]\s+/.exec(title)?.[1] ?? companyFromTitle(title);
    out.push({ source: "viceroy", shortSeller: "Viceroy Research", title, url: m[1], publishedOn, company: company ? cleanCompany(company) : null, ticker: extractTicker(title) });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Spruce Point: Karten mit Datum, Firmenname, Börse:Ticker und "Position: Short"

export function parseSprucePoint(html: string, baseUrl = "https://www.sprucepointcap.com"): ShortReport[] {
  const out: ShortReport[] = [];
  const cardRe =
    /<div class="research-date">([^<]+)<\/div>\s*<a href="(\/research\/[^"]+)"[^>]*>\s*<h3[^>]*>([\s\S]*?)<\/h3>\s*<\/a>([\s\S]*?)View Report/g;
  for (const m of html.matchAll(cardRe)) {
    const publishedOn = toIsoDate(m[1]);
    const company = decodeEntities(m[3]);
    const rest = m[4];
    const position = /Position:\s*<\/div>\s*<div>([^<]+)<\/div>/.exec(rest)?.[1]?.trim().toLowerCase();
    if (!publishedOn || !company || position === "long") continue;
    // z. B. "GRGD" oder "CGG / HK: 2099" — der erste Ticker genügt.
    const ticker =
      /<div class="stock-designation"><div>[^<]*<\/div><div[^>]*>([^<]+)<\/div>/.exec(rest)?.[1]?.split("/")[0].trim().toUpperCase() ?? null;
    out.push({
      source: "spruce_point",
      shortSeller: "Spruce Point Capital",
      title: `Spruce Point: ${company}`,
      url: baseUrl + m[2],
      publishedOn,
      company: cleanCompany(company),
      ticker,
    });
  }
  return out;
}

/** Firmennamen über Berichte derselben Quelle hinweg vervollständigen: Ein
 * Folgebericht wie "SOFI: Eleven Questions (SOFI US)" bekommt den Namen aus
 * "MW is Short SoFi Technologies, Inc. (SOFI US)". */
export function fillCompanies(reports: ShortReport[]): ShortReport[] {
  const byTicker = fillCompaniesByTicker(reports);
  // Rest: Folgeberichte ohne Ticker ("Sigma Lithium Brazilian Court Records")
  // über das erste Wort eines bekannten Firmennamens derselben Quelle zuordnen.
  const known = new Map<string, Set<string>>();
  for (const r of byTicker) {
    if (!r.company) continue;
    if (!known.has(r.source)) known.set(r.source, new Set());
    known.get(r.source)?.add(r.company);
  }
  return byTicker.map((r) => {
    if (r.company) return r;
    const candidates = [...(known.get(r.source) ?? [])];
    const hit = candidates.find((c) => {
      const first = c.split(/\s+/)[0];
      return first.length >= 4 && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(r.title);
    });
    return hit ? { ...r, company: hit } : r;
  });
}

export function fillCompaniesByTicker(reports: ShortReport[]): ShortReport[] {
  const byTicker = new Map<string, string>();
  for (const r of reports) {
    // Ein "Name", der nur der Ticker ist ("SOFI: …"), taugt nicht als Quelle.
    if (r.ticker && r.company && r.company.toUpperCase() !== r.ticker && !byTicker.has(`${r.source}|${r.ticker}`)) {
      byTicker.set(`${r.source}|${r.ticker}`, r.company);
    }
  }
  return reports.map((r) => {
    const known = r.ticker ? byTicker.get(`${r.source}|${r.ticker}`) : undefined;
    return known && (!r.company || r.company.toUpperCase() === r.ticker) ? { ...r, company: known } : r;
  });
}

/** Gruppierungsschlüssel für "Aktien im Fokus": "Sunrun Inc." und "Sunrun"
 * oder "Eurofins Scientific SE" und "Eurofins Scientific" fallen zusammen. */
export function companyKey(company: string): string {
  return normalizeCompanyName(company)
    .replace(/\b(ltd|limited|ag|se|co|the|llc|lp|sarl|s[aà] ?r ?l|holdings?)\b/g, "")
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
