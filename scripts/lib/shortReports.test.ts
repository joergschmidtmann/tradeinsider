import { test } from "node:test";
import assert from "node:assert/strict";
import {
  companyFromTitle,
  companyKey,
  extractTicker,
  fillCompanies,
  isShortReport,
  parseMuddyWaters,
  parseRss,
  parseSprucePoint,
  parseViceroy,
  toIsoDate,
} from "./shortReports";

// Ausschnitte der echten Seiten (Stand 29.11.2026), Markup unverändert gekürzt.
const MUDDY = `<tbody> <tr> <td class="first"><span class="reports-table__new-tag">New</span><a href="https://muddywatersresearch.com/research/2026/mw-short-nvda/" title="x">MW is Short NVIDIA: More Questions About China (NVDA US)</a></td> <td class="mid"><a href="https://muddywatersresearch.com/company/2026/" rel="tag">2026</a></td> <td class="last">2026-11-17</td> </tr><tr> <td class="first"><a href="https://muddywatersresearch.com/research/2026/sofi-11-questions/" title="x">SOFI: Eleven Questions, Zero Answers (SOFI US)</a></td> <td class="mid"><a href="#">2026</a></td> <td class="last">2026-03-31</td> </tr><tr> <td class="first"><a href="https://muddywatersresearch.com/research/2026/mw-short-0317/" title="x">MW is Short SoFi Technologies, Inc. (SOFI US)</a></td> <td class="mid"><a href="#">2026</a></td> <td class="last">2026-03-17</td> </tr>`;

const VICEROY = `<a href="https://viceroyresearch.org/publications/blue-moon-metals-the-permit-gets-revoked" class="group"> <div class="bg-vr-red p-4"> <h3 class="text-lg">Blue Moon Metals - The Permit Gets Revoked</h3> <!--[if BLOCK]><![endif]--> <time class="text-xs"> Published 2 days ago: Nov 27, 2026 </time>`;

const SPRUCE = `<div class="research-list-wrap"><div class="research-date">Nov 17, 2026</div><a href="/research/groupe-dynamite-inc" class="w-inline-block"><h3 class="research-h3">Groupe Dynamite Inc.</h3></a><div class="stock-designation"><div>TSX:</div><div class="uppercase">GRGD</div></div><div class="options-wrapper"><div class="industry-position"><div class="font-bold">Position:</div><div>Short</div></div></div><a href="/research/groupe-dynamite-inc" class="button">View Report</a></div>
<div class="research-list-wrap"><div class="research-date">Oct 1, 2026</div><a href="/research/some-long" class="w-inline-block"><h3 class="research-h3">Some Long Corp</h3></a><div class="stock-designation"><div>NYSE:</div><div class="uppercase">LNG</div></div><div class="options-wrapper"><div class="industry-position"><div class="font-bold">Position:</div><div>Long</div></div></div><a href="/research/some-long" class="button">View Report</a></div>`;

const RSS = `<?xml version="1.0"?><rss><channel>
<item><title>Blue Orca is Short Sigma Lithium Corporation</title><link>https://www.blueorcacapital.com/a/</link><pubDate>Thu, 26 Feb 2026 12:00:00 +0000</pubDate><category><![CDATA[Reports]]></category></item>
<item><title>Sigma Lithium Brazilian Court Records</title><link>https://www.blueorcacapital.com/b/</link><pubDate>Thu, 26 Feb 2026 13:00:00 +0000</pubDate><category><![CDATA[Reports]]></category></item>
<item><title>Blue Orca is Long Rohm (6963 JP)</title><link>https://www.blueorcacapital.com/c/</link><pubDate>Mon, 19 Oct 2026 08:00:00 +0000</pubDate></item>
<item><title>Media Coverage on Grizzly Research&#8217;s Investigation Into NIO Inc.</title><link>https://x/d</link><pubDate>Tue, 29 Sep 2026 08:00:00 +0000</pubDate></item>
<item><title>Grizzly CEO Interviewed by CNBC</title><link>https://x/e</link><pubDate>Sat, 19 Sep 2026 08:00:00 +0000</pubDate><category>news</category></item>
</channel></rss>`;

test("dates", () => {
  assert.equal(toIsoDate("Published 2 days ago: Nov 27, 2026"), "2026-11-27");
  assert.equal(toIsoDate("Thu, 26 Feb 2026 12:00:00 +0000"), "2026-02-26");
  assert.equal(toIsoDate("Sept 3, 2025"), "2025-09-03");
  assert.equal(toIsoDate("2026-11-17"), "2026-11-17");
});

test("tickers", () => {
  assert.equal(extractTicker("MW is Short NVIDIA: More Questions (NVDA US)"), "NVDA");
  assert.equal(extractTicker("MW is Short Edison International (US EIX)"), "EIX");
  assert.equal(extractTicker("MW is Short Ensign (NASDAQ: ENSG)"), "ENSG");
  assert.equal(extractTicker("International Games System (TPEx: 3293) — Profits"), "3293");
  assert.equal(extractTicker("BillionToOne (BLLN) – Allegations"), "BLLN");
  assert.equal(extractTicker("No ticker here"), null);
});

test("company from title", () => {
  assert.equal(companyFromTitle("Blue Orca is Short EquipmentShare Inc"), "EquipmentShare Inc");
  assert.equal(companyFromTitle("Fervo Energy: Big Tech's Clean Energy Bet"), "Fervo Energy");
  assert.equal(companyFromTitle("Gerresheimer AG – A Conflicted Acquisition"), "Gerresheimer AG");
  assert.equal(companyFromTitle("Muddy Waters Initiating Coverage on FMCN – Strong Sell", true), "FMCN");
  assert.equal(companyFromTitle("Here Comes the Cliff! (BXMT US)", true), null);
});

test("long ideas and press coverage are not short reports", () => {
  assert.equal(isShortReport("Blue Orca is Long Rohm (6963 JP)"), false);
  assert.equal(isShortReport("Blue Orcaは、ローム(6963 JP)をロングしています。"), false);
  assert.equal(isShortReport("Media Coverage on Grizzly Research’s Investigation Into NIO Inc."), false);
  assert.equal(isShortReport("Blue Orca is Short Sigma Lithium Corporation"), true);
});

test("Muddy Waters table, follow-ups get the company via ticker", () => {
  const rows = fillCompanies(parseMuddyWaters(MUDDY));
  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.map((r) => [r.publishedOn, r.company, r.ticker]),
    [
      ["2026-11-17", "NVIDIA", "NVDA"],
      ["2026-03-31", "SoFi Technologies, Inc", "SOFI"],
      ["2026-03-17", "SoFi Technologies, Inc", "SOFI"],
    ]
  );
});

test("Viceroy cards", () => {
  const [r] = parseViceroy(VICEROY);
  assert.equal(r.company, "Blue Moon Metals");
  assert.equal(r.publishedOn, "2026-11-27");
  assert.equal(r.url, "https://viceroyresearch.org/publications/blue-moon-metals-the-permit-gets-revoked");
});

test("Spruce Point cards skip long positions", () => {
  const rows = parseSprucePoint(SPRUCE);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].company, rows[0].ticker, rows[0].publishedOn], ["Groupe Dynamite Inc", "GRGD", "2026-11-17"]);
  assert.equal(rows[0].url, "https://www.sprucepointcap.com/research/groupe-dynamite-inc");
});

test("RSS: filters long/press/news, fills follow-up company", () => {
  const rows = fillCompanies(parseRss(RSS, "blue_orca", "Blue Orca Capital"));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.company), ["Sigma Lithium Corporation", "Sigma Lithium Corporation"]);
});

test("company keys group spelling variants", () => {
  assert.equal(companyKey("Sunrun Inc."), companyKey("Sunrun"));
  assert.equal(companyKey("Eurofins Scientific SE"), companyKey("Eurofins Scientific"));
  assert.notEqual(companyKey("SoFi Technologies"), companyKey("Sunrun"));
});
