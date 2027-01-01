import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SearchBar } from "@/components/SearchBar";
import { RoleToggle } from "@/components/RoleToggle";
import { TransactionsTable, type TransactionRow } from "@/components/TransactionsTable";
import { PaywallCard } from "@/components/PaywallCard";
import { ShortSellerView } from "./ShortSellerView";
import { applyBaseFilters, applySignalRange, fetchDistinctValues, fetchSignalCounts, type ColumnFilterOption } from "@/lib/columnFilters";
import { getPublicFilterOptions, getPublicFirstPage, fetchQuotes, TRANSACTION_COLUMNS, type TransactionPage } from "@/lib/publicTransactions";
import { getEurRates } from "@/lib/fxRates";
import type { Locale } from "@/i18n/routing";

export async function generateMetadata({ params }: { params: Promise<{ locale: Locale }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "metadata" });
  return { title: t("insiderKaeufeTitle"), description: t("insiderKaeufeDescription") };
}

const PAGE_SIZE = 50;

const ROLES = ["management_board", "politician", "hedge_fund"] as const;
type Role = (typeof ROLES)[number];

function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

const ROLE_KEYS: Record<Role, "managementBoard" | "politician" | "hedgeFund"> = {
  management_board: "managementBoard",
  politician: "politician",
  hedge_fund: "hedgeFund",
};

interface FilterOptions {
  company: ColumnFilterOption[];
  insider: ColumnFilterOption[];
  country: ColumnFilterOption[];
  date: ColumnFilterOption[];
  signal: ColumnFilterOption[];
}

const NO_OPTIONS: FilterOptions = { company: [], insider: [], country: [], date: [], signal: [] };

interface PageProps {
  params: Promise<{ locale: Locale }>;
  searchParams: Promise<{
    q?: string;
    page?: string;
    role?: string;
    company?: string;
    insider?: string;
    country?: string;
    date?: string;
    signal?: string;
    view?: string;
  }>;
}

export default async function InsiderKaeufePage({ params, searchParams }: PageProps) {
  const { locale } = await params;
  const sp = await searchParams;
  const t = await getTranslations("insiderKaeufe");
  const q = (sp.q ?? "").trim().slice(0, 100);
  const page = Math.max(1, Number(sp.page) || 1);

  // Shortseller (offengelegte Leerverkaufspositionen) hat eine eigene
  // Datenquelle und Tabelle — siehe ShortSellerView.tsx.
  if (sp.role === "short_seller") {
    return <ShortSellerView locale={locale} q={q} page={page} country={sp.country} view={sp.view} />;
  }
  const role: Role = isRole(sp.role ?? "") ? (sp.role as Role) : "management_board";
  const company = (sp.company ?? "").trim().slice(0, 200) || undefined;
  const insider = (sp.insider ?? "").trim().slice(0, 200) || undefined;
  const country = (sp.country ?? "").trim().slice(0, 10) || undefined;
  const date = (sp.date ?? "").trim().slice(0, 10) || undefined;
  const signal = ["strong", "medium", "weak"].includes(sp.signal ?? "") ? sp.signal : undefined;
  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;
  const roleKey = ROLE_KEYS[role];
  const heroCopy = {
    eyebrow: t(`hero.${roleKey}.eyebrow`),
    highlight: t(`hero.${roleKey}.highlight`),
    subject: t(`hero.${roleKey}.subject`),
  };
  const isVorstand = role === "management_board";
  // "Vorstand" in the UI covers both management_board and supervisory_board
  // rows — Germany/Austria's two-tier board structure doesn't cleanly map to
  // a single "insider" category otherwise, and per-row owner_title still
  // shows which one a given transaction actually was.
  const roles = isVorstand ? ["management_board", "supervisory_board"] : [role];
  const baseFilters = { roles, q };

  // Vorstand/Aufsichtsrat data is Pro-only — check before running any query
  // so free/logged-out visitors never receive the underlying rows at all.
  let isLoggedIn = false;
  let isPro = false;
  // Mit Nutzer-Session abfragen: Die RLS-Policies auf `transactions` geben
  // Vorstand/Aufsichtsrat nur Pro-Nutzern frei (supabase/migrations/2026-11-22_paywall_rls.sql).
  const authClient = await createSupabaseServerClient();
  if (isVorstand) {
    const {
      data: { user },
    } = await authClient.auth.getUser();
    isLoggedIn = !!user;
    if (user) {
      const { data: profile } = await authClient.from("profiles").select("tier").eq("id", user.id).single();
      isPro = profile?.tier === "pro";
    }
  }
  const gated = isVorstand && !isPro;

  const supabase = authClient;
  let query = applyBaseFilters(
    supabase
      .from("transactions")
      .select(
        TRANSACTION_COLUMNS,
        { count: "exact" }
      ),
    baseFilters
  )
    .order("transaction_date", { ascending: false })
    .order("issuer_name", { ascending: true })
    .range(from, to);

  if (company) query = query.eq("issuer_name", company);
  if (insider) query = query.eq("owner_name", insider);
  if (country) query = query.eq("source_country", country);
  if (date) query = query.eq("transaction_date", date);
  if (signal) query = applySignalRange(query, signal);

  // Die freien Reiter kommen, soweit für alle gleich, aus dem Zwischenspeicher
  // (lib/publicTransactions.ts). Vorstand-Daten sind Pro-only und werden immer
  // mit der Nutzer-Session gelesen.
  const loadRows = async (): Promise<TransactionPage> => {
    if (role !== "management_board" && page === 1 && !q && !company && !insider && !country && !date && !signal) {
      return getPublicFirstPage(role, PAGE_SIZE);
    }
    const { data, error, count } = await query;
    if (error) throw new Error(`transactions: ${error.message || "request failed"}`);
    const loaded = (data ?? []) as TransactionRow[];
    return { data: loaded, count, quotes: await fetchQuotes(supabase, loaded) };
  };
  const loadOptions = async (): Promise<FilterOptions> => {
    if (role !== "management_board" && !q) {
      return { ...NO_OPTIONS, ...(await getPublicFilterOptions(role, locale)) };
    }
    const [companyList, insiderList, countryList, dateList, signalList] = await Promise.all([
      fetchDistinctValues(supabase, "issuer_name", baseFilters, locale),
      fetchDistinctValues(supabase, "owner_name", baseFilters, locale),
      isVorstand ? fetchDistinctValues(supabase, "source_country", baseFilters, locale) : [],
      fetchDistinctValues(supabase, "transaction_date", baseFilters, locale),
      isVorstand ? fetchSignalCounts(supabase, baseFilters) : [],
    ]);
    return { company: companyList, insider: insiderList, country: countryList, date: dateList, signal: signalList };
  };

  // Fehlen nur die Filterlisten, bleibt die Tabelle trotzdem nutzbar.
  const [result, options, eurRates] = gated
    ? [{ data: [], count: 0, quotes: {} }, NO_OPTIONS, {}]
    : await Promise.all([
        loadRows().catch((error) => {
          console.error(error);
          return null;
        }),
        loadOptions().catch((error) => {
          console.error(error);
          return NO_OPTIONS;
        }),
        getEurRates(),
      ]);
  const count = result?.count ?? null;
  const rows: TransactionRow[] = result?.data ?? [];
  const hasNextPage = count !== null && to + 1 < count;

  return (
    <main className="flex-1">
      <section className="mx-auto max-w-4xl px-4 pt-20 pb-12 text-center sm:px-6 sm:pt-28">
        <span className="inline-flex items-center rounded-full border border-border px-3 py-1 text-xs font-medium tracking-wide text-muted uppercase">
          {heroCopy.eyebrow}
        </span>
        <h1 className="mt-6 text-5xl font-semibold tracking-tight text-balance sm:text-6xl">
          {t("titlePrefix")} <span className="text-gradient">{heroCopy.highlight}</span>
        </h1>
        <p className="mx-auto mt-5 max-w-xl text-lg text-muted text-balance">
          {t("subtitleTemplate", { subject: heroCopy.subject })}
        </p>
        <div className="mt-8 flex flex-col items-center gap-3">
          <RoleToggle activeCode={role} q={q} />
          {isVorstand && <p className="text-xs text-muted">{t("availability")}</p>}
          {role === "hedge_fund" && <p className="max-w-md text-xs text-muted">{t("hedgeFundNote")}</p>}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
        <div className="border-b border-border pb-6">
          <h2 className="text-xl font-semibold">{t("recentPurchases")}</h2>
        </div>

        {gated ? (
          <div className="mt-6">
            <PaywallCard isLoggedIn={isLoggedIn} />
          </div>
        ) : (
          <>
            <div className="mt-6">
              <SearchBar
                initialQuery={q}
                role={role}
                company={company}
                insider={insider}
                country={country}
                date={date}
                signal={signal}
                locale={locale}
              />
            </div>

            {result === null ? (
              <p className="text-sm text-red-400">{t("loadError")}</p>
            ) : (
              <>
                <TransactionsTable
                  rows={rows}
                  companyOptions={options.company}
                  insiderOptions={options.insider}
                  countryOptions={options.country}
                  dateOptions={options.date}
                  signalOptions={options.signal}
                  role={role}
                  q={q}
                  company={company}
                  insider={insider}
                  country={country}
                  date={date}
                  signal={signal}
                  showBuySignal={isVorstand}
                  showCountry={isVorstand}
                  eurRates={eurRates}
                  locale={locale}
                  quotes={result.quotes}
                />
                <div className="mt-6 flex items-center justify-between text-sm">
                  {page > 1 ? (
                    <Link
                      href={{
                        pathname: "/insider-kaeufe",
                        query: {
                          ...(q ? { q } : {}),
                          role,
                          ...(company ? { company } : {}),
                          ...(insider ? { insider } : {}),
                          ...(country ? { country } : {}),
                          ...(date ? { date } : {}),
                          ...(signal ? { signal } : {}),
                          page: page - 1,
                        },
                      }}
                      className="text-muted hover:text-foreground"
                    >
                      {t("back")}
                    </Link>
                  ) : (
                    <span />
                  )}
                  {hasNextPage && (
                    <Link
                      href={{
                        pathname: "/insider-kaeufe",
                        query: {
                          ...(q ? { q } : {}),
                          role,
                          ...(company ? { company } : {}),
                          ...(insider ? { insider } : {}),
                          ...(country ? { country } : {}),
                          ...(date ? { date } : {}),
                          ...(signal ? { signal } : {}),
                          page: page + 1,
                        },
                      }}
                      className="text-muted hover:text-foreground"
                    >
                      {t("next")}
                    </Link>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </section>
    </main>
  );
}
