-- Shortseller: offengelegte Netto-Leerverkaufspositionen (EU-Leerverkaufs-
-- verordnung, Art. 6 — Positionen ab 0,5 % werden mit Namen veröffentlicht).
-- Befüllt von scripts/ingest-short-positions.ts, angezeigt im Reiter
-- "Shortseller" unter /insider-kaeufe (nur Pro). Idempotent; setzt
-- public.is_pro() aus 2026-11-22_paywall_rls.sql voraus.

create table if not exists short_positions (
  id bigserial primary key,
  -- Register/Aufsicht: 'DE' (Bundesanzeiger), 'NL' (AFM)
  source_country text not null,
  holder text not null,
  issuer_name text not null,
  isin text not null,
  position_pct numeric not null,
  position_date date not null,
  -- Zeitpunkt, zu dem dieser Eintrag zuletzt im Register stand. Positionen,
  -- die nicht mehr gelistet sind, wurden unter 0,5 % reduziert/geschlossen.
  last_seen_at timestamptz not null default now(),
  ingested_at timestamptz not null default now(),
  unique (source_country, holder, isin, position_date)
);

create index if not exists short_positions_group_idx
  on short_positions (source_country, holder, isin, position_date desc);
create index if not exists short_positions_isin_idx on short_positions (isin);
create index if not exists short_positions_issuer_idx on short_positions using gin (issuer_name gin_trgm_ops);
create index if not exists short_positions_holder_idx on short_positions using gin (holder gin_trgm_ops);

alter table short_positions enable row level security;

drop policy if exists "Pro can read short_positions" on short_positions;
create policy "Pro can read short_positions"
  on short_positions for select
  to authenticated
  using ((select public.is_pro()));

-- Aktuell offene Positionen: je Inhaber + Aktie die neueste Meldung, sofern
-- sie beim letzten Abruf des jeweiligen Registers noch gelistet war, plus der
-- vorherige gemeldete Wert (für "erhöht/reduziert"). security_invoker, damit
-- die Pro-Policy der Tabelle auch für die View gilt.
drop view if exists short_positions_current;
create view short_positions_current
with (security_invoker = true) as
--
-- is_new: Die Position ist eine Erstmeldung. Die AFM (NL) liefert den ganzen
-- Meldungsverlauf, dort heißt "kein Vorwert" sicher "neu". Der Bundesanzeiger
-- (DE) liefert nur die letzte Meldung — dort ist eine Position erst dann
-- sicher neu, wenn sie nach unserem allerersten Import aufgetaucht ist.
select id, source_country, holder, issuer_name, isin, position_pct, position_date, previous_pct,
  (previous_pct is null and (source_country = 'NL' or group_first_seen > source_first_seen + interval '1 hour')) as is_new
from (
  select sp.*,
    lag(sp.position_pct) over (partition by sp.source_country, sp.holder, sp.isin order by sp.position_date) as previous_pct,
    row_number() over (partition by sp.source_country, sp.holder, sp.isin order by sp.position_date desc) as rn,
    max(sp.last_seen_at) over (partition by sp.source_country) as source_last_run,
    min(sp.ingested_at) over (partition by sp.source_country, sp.holder, sp.isin) as group_first_seen,
    min(sp.ingested_at) over (partition by sp.source_country) as source_first_seen
  from short_positions sp
) x
where rn = 1 and last_seen_at >= source_last_run - interval '1 hour';

grant select on short_positions_current to authenticated;
