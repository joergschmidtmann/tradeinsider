-- Short-Reports: Veröffentlichungen aktivistischer Shortseller (Muddy Waters,
-- Viceroy, Spruce Point, Blue Orca, Grizzly, Fuzzy Panda, Morpheus).
-- Gespeichert werden nur Metadaten + Link zum Original, nie der Bericht
-- selbst. Befüllt von scripts/ingest-short-reports.ts, angezeigt im Reiter
-- "Shortseller" unter /insider-kaeufe (nur Pro). Idempotent; setzt
-- public.is_pro() aus 2026-11-22_paywall_rls.sql voraus.

create table if not exists short_reports (
  id bigserial primary key,
  source text not null,
  short_seller text not null,
  title text not null,
  url text not null unique,
  published_on date not null,
  company text,
  -- Normalisierter Firmenname zum Gruppieren von Schreibvarianten
  -- ("Sunrun Inc." = "Sunrun"), siehe companyKey() in scripts/lib/shortReports.ts.
  company_key text,
  ticker text,
  ingested_at timestamptz not null default now()
);

create index if not exists short_reports_published_idx on short_reports (published_on desc);
create index if not exists short_reports_title_idx on short_reports using gin (title gin_trgm_ops);

alter table short_reports enable row level security;

drop policy if exists "Pro can read short_reports" on short_reports;
create policy "Pro can read short_reports"
  on short_reports for select
  to authenticated
  using ((select public.is_pro()));

-- "Aktien im Fokus": eine Zeile je Aktie und Shortseller, mit Datum des
-- ersten Berichts (Start der Short-Kampagne), Anzahl und Datum des letzten
-- Berichts. Nur Berichte, deren Aktie bestimmt werden konnte.
drop view if exists short_report_targets;
create view short_report_targets
with (security_invoker = true) as
select
  min(id) as id,
  short_seller,
  (array_agg(company order by published_on desc) filter (where company is not null))[1] as company,
  (array_agg(ticker order by published_on desc) filter (where ticker is not null))[1] as ticker,
  min(published_on) as first_published,
  max(published_on) as last_published,
  count(*) as report_count,
  (array_agg(url order by published_on asc, id asc))[1] as first_url
from short_reports
where company_key is not null or ticker is not null
group by short_seller, coalesce(company_key, lower(ticker));

grant select on short_report_targets to authenticated;
