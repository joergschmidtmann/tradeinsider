import { fillCompanies, parseMuddyWaters, parseRss, parseSprucePoint, parseViceroy, type ShortReport } from "./shortReports";

// Abruf der Report-Übersichten der Research-Shortseller (eine Anfrage je
// Quelle und Lauf). Nicht enthalten: Gotham City (Nutzungsbedingungen-
// Schranke), Culper und Iceberg (blockieren automatische Abrufe).

const USER_AGENT = `Mozilla/5.0 (compatible; tradeinsider.io short-report monitor; ${process.env.CONTACT_EMAIL ?? "contact via tradeinsider.io"})`;

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml,application/rss+xml,*/*" } });
  if (!res.ok) throw new Error(`${url} failed: HTTP ${res.status}`);
  return res.text();
}

export interface ShortReportSource {
  slug: string;
  name: string;
  fetch: () => Promise<ShortReport[]>;
}

const rss = (slug: string, name: string, url: string, companyFromCategory = false): ShortReportSource => ({
  slug,
  name,
  fetch: async () => parseRss(await fetchText(url), slug, name, { companyFromCategory }),
});

export const SHORT_REPORT_SOURCES: ShortReportSource[] = [
  { slug: "muddy_waters", name: "Muddy Waters", fetch: async () => parseMuddyWaters(await fetchText("https://muddywatersresearch.com/research/")) },
  { slug: "viceroy", name: "Viceroy Research", fetch: async () => parseViceroy(await fetchText("https://viceroyresearch.org/")) },
  { slug: "spruce_point", name: "Spruce Point Capital", fetch: async () => parseSprucePoint(await fetchText("https://www.sprucepointcap.com/research")) },
  rss("blue_orca", "Blue Orca Capital", "https://www.blueorcacapital.com/feed/"),
  rss("grizzly", "Grizzly Research", "https://grizzlyreports.com/feed/", true),
  rss("fuzzy_panda", "Fuzzy Panda Research", "https://fuzzypandaresearch.com/feed/", true),
  rss("morpheus", "Morpheus Research", "https://www.morpheus-research.com/rss/"),
];

/** Alle Berichte einer Quelle inkl. nachgetragener Firmennamen. */
export async function fetchSource(source: ShortReportSource): Promise<ShortReport[]> {
  return fillCompanies(await source.fetch());
}
