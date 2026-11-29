import { parseAfmCsv, parseBundesanzeigerCsv, type ShortPositionRecord } from "./parseShortPositions";

// Abruf der Leerverkaufsregister (siehe scripts/ingest-short-positions.ts).

const USER_AGENT = `tradeinsider.io short-position ingest (${process.env.CONTACT_EMAIL ?? "contact via tradeinsider.io"})`;

const BUNDESANZEIGER_PAGE = "https://www.bundesanzeiger.de/pub/de/nlp?0";
const BUNDESANZEIGER_CSV = "https://www.bundesanzeiger.de/pub/de/nlp?0--top~csv~form~panel-form-csv~resource~link";
const AFM_CSV = "https://www.afm.nl/export.aspx?type=8a46a4ef-f196-4467-a7ab-1ae1cb58f0e7&format=csv";

async function fetchText(url: string, cookie?: string): Promise<{ text: string; setCookie: string[] }> {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, ...(cookie ? { Cookie: cookie } : {}) } });
  if (!res.ok) throw new Error(`${url} failed: HTTP ${res.status}`);
  return { text: await res.text(), setCookie: res.headers.getSetCookie() };
}

/** Der Bundesanzeiger liefert die CSV nur innerhalb einer Sitzung: erst die
 * Seite laden (setzt das Sitzungs-Cookie), dann den CSV-Link abrufen. */
export async function fetchBundesanzeiger(): Promise<ShortPositionRecord[]> {
  const page = await fetchText(BUNDESANZEIGER_PAGE);
  const cookie = page.setCookie.map((c) => c.split(";")[0]).join("; ");
  const csv = await fetchText(BUNDESANZEIGER_CSV, cookie);
  return parseBundesanzeigerCsv(csv.text);
}

export async function fetchAfm(): Promise<ShortPositionRecord[]> {
  return parseAfmCsv((await fetchText(AFM_CSV)).text);
}

export const SHORT_POSITION_SOURCES: { country: string; fetch: () => Promise<ShortPositionRecord[]>; minRows: number }[] = [
  { country: "DE", fetch: fetchBundesanzeiger, minRows: 100 },
  { country: "NL", fetch: fetchAfm, minRows: 100 },
];
