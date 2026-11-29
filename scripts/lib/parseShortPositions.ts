/**
 * Parser for the public registers of disclosed net short positions (EU Short
 * Selling Regulation, Art. 6: positions ≥ 0.5 % of the issued share capital are
 * published with the holder's name).
 *
 *   - DE: Bundesanzeiger "Netto-Leerverkaufspositionen" CSV — comma separated,
 *     UTF-8 with BOM, decimal comma, ISO dates. Only the latest notification per
 *     holder/issuer that is still ≥ 0.5 %.
 *   - NL: AFM "Netto shortposities actueel" CSV — semicolon separated, decimal
 *     point, "YYYY-MM-DD 00:00:00" dates, followed by disclaimer lines. Contains
 *     the full notification history of every currently open position.
 *
 * Pure functions (no network) — see parseShortPositions.test.ts.
 */

export interface ShortPositionRecord {
  holder: string;
  issuerName: string;
  isin: string;
  positionPct: number;
  positionDate: string; // YYYY-MM-DD
}

/** Splits one CSV line honoring double quotes ("" = escaped quote). */
export function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const ISIN_RE = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
const DATE_RE = /^(\d{4}-\d{2}-\d{2})/;

function toRecord(holder: string, issuer: string, isin: string, pct: string, date: string): ShortPositionRecord | null {
  const positionPct = Number(pct.replace(",", "."));
  const d = DATE_RE.exec(date);
  const cleanIsin = isin.toUpperCase();
  if (!holder || !issuer || !ISIN_RE.test(cleanIsin) || !Number.isFinite(positionPct) || !d) return null;
  return { holder, issuerName: issuer, isin: cleanIsin, positionPct, positionDate: d[1] };
}

function parseRegister(csv: string, delimiter: string): ShortPositionRecord[] {
  const lines = csv.replace(/^﻿/, "").split(/\r?\n/);
  const out: ShortPositionRecord[] = [];
  // Erste Zeile ist der Header; Zeilen, die nicht 5 gültige Felder ergeben
  // (Leerzeilen, Disclaimer der AFM), werden übersprungen.
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const cols = splitCsvLine(line, delimiter);
    if (cols.length < 5) continue;
    const rec = toRecord(cols[0], cols[1], cols[2], cols[3], cols[4]);
    if (rec) out.push(rec);
  }
  return out;
}

export function parseBundesanzeigerCsv(csv: string): ShortPositionRecord[] {
  return parseRegister(csv, ",");
}

export function parseAfmCsv(csv: string): ShortPositionRecord[] {
  return parseRegister(csv, ";");
}
