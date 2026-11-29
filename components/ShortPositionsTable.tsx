import { useTranslations } from "next-intl";
import { countryLabel } from "@/lib/countries";
import type { Locale } from "@/i18n/routing";

export interface ShortPositionRow {
  id: number;
  source_country: string;
  holder: string;
  issuer_name: string;
  isin: string;
  position_pct: number;
  position_date: string;
  previous_pct: number | null;
  is_new: boolean;
}

const INTL_LOCALES: Record<Locale, string> = { de: "de-DE", en: "en-US", es: "es-ES" };

/** Offengelegte Netto-Leerverkaufspositionen (Reiter "Shortseller"). */
export function ShortPositionsTable({ rows, locale }: { rows: ShortPositionRow[]; locale: Locale }) {
  const t = useTranslations("insiderKaeufe.shortTable");
  const uiLocale = INTL_LOCALES[locale];
  const pct = new Intl.NumberFormat(uiLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const delta = new Intl.NumberFormat(uiLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "always" });
  const dateFmt = new Intl.DateTimeFormat(uiLocale, { dateStyle: "medium", timeZone: "UTC" });

  if (rows.length === 0) {
    return <p className="rounded-2xl border border-border bg-surface px-6 py-12 text-center text-sm text-muted">{t("empty")}</p>;
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="border-b border-border text-xs text-muted">
          <tr>
            <th className="px-4 py-3 font-medium">{t("date")}</th>
            <th className="px-4 py-3 font-medium">{t("company")}</th>
            <th className="px-4 py-3 font-medium">{t("holder")}</th>
            <th className="px-4 py-3 font-medium">{t("country")}</th>
            <th className="px-4 py-3 text-right font-medium">{t("position")}</th>
            <th className="px-4 py-3 text-right font-medium">{t("change")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const diff = row.previous_pct === null ? null : row.position_pct - row.previous_pct;
            return (
              <tr key={row.id} className="border-b border-border/60 last:border-0 hover:bg-surface-2">
                <td className="px-4 py-3 whitespace-nowrap text-muted">{dateFmt.format(new Date(row.position_date))}</td>
                <td className="max-w-64 px-4 py-3">
                  <div className="truncate font-medium text-foreground">{row.issuer_name}</div>
                  <div className="truncate font-mono text-xs text-muted">{row.isin}</div>
                </td>
                <td className="max-w-64 truncate px-4 py-3 text-foreground">{row.holder}</td>
                <td className="px-4 py-3 whitespace-nowrap text-muted">{countryLabel(row.source_country, locale)}</td>
                <td className="px-4 py-3 text-right font-mono whitespace-nowrap text-foreground tabular-nums">{pct.format(row.position_pct)} %</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  {row.is_new ? (
                    <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-xs font-medium text-red-300">{t("new")}</span>
                  ) : diff === null ? (
                    <span className="text-xs text-muted">–</span>
                  ) : diff === 0 ? (
                    <span className="text-xs text-muted">±0</span>
                  ) : (
                    <span className={"font-mono text-xs tabular-nums " + (diff > 0 ? "text-red-400" : "text-green-400")}>
                      {delta.format(diff)} {t("pp")}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
