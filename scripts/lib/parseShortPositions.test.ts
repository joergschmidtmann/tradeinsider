import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAfmCsv, parseBundesanzeigerCsv, splitCsvLine } from "./parseShortPositions";

// Auszüge aus den echten Registern (Stand 29.11.2026), Format unverändert.
const BUNDESANZEIGER = `﻿"Positionsinhaber","Emittent","ISIN","Position","Datum"
"Ilex Capital Partners (UK) LLP","Beiersdorf Aktiengesellschaft","DE0005200000","0,53","2026-11-26"
"D. E. Shaw & Co., L.P.","TAG Immobilien AG","DE0008303504","1,05","2026-11-20"
"Marshall Wace LLP","VOLKSWAGEN AKTIENGESELLSCHAFT","DE0007664005","0,69","2026-11-26"
`;

const AFM = `"Positie houder";"Naam van de emittent";"ISIN";"Netto Shortpositie";"Positiedatum"
"Actus Ray Partners Limited";"PostNL N.V.";"NL0009739416";"0.80";"2026-11-26 00:00:00"
"AQR Capital Management, LLC";"Signify N.V.";"NL0011821392";"0.89";"2026-09-04 00:00:00"
"AQR Capital Management, LLC";"Signify N.V.";"NL0011821392";"0.97";"2026-07-29 00:00:00"

"Disclaimer CSV"
"Datum laatste update 29 Nov 2026"
`;

test("splitCsvLine handles quotes, embedded delimiters and escaped quotes", () => {
  assert.deepEqual(splitCsvLine('"a, b","c""d",e', ","), ["a, b", 'c"d', "e"]);
  assert.deepEqual(splitCsvLine('"x";"y;z"', ";"), ["x", "y;z"]);
});

test("Bundesanzeiger: BOM, decimal comma, commas inside holder names", () => {
  const rows = parseBundesanzeigerCsv(BUNDESANZEIGER);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1], {
    holder: "D. E. Shaw & Co., L.P.",
    issuerName: "TAG Immobilien AG",
    isin: "DE0008303504",
    positionPct: 1.05,
    positionDate: "2026-11-20",
  });
  assert.equal(rows[0].holder, "Ilex Capital Partners (UK) LLP");
});

test("AFM: semicolons, datetime, skips disclaimer lines, keeps history", () => {
  const rows = parseAfmCsv(AFM);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1], {
    holder: "AQR Capital Management, LLC",
    issuerName: "Signify N.V.",
    isin: "NL0011821392",
    positionPct: 0.89,
    positionDate: "2026-09-04",
  });
});

test("invalid rows are dropped", () => {
  const rows = parseAfmCsv(`h\n"A";"B";"NOT-AN-ISIN";"0.5";"2026-01-01"\n"A";"B";"NL0011821392";"x";"2026-01-01"`);
  assert.equal(rows.length, 0);
});
