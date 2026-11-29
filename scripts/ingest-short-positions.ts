import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import { SHORT_POSITION_SOURCES as SOURCES } from "./lib/shortPositionSources";

/**
 * Shortseller: imports the public registers of disclosed net short positions
 * (EU Short Selling Regulation — positions ≥ 0.5 % are published with the
 * holder's name) into `short_positions`.
 *
 *   - DE: Bundesanzeiger CSV export (needs the session cookie from the page)
 *   - NL: AFM "Netto shortposities actueel" CSV export
 *
 * Every row seen in a run gets last_seen_at = now; the view
 * `short_positions_current` treats a position as open only if its newest
 * notification was still listed in the latest run of its register.
 *
 * UK is deliberately missing: since July 2026 the FCA publishes only aggregated
 * net short positions per issuer, without holder names.
 */

const UPSERT_BATCH = 500;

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

  for (const source of SOURCES) {
    try {
      const records = await source.fetch();
      // Plausibilitätsprüfung: Ein (fast) leeres Register ist eher ein
      // geänderter Export als echte Realität — dann nichts schreiben, sonst
      // würden alle offenen Positionen fälschlich als geschlossen gelten.
      if (records.length < source.minRows) {
        throw new Error(`only ${records.length} rows parsed — export format changed?`);
      }

      const seenAt = new Date().toISOString();
      const byKey = new Map<string, Record<string, unknown>>();
      for (const r of records) {
        byKey.set(`${r.holder}|${r.isin}|${r.positionDate}`, {
          source_country: source.country,
          holder: r.holder,
          issuer_name: r.issuerName,
          isin: r.isin,
          position_pct: r.positionPct,
          position_date: r.positionDate,
          last_seen_at: seenAt,
        });
      }
      const rows = [...byKey.values()];
      for (let i = 0; i < rows.length; i += UPSERT_BATCH) {
        const { error } = await supabase
          .from("short_positions")
          .upsert(rows.slice(i, i + UPSERT_BATCH), { onConflict: "source_country,holder,isin,position_date" });
        if (error) throw error;
      }
      console.log(`${source.country}: ${rows.length} notification(s) upserted.`);
    } catch (err) {
      failures++;
      console.error(`${source.country}: short-position import failed:`, err);
    }
  }

  if (failures === SOURCES.length) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
