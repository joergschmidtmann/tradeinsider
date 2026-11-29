import { useTranslations } from "next-intl";
import type { Locale } from "@/i18n/routing";

export interface ShortReportRow {
  id: number;
  short_seller: string;
  title: string;
  url: string;
  published_on: string;
  company: string | null;
  ticker: string | null;
}

export interface ShortTargetRow {
  id: number;
  short_seller: string;
  company: string | null;
  ticker: string | null;
  first_published: string;
  last_published: string;
  report_count: number;
  first_url: string;
}

const INTL_LOCALES: Record<Locale, string> = { de: "de-DE", en: "en-US", es: "es-ES" };

function makeDateFormatter(locale: Locale) {
  const fmt = new Intl.DateTimeFormat(INTL_LOCALES[locale], { dateStyle: "medium", timeZone: "UTC" });
  return (iso: string) => fmt.format(new Date(iso));
}

function StockCell({ company, ticker }: { company: string | null; ticker: string | null }) {
  return (
    <div className="min-w-0">
      <div className="truncate font-medium text-foreground">{company ?? ticker ?? "–"}</div>
      {company && ticker && <div className="truncate font-mono text-xs text-muted">{ticker}</div>}
    </div>
  );
}

/** Alle Short-Reports: Datum, Shortseller, Aktie, Titel mit Link zum Original. */
export function ShortReportsList({ rows, locale }: { rows: ShortReportRow[]; locale: Locale }) {
  const t = useTranslations("insiderKaeufe.shortReports");
  const date = makeDateFormatter(locale);
  if (rows.length === 0) {
    return <p className="rounded-2xl border border-border bg-surface px-6 py-12 text-center text-sm text-muted">{t("empty")}</p>;
  }
  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="border-b border-border text-xs text-muted">
          <tr>
            <th className="px-4 py-3 font-medium">{t("date")}</th>
            <th className="px-4 py-3 font-medium">{t("shortSeller")}</th>
            <th className="px-4 py-3 font-medium">{t("stock")}</th>
            <th className="px-4 py-3 font-medium">{t("report")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-border/60 align-top last:border-0 hover:bg-surface-2">
              <td className="px-4 py-3 whitespace-nowrap text-muted">{date(row.published_on)}</td>
              <td className="px-4 py-3 whitespace-nowrap text-foreground">{row.short_seller}</td>
              <td className="max-w-56 px-4 py-3">
                <StockCell company={row.company} ticker={row.ticker} />
              </td>
              <td className="px-4 py-3">
                <a href={row.url} target="_blank" rel="noopener noreferrer nofollow" className="text-foreground hover:underline">
                  {row.title}
                  <span className="ml-1 text-muted" aria-hidden>
                    ↗
                  </span>
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Aktien im Fokus: eine Zeile je Aktie und Shortseller. */
export function ShortTargetsTable({ rows, locale }: { rows: ShortTargetRow[]; locale: Locale }) {
  const t = useTranslations("insiderKaeufe.shortReports");
  const date = makeDateFormatter(locale);
  if (rows.length === 0) {
    return <p className="rounded-2xl border border-border bg-surface px-6 py-12 text-center text-sm text-muted">{t("empty")}</p>;
  }
  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-border text-xs text-muted">
          <tr>
            <th className="px-4 py-3 font-medium">{t("stock")}</th>
            <th className="px-4 py-3 font-medium">{t("shortSeller")}</th>
            <th className="px-4 py-3 font-medium">{t("publishedOn")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-border/60 last:border-0 hover:bg-surface-2">
              <td className="max-w-72 px-4 py-3">
                <StockCell company={row.company} ticker={row.ticker} />
              </td>
              <td className="px-4 py-3 whitespace-nowrap text-foreground">{row.short_seller}</td>
              <td className="px-4 py-3 whitespace-nowrap">
                <a href={row.first_url} target="_blank" rel="noopener noreferrer nofollow" className="text-foreground hover:underline">
                  {date(row.first_published)}
                </a>
                {row.report_count > 1 && (
                  <div className="text-xs text-muted">
                    {t("followUps", { count: row.report_count - 1, date: date(row.last_published) })}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
