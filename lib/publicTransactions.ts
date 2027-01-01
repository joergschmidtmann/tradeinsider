import { unstable_cache } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseReadClient } from "@/lib/supabaseClient";
import { applyBaseFilters, fetchDistinctValues, type ColumnFilterOption } from "@/lib/columnFilters";
import type { StockQuote, TransactionRow } from "@/components/TransactionsTable";
import type { Locale } from "@/i18n/routing";

// Zwischenspeicher für die frei zugänglichen Reiter (Politiker, Hedgefonds).
// Diese Daten sind für alle Besucher gleich, wurden aber bei jedem Aufruf mit
// einem Bündel von Abfragen neu geladen. Pro-Daten (Vorstand, Shortseller)
// gehören NICHT hierher: Der Cache kennt keine Nutzer. Gelesen wird deshalb
// bewusst mit dem anonymen Client, RLS gibt ihm nur die öffentlichen Zeilen.
//
// Fehler werden geworfen und dadurch nicht zwischengespeichert.

const REVALIDATE_SECONDS = 300;

export type PublicRole = "politician" | "hedge_fund";

export const TRANSACTION_COLUMNS =
  "id, issuer_name, issuer_ticker, owner_name, owner_title, source_country, transaction_date, shares, price_per_share, total_value, amount_range, currency, filing_url";

export interface PublicFilterOptions {
  company: ColumnFilterOption[];
  insider: ColumnFilterOption[];
  date: ColumnFilterOption[];
}

export interface TransactionPage {
  data: TransactionRow[];
  count: number | null;
  quotes: Record<string, StockQuote>;
}

/** Performance-since-purchase badge: only US tickers have a quote (see
 * scripts/ingest-prices.ts). Optional extra — without an answer the badge is
 * simply missing. */
export async function fetchQuotes(supabase: SupabaseClient, rows: TransactionRow[]): Promise<Record<string, StockQuote>> {
  const tickers = [...new Set(rows.map((row) => row.issuer_ticker).filter((t): t is string => !!t))];
  if (tickers.length === 0) return {};
  const { data } = await supabase.from("stock_quotes").select("ticker, price, currency").in("ticker", tickers);
  return Object.fromEntries((data ?? []).map((quote) => [quote.ticker, { price: quote.price, currency: quote.currency }]));
}

/** Auswahllisten der Spaltenfilter, ohne Suchbegriff. */
export const getPublicFilterOptions = unstable_cache(
  async (role: PublicRole, locale: Locale): Promise<PublicFilterOptions> => {
    const supabase = createSupabaseReadClient();
    const filters = { roles: [role], q: "" };
    const [company, insider, date] = await Promise.all([
      fetchDistinctValues(supabase, "issuer_name", filters, locale),
      fetchDistinctValues(supabase, "owner_name", filters, locale),
      fetchDistinctValues(supabase, "transaction_date", filters, locale),
    ]);
    return { company, insider, date };
  },
  ["public-transaction-filter-options"],
  { revalidate: REVALIDATE_SECONDS }
);

/** Erste Seite eines Reiters ohne Suche und Filter — der häufigste Aufruf. */
export const getPublicFirstPage = unstable_cache(
  async (role: PublicRole, pageSize: number): Promise<TransactionPage> => {
    const supabase = createSupabaseReadClient();
    const { data, error, count } = await applyBaseFilters(
      supabase.from("transactions").select(TRANSACTION_COLUMNS, { count: "exact" }),
      { roles: [role], q: "" }
    )
      .order("transaction_date", { ascending: false })
      .order("issuer_name", { ascending: true })
      .range(0, pageSize - 1);
    if (error) throw new Error(`transactions: ${error.message || "request failed"}`);
    const rows = (data ?? []) as TransactionRow[];
    return { data: rows, count, quotes: await fetchQuotes(supabase, rows) };
  },
  ["public-transactions-first-page"],
  { revalidate: REVALIDATE_SECONDS }
);
