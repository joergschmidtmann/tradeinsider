import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { RoleToggle } from "@/components/RoleToggle";
import { SearchBar } from "@/components/SearchBar";
import { PaywallCard } from "@/components/PaywallCard";
import { ShortPositionsTable, type ShortPositionRow } from "@/components/ShortPositionsTable";
import { ShortReportsList, ShortTargetsTable, type ShortReportRow, type ShortTargetRow } from "@/components/ShortReportsList";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getViewerAccess } from "@/lib/supabase/viewer";
import { countryLabel } from "@/lib/countries";
import type { Locale } from "@/i18n/routing";

const PAGE_SIZE = 50;
const COUNTRIES = ["DE", "NL"] as const;
export const SHORT_VIEWS = ["positions", "reports", "focus"] as const;
export type ShortView = (typeof SHORT_VIEWS)[number];

/** Reiter "Shortseller" unter /insider-kaeufe, drei Ansichten:
 *   - positions: offengelegte Netto-Leerverkaufspositionen (Bundesanzeiger, AFM)
 *   - reports:   alle Short-Reports aktivistischer Shortseller (Link zum Original)
 *   - focus:     Aktien im Fokus — je Aktie und Shortseller der erste Report
 * Pro-only — die Prüfung läuft vor jeder Abfrage, zusätzlich sperren die
 * RLS-Policies auf short_positions/short_reports die Daten. */
export async function ShortSellerView({
  locale,
  q,
  page,
  country,
  view: rawView,
}: {
  locale: Locale;
  q: string;
  page: number;
  country?: string;
  view?: string;
}) {
  const view: ShortView = SHORT_VIEWS.find((v) => v === rawView) ?? "positions";
  const t = await getTranslations("insiderKaeufe");
  const activeCountry = COUNTRIES.find((c) => c === country);
  const access = await getViewerAccess();

  let rows: ShortPositionRow[] = [];
  let reports: ShortReportRow[] = [];
  let targets: ShortTargetRow[] = [];
  let total = 0;
  let loadError = false;
  if (access.isPro) {
    const supabase = await createSupabaseServerClient();
    const from = (page - 1) * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    // PostgREST-Filter-Sonderzeichen entfernen, damit die Suche den or()-Ausdruck nicht bricht.
    const safeQ = q.replace(/[%,().*:"\\]/g, " ").trim();

    if (view === "positions") {
      let query = supabase
        .from("short_positions_current")
        .select("id, source_country, holder, issuer_name, isin, position_pct, position_date, previous_pct, is_new", { count: "exact" });
      if (safeQ) query = query.or(`issuer_name.ilike.%${safeQ}%,holder.ilike.%${safeQ}%,isin.eq.${safeQ.toUpperCase()}`);
      if (activeCountry) query = query.eq("source_country", activeCountry);
      const { data, error, count } = await query
        .order("position_date", { ascending: false })
        .order("position_pct", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to);
      rows = (data ?? []) as ShortPositionRow[];
      total = count ?? 0;
      loadError = !!error;
    } else if (view === "reports") {
      let query = supabase
        .from("short_reports")
        .select("id, short_seller, title, url, published_on, company, ticker", { count: "exact" });
      if (safeQ) query = query.or(`company.ilike.%${safeQ}%,short_seller.ilike.%${safeQ}%,title.ilike.%${safeQ}%,ticker.eq.${safeQ.toUpperCase()}`);
      const { data, error, count } = await query
        .order("published_on", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to);
      reports = (data ?? []) as ShortReportRow[];
      total = count ?? 0;
      loadError = !!error;
    } else {
      let query = supabase
        .from("short_report_targets")
        .select("id, short_seller, company, ticker, first_published, last_published, report_count, first_url", { count: "exact" });
      if (safeQ) query = query.or(`company.ilike.%${safeQ}%,short_seller.ilike.%${safeQ}%,ticker.eq.${safeQ.toUpperCase()}`);
      const { data, error, count } = await query
        .order("first_published", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to);
      targets = (data ?? []) as ShortTargetRow[];
      total = count ?? 0;
      loadError = !!error;
    }
  }
  const hasNextPage = page * PAGE_SIZE < total;

  const pageQuery = (p: number) => ({
    role: "short_seller",
    ...(view !== "positions" ? { view } : {}),
    ...(q ? { q } : {}),
    ...(activeCountry ? { country: activeCountry } : {}),
    ...(p > 1 ? { page: p } : {}),
  });

  return (
    <main className="flex-1">
      <section className="mx-auto max-w-4xl px-4 pt-20 pb-12 text-center sm:px-6 sm:pt-28">
        <span className="inline-flex items-center rounded-full border border-border px-3 py-1 text-xs font-medium tracking-wide text-muted uppercase">
          {t("hero.shortSeller.eyebrow")}
        </span>
        <h1 className="mt-6 text-5xl font-semibold tracking-tight text-balance sm:text-6xl">
          {t("hero.shortSeller.titlePrefix")} <span className="text-gradient">{t("hero.shortSeller.highlight")}</span>
        </h1>
        <p className="mx-auto mt-5 max-w-xl text-lg text-muted text-balance">{t("hero.shortSeller.subtitle")}</p>
        <div className="mt-8 flex flex-col items-center gap-3">
          <RoleToggle activeCode="short_seller" q={q} />
          <div className="inline-flex max-w-full overflow-x-auto rounded-full border border-border bg-surface p-1 text-sm">
            {SHORT_VIEWS.map((v) => (
              <Link
                key={v}
                href={{ pathname: "/insider-kaeufe", query: { role: "short_seller", ...(v !== "positions" ? { view: v } : {}), ...(q ? { q } : {}) } }}
                className={
                  v === view
                    ? "rounded-full bg-white/10 px-4 py-1.5 font-medium whitespace-nowrap text-foreground"
                    : "rounded-full px-4 py-1.5 whitespace-nowrap text-muted transition-colors hover:text-foreground"
                }
              >
                {t(`shortViews.${v}.label`)}
              </Link>
            ))}
          </div>
          <p className="max-w-md text-xs text-muted">{t(`shortViews.${view}.note`)}</p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
        <div className="border-b border-border pb-6">
          <h2 className="text-xl font-semibold">{t(`shortViews.${view}.heading`)}</h2>
        </div>

        {!access.isPro ? (
          <div className="mt-6">
            <PaywallCard isLoggedIn={access.isLoggedIn} description={t("shortSellerPaywall")} />
          </div>
        ) : (
          <>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="w-full sm:max-w-md sm:flex-1">
                <SearchBar
                  initialQuery={q}
                  role="short_seller"
                  country={activeCountry}
                  locale={locale}
                  placeholder={t(`shortViews.${view}.searchPlaceholder`)}
                  extraParams={view !== "positions" ? { view } : undefined}
                />
              </div>
              {view === "positions" && (
                <div className="inline-flex max-w-full self-start overflow-x-auto rounded-full border border-border bg-surface p-1 text-sm">
                  {[undefined, ...COUNTRIES].map((c) => (
                    <Link
                      key={c ?? "all"}
                      href={{ pathname: "/insider-kaeufe", query: { role: "short_seller", ...(q ? { q } : {}), ...(c ? { country: c } : {}) } }}
                      className={
                        c === activeCountry
                          ? "rounded-full bg-gradient-accent px-4 py-1.5 font-medium whitespace-nowrap text-black"
                          : "rounded-full px-4 py-1.5 whitespace-nowrap text-muted transition-colors hover:text-foreground"
                      }
                    >
                      {c ? countryLabel(c, locale) : t("allCountries")}
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {loadError ? (
              <p className="text-sm text-red-400">{t("loadError")}</p>
            ) : (
              <>
                {view === "positions" && <ShortPositionsTable rows={rows} locale={locale} />}
                {view === "reports" && <ShortReportsList rows={reports} locale={locale} />}
                {view === "focus" && <ShortTargetsTable rows={targets} locale={locale} />}
                <div className="mt-6 flex items-center justify-between text-sm">
                  {page > 1 ? (
                    <Link href={{ pathname: "/insider-kaeufe", query: pageQuery(page - 1) }} className="text-muted hover:text-foreground">
                      {t("back")}
                    </Link>
                  ) : (
                    <span />
                  )}
                  {hasNextPage && (
                    <Link href={{ pathname: "/insider-kaeufe", query: pageQuery(page + 1) }} className="text-muted hover:text-foreground">
                      {t("next")}
                    </Link>
                  )}
                </div>
                <p className="mt-6 max-w-3xl text-xs text-muted">{t(view === "positions" ? "shortSellerFootnote" : "shortReportsFootnote")}</p>
              </>
            )}
          </>
        )}
      </section>
    </main>
  );
}
