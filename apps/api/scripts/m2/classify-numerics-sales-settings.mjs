#!/usr/bin/env node
/*
 * M2 (worker `m2-sales-settings`) - WRITE money-pointers-sales-settings.json FROM THE SURVEY, with
 * every numeric pointer and every currency-bearing string classified BY ITS LEAF, and the reason
 * for each class written once, here, by the person who read the handler behind it.
 *
 * WHY A SCRIPT AND NOT A HAND-TYPED FILE. The survey found 129 distinct numeric pointers, 96 of
 * which are the same nine leaves seen through a double-sale hold's `matches` and `record` at
 * different depths. Typing 129 lines invites the 130th to be missed; classifying the LEAF and
 * letting every pointer inherit it does not - and a leaf this file has no class for is left OUT of
 * both maps, so survey-bodies-sales-settings.mjs then fails on it by name. The classification is a
 * person's (each class below cites what was read); only the fan-out is mechanical.
 *
 *   node scripts/m2/classify-numerics-sales-settings.mjs <survey.json>
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const surveyPath = process.argv[2];
if (!surveyPath) {
  console.error("usage: classify-numerics-sales-settings.mjs <survey.json>");
  process.exit(2);
}
const survey = JSON.parse(fs.readFileSync(surveyPath, "utf8"));
const leaf = (p) => p.replace(/\/\[\]$/, "").split("/").pop();

// ---- MONEY: integer minor units (ADR-010). None is a Float, so none has a MONEY-VERDICTS verdict.
const MONEY_LEAVES = {
  askingPriceMinor: "MONEY, integer minor units - Listing.askingPriceMinor / SalesBuildingAttachment.askingPriceMinor (schema: Int; ADR-010). COLUMN.",
  costMinor: "MONEY, integer minor units - SalesBuildingAttachment.costMinor (Int): what the Building cost the seller. COLUMN.",
  soldTotalMinor: "MONEY, integer minor units - COMPUTED, in no column: areas/sales/building-attachment.service.ts sums the agreed price of the CLOSED Deals of the period's Units. It is 0 on every row of this fixture because no Deal is CLOSED (both closings raised a double-sale hold), so it was compared at zero only and NO PLANT CAN REACH IT here.",
  offerPriceMinor: "MONEY, integer minor units - Deal.offerPriceMinor (Int), and the same figure inside DealEvent.facts (Json). COLUMN / stored JSON.",
  agreedPriceMinor: "MONEY, integer minor units - Deal.agreedPriceMinor (Int), and the same figure inside DealEvent.facts (Json). COLUMN / stored JSON.",
  depositMinor: "MONEY, integer minor units - Deal.depositMinor (Int): the holding deposit, the figure the books posted (SALES_DEPOSIT_RECEIVED). COLUMN.",
  amountMinor: "MONEY, integer minor units - DealEvent.facts.amountMinor (Json): the amount of the deposit movement the event records. STORED JSON, not a column of its own - a plant on Deal.depositMinor does not move it.",
};

// ---- NOT MONEY, each with the reason on the record.
const NOT_MONEY_LEAVES = {
  unitCount: "A COUNT of Units in the Building's sales period.",
  soldCount: "A COUNT of Units of the period with a CLOSED Deal (0 here: no Deal is closed).",
  version: "Deal.version (Int): the optimistic-concurrency counter, incremented on every state change.",
  limit: "Paging: the page size.",
  page: "Paging: the page number.",
  total: "Paging: the COUNT of Listings matching the filter.",
  latitude: "A COORDINATE - TitleChain.latitude, Float, MONEY-VERDICTS verdict GEO (not money), scale 1. Compared exactly.",
  longitude: "A COORDINATE - TitleChain.longitude, Float, MONEY-VERDICTS verdict GEO (not money), scale 1. Compared exactly.",
  coordinateAccuracyM: "METRES - TitleChain.coordinateAccuracyM, Float, MONEY-VERDICTS verdict QUANTITY (not money), scale 1. Compared exactly.",
  accuracyM: "METRES - the same TitleChain.coordinateAccuracyM, as a double-sale record snapshots it.",
  coordinateDecimals: "A COUNT of decimal places the coordinate reading was typed to (TitleChain.coordinateDecimals, Int).",
  earned: "POINTS of the title completeness score earned by one check (title-completeness.ts).",
  weight: "POINTS a completeness check is worth (COMPLETENESS_WEIGHTS, a constant).",
  outOf: "The completeness score's maximum, 100: a constant.",
  score: "The title completeness SCORE, 0 to 100: points, computed from links and evidence.",
  completenessScore: "The same completeness SCORE, as a double-sale record snapshots it.",
  sequence: "The ORDINAL of an owner in a title chain (TitleLink.sequence, Int).",
  days: "A DAY COUNT between two title dates (double-sale match detail).",
  windowDays: "A DAY COUNT: the matching window in force (MATCH_THRESHOLDS).",
  // title/rules: constants read from no table
  COORDINATES: "A completeness WEIGHT in points (a constant).",
  CURRENT_OWNER: "A completeness WEIGHT in points (a constant).",
  ELDERS_APPROVAL: "A completeness WEIGHT in points (a constant).",
  LINKS_CONTINUOUS: "A completeness WEIGHT in points (a constant).",
  LINKS_DATED: "A completeness WEIGHT in points (a constant).",
  MUNICIPAL_APPROVAL: "A completeness WEIGHT in points (a constant).",
  OWNERS_IDENTIFIED: "A completeness WEIGHT in points (a constant).",
  PLOT_IDENTIFIED: "A completeness WEIGHT in points (a constant).",
  PRIOR_OWNER: "A completeness WEIGHT in points (a constant).",
  TAX_RECEIPT: "A completeness WEIGHT in points (a constant). The NAME is about a tax receipt; the VALUE is points.",
  TRANSFER_DOCUMENTS: "A completeness WEIGHT in points (a constant).",
  WITNESSES: "A completeness WEIGHT in points (a constant).",
  descriptionWordOverlap: "A RATIO threshold for plot-description matching (a constant).",
  identicalLocationM: "METRES: a location-matching threshold (a constant).",
  minCoordinateDecimals: "A COUNT of decimals: a matching threshold (a constant).",
  minIdentityLength: "A string LENGTH threshold for identity-number matching (a constant).",
  DAY: "A DAY COUNT of date-precision slack (a constant).",
  MONTH: "A DAY COUNT of date-precision slack (a constant).",
  YEAR: "A DAY COUNT of date-precision slack (a constant).",
  sameLocationRadiusM: "METRES: a location-matching radius (a constant).",
  sharedOwnerDateWindowDays: "A DAY COUNT: a matching window (a constant).",
  // settings
  autoInvoiceDayOfMonth: "A DAY OF THE MONTH (1-28): when invoices are generated.",
  autoInvoiceHour: "An HOUR of the day (0-23).",
  invoiceDueDay: "A DAY OF THE MONTH: when an invoice falls due.",
  leaseExpiryReminderDays: "DAY COUNTS before a lease expires.",
  rentReminderDays: "DAY COUNTS before rent falls due.",
  maintenanceIdleHours: "An HOUR COUNT before an idle maintenance request alerts.",
  minimumLeaseLength: "A COUNT of months (or the unit named beside it): the shortest lease.",
  logoHeight: "PIXELS: a logo dimension on a document.",
  logoWidth: "PIXELS: a logo dimension on a document.",
  pdfLogoHeight: "PIXELS: a logo dimension on a document.",
  pdfLogoWidth: "PIXELS: a logo dimension on a document.",
};

// ---- MONEY AS TEXT, and the strings the currency pattern matched that are not money.
const MONEY_TEXT_LEAVES = {
  askingPrice: "MONEY AS TEXT - areas/sales/sales.controller.ts `view()`: `formatMoney(askingPriceMinor / 100, currency)`, e.g. \"$98,500.75\". COMPUTED from Listing.askingPriceMinor on every read, by a DIVISION in floating point and a formatter. A plant on the column must redden this too, and does (see the plant).",
  htmlBody: "MONEY AS TEXT (where a template author writes it) - EmailTemplate.htmlBody, stored text. The seeded template carries \"A late fee of $25.00 applies after the 5th\". STORED, never computed on this route.",
  message: "MONEY AS TEXT - ScheduledDemoMessage.message, stored text: \"Rent of $450.00 is due on the 5th\". STORED.",
  bankDetails: "MONEY AS TEXT - CompanyPdfSettings.pdfBankDetails as the effective document context returns it: \"... Late fee after the 5th: $25.00\". STORED text.",
  pdfBankDetails: "MONEY AS TEXT - CompanyPdfSettings.pdfBankDetails, stored text.",
  note: "MONEY AS TEXT (where a person writes it) - a free-text note: DealEvent.note \"Full asking, less 500.20\" and TitleEvidence.note \"Transfer tax paid: USD 1,275.50\". STORED text.",
};
const NOT_MONEY_TEXT_LEAVES = {
  text: "NOT MONEY. The printed double-sale hold (`renderHoldText`). The currency pattern matched `5.25` - the survey reading's ACCURACY IN METRES - and nothing in the paper is a price: a hold records who held title to which plot, not what was paid.",
  "(text body)": "NOT MONEY. The same printed hold, as the text/plain body. See `text`.",
};

const pointers = {};
const notMoney = {};
const moneyAsText = {};
const unknown = [];
for (const r of survey.numericPointers) {
  const l = leaf(r.pointer);
  if (MONEY_LEAVES[l]) pointers[r.pointer] = MONEY_LEAVES[l];
  else if (NOT_MONEY_LEAVES[l]) notMoney[r.pointer] = NOT_MONEY_LEAVES[l];
  else unknown.push(r.pointer);
}
for (const r of survey.moneyTextPointers) {
  const l = leaf(r.pointer);
  if (MONEY_TEXT_LEAVES[l]) moneyAsText[r.pointer] = MONEY_TEXT_LEAVES[l];
  else if (NOT_MONEY_TEXT_LEAVES[l]) notMoney[r.pointer] = NOT_MONEY_TEXT_LEAVES[l];
  else unknown.push(r.pointer);
}
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
const out = {
  note:
    "THE MONEY MAP OF M2 lane m2-sales-settings, and the record of every numeric that is NOT money. Written by scripts/m2/classify-numerics-sales-settings.mjs from scripts/m2/survey-bodies-sales-settings.mjs's survey of every body of the judged pass on both sides; the classification of each LEAF is a person's and is in that script with its reason. `pointers` + `moneyAsText` together are the comparator's money tags (SALES_SETTINGS_MONEY_POINTERS). THE MEASUREMENT: scripts/m2/find-money-pointers.mjs, which derives a money map from MONEY-VERDICTS Float fields, finds ZERO of these - this lane's money is integer minor units and text, and the only Floats in its bodies are GEO coordinates.",
  pointers: sorted(pointers),
  moneyAsText: sorted(moneyAsText),
  notMoney: sorted(notMoney),
};
fs.writeFileSync(path.join(HERE, "money-pointers-sales-settings.json"), JSON.stringify(out, null, 2) + "\n");
console.log(`money ${Object.keys(pointers).length}, money-as-text ${Object.keys(moneyAsText).length}, not money ${Object.keys(notMoney).length}, left unclassified ${[...new Set(unknown)].length}`);
for (const p of [...new Set(unknown)]) console.log(`  UNCLASSIFIED ${p}`);
