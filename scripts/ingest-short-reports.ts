import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import { SHORT_REPORT_SOURCES, fetchSource } from "./lib/shortReportSources";
import { companyKey } from "./lib/shortReports";

/**
 * Short-Reports: liest die Report-Übersichten aktivistischer Shortseller und
 * speichert je Bericht nur Metadaten (Titel, Datum, Aktie, Link zum
 * Original) in `short_reports`. Dedupliziert über die URL; ein späterer Lauf
 * aktualisiert Titel/Firmenzuordnung, falls die Erkennung verbessert wurde.
 */

function supabaseAdmin() {
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.");
  }
  return createClient(url, serviceRoleKey);
}

async function main() {
  const supabase = supabaseAdmin();
  let failures = 0;

  for (const source of SHORT_REPORT_SOURCES) {
    try {
      const reports = await fetchSource(source);
      if (reports.length === 0) throw new Error("0 reports parsed — page layout changed?");
      const rows = [...new Map(reports.map((r) => [r.url, r])).values()].map((r) => ({
        source: r.source,
        short_seller: r.shortSeller,
        title: r.title,
        url: r.url,
        published_on: r.publishedOn,
        company: r.company,
        company_key: r.company ? companyKey(r.company) || null : null,
        ticker: r.ticker,
      }));
      const { error } = await supabase.from("short_reports").upsert(rows, { onConflict: "url" });
      if (error) throw error;
      console.log(`${source.name}: ${rows.length} report(s) upserted.`);
    } catch (err) {
      failures++;
      console.error(`${source.name}: failed:`, err instanceof Error ? err.message : err);
    }
  }

  if (failures === SHORT_REPORT_SOURCES.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
