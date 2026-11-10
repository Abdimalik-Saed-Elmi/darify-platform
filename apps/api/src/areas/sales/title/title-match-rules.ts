/**
 * Double-sale matching rules (Brief 8 section H). Pure: no Prisma client here.
 *
 * Every threshold a buyer or a member of staff would notice is defined once, in MATCH_THRESHOLDS,
 * with its basis. They are round 6 candidates (docs/briefs/b8/H-report.md). The rule throughout
 * is "err toward refusing": a false match costs a phone call, a missed double sale costs a house.
 * So an unknown is treated as a possible match, never as a clear one.
 */

export const MATCH_THRESHOLDS = {
  /**
   * Two coordinate readings closer than this are treated as the same place. Basis: a phone GPS fix
   * is within about 5 m (95%) under open sky and 10-20 m among buildings; two independent fixes of
   * one point differ by up to about sqrt(2) times that. 15 m covers two ordinary readings while a
   * typical 20 m x 20 m Mogadishu plot keeps neighbouring readings mostly apart.
   */
  sameLocationRadiusM: 15,
  /**
   * Round 7, N-1 (the owner's rule): coarse coordinates are not weak location evidence, they are no
   * location evidence. A reading counts only when it was recorded to at least this many decimal
   * places (4: one step of the last digit is about 11 m, inside the 15 m radius) and its stated
   * accuracy, when given, is within that radius. Otherwise the location check is dropped for that
   * chain, in both directions, and the other checks decide. The radius is never widened and there
   * is no cap: the circle is not grown until it matches the whole book.
   */
  minCoordinateDecimals: 4,
  /** Below this the two readings are reported as "the same coordinates", not "within N m". */
  identicalLocationM: 1,
  /**
   * A shared prior owner counts when two of their dates (acquired, or relinquished) are within this
   * many days, widened by the dates' recorded precision. Informal deeds are often dated loosely.
   */
  sharedOwnerDateWindowDays: 30,
  /** Extra slack, per side, for a date recorded only to the month or the year. */
  precisionSlackDays: { DAY: 0, MONTH: 31, YEAR: 366 } as Record<DatePrecision, number>,
  /** Two descriptions with the same numbers match when their words overlap at least this much (Jaccard). */
  descriptionWordOverlap: 0.5,
  /** Identity numbers shorter than this (after normalising) are too short to compare. */
  minIdentityLength: 4,
} as const;

export type DatePrecision = "DAY" | "MONTH" | "YEAR";

// ------------------------------------------------------------------ coordinates

export type Coordinates = {
  latitude: number;
  longitude: number;
  accuracyM?: number | null;
  /**
   * The decimal places the reading was recorded to, kept from entry (brief 9 SA, re-check N-1).
   * `null` or absent: recorded before precision was kept, so unknown. Round 7 N-1: a reading with
   * no stated precision, or one below minCoordinateDecimals, is no location evidence.
   */
  decimals?: number | null;
};

const EARTH_RADIUS_M = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle (haversine) distance in metres. */
export function distanceMetres(a: Coordinates, b: Coordinates): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function validCoordinates(c: Partial<Coordinates> | null | undefined): c is Coordinates {
  return (
    !!c &&
    typeof c.latitude === "number" &&
    typeof c.longitude === "number" &&
    Number.isFinite(c.latitude) &&
    Number.isFinite(c.longitude) &&
    Math.abs(c.latitude) <= 90 &&
    Math.abs(c.longitude) <= 180
  );
}

// ----- brief 9 SA (round 7, N-1: the owner's rule) -----
/**
 * Why a reading does not count as location evidence, in words; null when it does. A reading counts
 * only when it is precise enough to fit inside the 15 m radius: recorded to at least
 * minCoordinateDecimals places, and with a stated accuracy, if any, within the radius. A reading
 * with no recorded precision (null: a row from before precision was kept) does not count, since the
 * rule speaks of "a stated precision".
 */
export function locationEvidenceGap(c: Coordinates): string | null {
  const t = MATCH_THRESHOLDS;
  if (typeof c.decimals !== "number" || !Number.isFinite(c.decimals)) {
    return "coordinate precision not recorded";
  }
  if (c.decimals < t.minCoordinateDecimals) {
    return `coordinate precision too coarse (${c.decimals} decimal place${c.decimals === 1 ? "" : "s"}; at least ${t.minCoordinateDecimals} are needed)`;
  }
  if (c.accuracyM !== null && c.accuracyM !== undefined && c.accuracyM > t.sameLocationRadiusM) {
    return `coordinate accuracy (${c.accuracyM} m) worse than ${t.sameLocationRadiusM} m`;
  }
  return null;
}

/** Whether a reading counts as location evidence at all (round 7, N-1). */
export function isLocationEvidence(c: Coordinates): boolean {
  return locationEvidenceGap(c) === null;
}
// ----- end brief 9 SA (round 7, N-1) -----

export type LocationMatch = { distanceM: number; radiusM: number; identical: boolean };

/**
 * Two readings are the same place when both count as location evidence and they lie within the
 * 15 m radius. A reading that does not count neither matches nor blocks: the check is dropped.
 */
export function matchLocation(a: Coordinates | null, b: Coordinates | null): LocationMatch | null {
  if (!validCoordinates(a) || !validCoordinates(b)) return null;
  if (!isLocationEvidence(a) || !isLocationEvidence(b)) return null;
  const distanceM = distanceMetres(a, b);
  const radiusM = MATCH_THRESHOLDS.sameLocationRadiusM;
  if (distanceM > radiusM) return null;
  return { distanceM: Math.round(distanceM * 10) / 10, radiusM, identical: distanceM <= MATCH_THRESHOLDS.identicalLocationM };
}

// ------------------------------------------------------------------ plot descriptions

/** Words that mark a number ("plot", "no.") rather than describe the place. English and Somali. */
const MARKER_WORDS = new Set([
  "plot", "plots", "parcel", "lot", "dhul", "boos", "no", "nr", "num", "number", "lambar", "lambarka", "tirada",
  "block", "blk", "qaybta", "qayb", "district", "degmada", "degmo", "degmadda", "xaafada", "xaafadda", "xaafad", "area",
  "region", "gobolka", "gobol", "the", "of", "and", "in", "at", "near", "opposite", "behind", "beside", "ee", "iyo", "ku",
  "kaal", "agagaarka", "agtiisa", "dhinaca", "road", "rd", "street", "st", "waddada", "wadada", "jidka", "sqm",
]);

// ----- brief 9 SA -----
/**
 * Arabic-Indic (U+0660-0669) and Eastern Arabic-Indic (U+06F0-06F9) digits as ASCII (review A3
 * H-10, P16): "plot ١٢" and "plot 12" are the same number. Applied before anything else normalises.
 */
export function asciiDigits(s: string): string {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}
// ----- end brief 9 SA -----

/** Lower case, diacritics and punctuation removed, whitespace collapsed. */
export function normaliseText(s: string | null | undefined): string {
  if (!s) return "";
  return asciiDigits(s)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** A number token without its leading zeros ("012" -> "12"); other tokens as they are. */
const normaliseToken = (t: string) => (/^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, "") : t);

/** A token such as "12a" or "c12" is split into its number and its letters. */
function splitAlnum(t: string): string[] {
  const parts = t.match(/\d+|[a-z]+/g);
  return parts ?? [t];
}

export type PlotDescriptor = {
  /** Parcel numbers, normalised. */
  parcelKeys: string[];
  /** Plot numbers, normalised. */
  plotKeys: string[];
  /** Locality words (the Address's locality, else its city), used to tell plot 12 in Hodan from plot 12 in Wadajir. */
  localityWords: string[];
  /** Every number in the description, plot and parcel numbers. */
  numbers: string[];
  /** Every other non-marker word in the description and the Address. */
  words: string[];
};

/**
 * A plot or parcel number as a comparable key: "Plot No. 012/B" -> "12b". Brief 9 SA (review A3
 * H-10, P8b): the tokens are sorted, so "12/B" and "B-12" give the same key.
 */
export function normaliseIdKey(s: string | null | undefined): string {
  const tokens = normaliseText(s)
    .split(" ")
    .filter(Boolean)
    .flatMap(splitAlnum)
    .filter((t) => !MARKER_WORDS.has(t))
    .map(normaliseToken)
    .sort();
  return tokens.join("");
}

function tokensOf(s: string | null | undefined): { numbers: string[]; words: string[] } {
  const numbers: string[] = [];
  const words: string[] = [];
  for (const raw of normaliseText(s).split(" ").filter(Boolean)) {
    for (const t of splitAlnum(raw)) {
      if (MARKER_WORDS.has(t)) continue;
      if (/^\d+$/.test(t)) numbers.push(normaliseToken(t));
      else words.push(t);
    }
  }
  return { numbers, words };
}

export type AddressText = { line?: string | null; street?: string | null; locality?: string | null; city?: string | null };

export function describePlot(input: {
  plotNumber?: string | null;
  parcelNumber?: string | null;
  description?: string | null;
  address?: AddressText | null;
}): PlotDescriptor {
  const desc = tokensOf(input.description);
  const plot = tokensOf(input.plotNumber);
  const parcel = tokensOf(input.parcelNumber);
  const addr = input.address ?? {};
  const addrTokens = tokensOf([addr.line, addr.street, addr.locality, addr.city].filter(Boolean).join(" "));
  // The district tells two plot 12s apart; the city only when no district is named (every plot
  // in Mogadishu shares the city, so it must not make two districts look alike).
  const locality = tokensOf(addr.locality || addr.city || "");
  const uniq = (xs: string[]) => [...new Set(xs)].sort();
  return {
    parcelKeys: input.parcelNumber && normaliseIdKey(input.parcelNumber) ? [normaliseIdKey(input.parcelNumber)] : [],
    plotKeys: input.plotNumber && normaliseIdKey(input.plotNumber) ? [normaliseIdKey(input.plotNumber)] : [],
    localityWords: uniq(locality.words),
    numbers: uniq([...desc.numbers, ...plot.numbers, ...parcel.numbers]),
    words: uniq([...desc.words, ...plot.words, ...parcel.words, ...addrTokens.words]),
  };
}

const setEq = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
const subset = (a: string[], b: string[]) => a.every((x) => b.includes(x));
function jaccard(a: string[], b: string[]): number {
  const union = new Set([...a, ...b]);
  if (!union.size) return 1;
  return a.filter((x) => b.includes(x)).length / union.size;
}

export type DescriptionMatch = { reason: "SAME_PARCEL_NUMBER" | "SAME_PLOT_NUMBER" | "SAME_DESCRIPTION"; detail: string };

/**
 * Whether two descriptors describe the same plot. Any one of:
 * - the same parcel number;
 * - the same plot number, unless both name a locality and the localities share no word;
 * - the same set of numbers, with words where one set contains the other or they overlap >= 50%.
 */
export function matchDescription(a: PlotDescriptor, b: PlotDescriptor): DescriptionMatch | null {
  const sharedParcel = a.parcelKeys.find((k) => b.parcelKeys.includes(k));
  if (sharedParcel) return { reason: "SAME_PARCEL_NUMBER", detail: `parcel number "${sharedParcel}" on both` };
  // Brief 9 SA (review A3 H-10, P8): plot and parcel numbers are compared as one set of keys:
  // which box a number was typed into is a clerk's choice, not a fact about the plot.
  const keysA = [...a.plotKeys, ...a.parcelKeys];
  const keysB = [...b.plotKeys, ...b.parcelKeys];
  const sharedPlot = keysA.find((k) => keysB.includes(k));
  if (sharedPlot) {
    const bothLocal = a.localityWords.length > 0 && b.localityWords.length > 0;
    // Brief 9 SA (review A3 H-10, P9): localities are compared after Somali transliteration
    // normalisation, so "Wardhiigley" and "Wardigley" are one district, not proof of two plots.
    const locA = a.localityWords.map(somaliWordKey);
    const locB = b.localityWords.map(somaliWordKey);
    const sameLocality = !bothLocal || locA.some((w) => locB.includes(w));
    if (sameLocality) {
      return {
        reason: "SAME_PLOT_NUMBER",
        detail: bothLocal ? `plot number "${sharedPlot}" in ${a.localityWords.join(" ")}` : `plot number "${sharedPlot}" (one side names no locality)`,
      };
    }
  }
  if (a.numbers.length && setEq(a.numbers, b.numbers)) {
    const overlap = jaccard(a.words, b.words);
    if (subset(a.words, b.words) || subset(b.words, a.words) || overlap >= MATCH_THRESHOLDS.descriptionWordOverlap) {
      return {
        reason: "SAME_DESCRIPTION",
        detail: `the same numbers (${a.numbers.join(", ")}) and words [${a.words.join(" ")}] / [${b.words.join(" ")}]`,
      };
    }
  }
  return null;
}

/** One normalised line for an Address, for an exact comparison. Empty when it has no line or street. */
export function addressKey(a: AddressText | null | undefined): string {
  if (!a || (!a.line && !a.street)) return "";
  return [a.line, a.street, a.locality, a.city].map((x) => tokensOf(x).words.concat(tokensOf(x).numbers).join(" ")).join("|");
}

// ------------------------------------------------------------------ identity numbers and dates

const PLACEHOLDER_IDS = new Set(["NA", "NONE", "NIL", "UNKNOWN", "NOTAPPLICABLE", "TBA", "TBD", "PENDING"]);

/** "so-001 234" -> "SO001234". Placeholders and very short values give "". */
export function normaliseIdentityNumber(s: string | null | undefined): string {
  if (!s) return "";
  const v = asciiDigits(s).normalize("NFKD").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (PLACEHOLDER_IDS.has(v) || /^0+$/.test(v) || v.length < MATCH_THRESHOLDS.minIdentityLength) return "";
  return v;
}

/** The comparable identity numbers of a Person (national ID and passport compared as one set). */
export function identityKeys(p: { nationalId?: string | null; passportNumber?: string | null }): string[] {
  return [...new Set([normaliseIdentityNumber(p.nationalId), normaliseIdentityNumber(p.passportNumber)].filter(Boolean))];
}

export type DatedValue = { date: Date | null; precision: DatePrecision };

const DAY_MS = 86_400_000;

/** Days between two dates, or null when either is unknown. */
export function daysApart(a: Date | null, b: Date | null): number | null {
  if (!a || !b) return null;
  return Math.abs(a.getTime() - b.getTime()) / DAY_MS;
}

/** Whether two dates are "the same or close": within the window plus each side's precision slack. */
export function datesClose(a: DatedValue, b: DatedValue): { close: boolean; days: number | null; windowDays: number } {
  const t = MATCH_THRESHOLDS;
  const windowDays = t.sharedOwnerDateWindowDays + t.precisionSlackDays[a.precision] + t.precisionSlackDays[b.precision];
  const days = daysApart(a.date, b.date);
  return { close: days !== null && days <= windowDays, days: days === null ? null : Math.round(days), windowDays };
}

// ----- brief 9 SA -----
// Review A3 H-16 (P5b): identity numbers whose digit groups differ only in leading zeros.

/**
 * A looser key for an identity number: each run of digits loses its leading zeros, so
 * "SO-0012-3456" and "SO 12 3456" both give "SO123456". A shared loose key is a match that
 * cannot be ruled out, never proof: two different numbers can collide this way.
 */
export function looseIdentityNumber(s: string | null | undefined): string {
  if (!s || !normaliseIdentityNumber(s)) return "";
  const runs = asciiDigits(s).normalize("NFKD").toUpperCase().match(/[A-Z]+|\d+/g) ?? [];
  const v = runs.map((r) => (/^\d+$/.test(r) ? r.replace(/^0+(?=\d)/, "") : r)).join("");
  return v.length < MATCH_THRESHOLDS.minIdentityLength ? "" : v;
}

export function looseIdentityKeys(p: { nationalId?: string | null; passportNumber?: string | null }): string[] {
  return [...new Set([looseIdentityNumber(p.nationalId), looseIdentityNumber(p.passportNumber)].filter(Boolean))];
}

// Review A3 H-7 (P4, P4b): the same owner recorded twice, with no identity number.

/** Spellings of one given name folded to one key (Somali and English transliterations). */
const NAME_FOLDS: Record<string, string> = {
  mahamed: "mohamed",
  mohamed: "mohamed",
  muhamed: "mohamed",
  muhamad: "mohamed",
  mohamad: "mohamed",
  mahamad: "mohamed",
};

/**
 * One word of a Somali name or place, transliteration-normalised: x -> h (Xasan / Hasan), c dropped
 * (it writes the ayn: Cabdi / Abdi), dh -> d, kh -> k, q -> k, doubled letters collapsed (Hassan /
 * Hasan, Mohammed / Mohamed, Wardhiigley / Wardigley), and the Mohamed spellings folded.
 */
export function somaliWordKey(word: string): string {
  let w = normaliseText(word).replace(/\s+/g, "");
  w = w.replace(/x/g, "h").replace(/dh/g, "d").replace(/kh/g, "k").replace(/q/g, "k").replace(/c/g, "");
  w = w.replace(/(.)\1+/g, "$1");
  return NAME_FOLDS[w] ?? w;
}

/** A name with fewer words than this is too common to compare on its own. */
export const MIN_NAME_WORDS = 2;

/** A full name as a comparable key, word order kept; "" when it has fewer than two words. */
export function personNameKey(name: string | null | undefined): string {
  const words = normaliseText(name).split(" ").filter(Boolean).map(somaliWordKey).filter(Boolean);
  return words.length >= MIN_NAME_WORDS ? words.join(" ") : "";
}

/** A phone number as a comparable key: digits only, without 00, +252 or a leading 0; "" when too short. */
export function phoneKey(phone: string | null | undefined): string {
  if (!phone) return "";
  const d = asciiDigits(phone).replace(/\D/g, "").replace(/^00/, "").replace(/^252/, "").replace(/^0+/, "");
  return d.length >= 7 ? d : "";
}

// Review A3 H-9 (P1, P2, P3b): coordinates as they are commonly mis-entered.

/** How two readings were found to coincide. */
export type CoordinateReading = "AS_RECORDED" | "SWAPPED" | "DEGREES_MINUTES";

/** A decimal typed as degrees and minutes (2.02814 meaning 2 degrees 02.814 minutes), decoded; null when it cannot be. */
export function degreesMinutes(v: number): number | null {
  const sign = v < 0 ? -1 : 1;
  const a = Math.abs(v);
  const deg = Math.trunc(a);
  const minutes = (a - deg) * 100;
  if (minutes >= 60) return null;
  return sign * (deg + minutes / 60);
}

/** The most decimal places a reading can be recorded to. Beyond 8 (about 1 mm) nothing is gained. */
export const MAX_COORDINATE_DECIMALS = 8;

/**
 * The decimal places of a value as it was typed, for recording at entry (brief 9 SA, re-check N-1).
 * A string keeps its trailing zeros ("2.0300" is 4); a number is read in its shortest form. Of the
 * two axes the greater is taken: a trailing zero on one axis is a zero, not a coarser reading.
 * Only entry calls this; matching never infers precision from the stored Float.
 */
export function typedDecimals(latitude: number | string, longitude: number | string): number {
  const dp = (v: number | string) => {
    const s = typeof v === "string" ? v.trim() : String(v);
    if (/e/i.test(s)) return MAX_COORDINATE_DECIMALS;
    const i = s.indexOf(".");
    return i < 0 ? 0 : Math.min(MAX_COORDINATE_DECIMALS, s.length - i - 1);
  };
  return Math.max(dp(latitude), dp(longitude));
}

/**
 * matchLocation, also trying the other reading with latitude and longitude swapped and read as
 * degrees-minutes. Round 7 N-1 (the owner): both readings must count as location evidence
 * (isLocationEvidence), else the location check is dropped for the pair; the radius is exactly
 * the 15 m of R6-H-1, never widened and never capped. (The 50 m cap that replaced the uncapped
 * allowance, which had given a 2.03, 45.3 reading a 7.9 km radius, is gone with it.)
 */
export function matchLocationLoose(a: Coordinates | null, b: Coordinates | null): (LocationMatch & { reading: CoordinateReading }) | null {
  if (!validCoordinates(a) || !validCoordinates(b)) return null;
  if (!isLocationEvidence(a) || !isLocationEvidence(b)) return null;
  const radiusM = MATCH_THRESHOLDS.sameLocationRadiusM;
  const tries: Array<[CoordinateReading, Coordinates, Coordinates]> = [
    ["AS_RECORDED", a, b],
    ["SWAPPED", a, { ...b, latitude: b.longitude, longitude: b.latitude }],
  ];
  const dmB = [degreesMinutes(b.latitude), degreesMinutes(b.longitude)];
  const dmA = [degreesMinutes(a.latitude), degreesMinutes(a.longitude)];
  if (dmB[0] !== null && dmB[1] !== null) tries.push(["DEGREES_MINUTES", a, { ...b, latitude: dmB[0], longitude: dmB[1] }]);
  if (dmA[0] !== null && dmA[1] !== null) tries.push(["DEGREES_MINUTES", { ...a, latitude: dmA[0], longitude: dmA[1] }, b]);
  for (const [reading, x, y] of tries) {
    if (!validCoordinates(x) || !validCoordinates(y)) continue;
    const distanceM = distanceMetres(x, y);
    if (distanceM <= radiusM) {
      return { distanceM: Math.round(distanceM * 10) / 10, radiusM, identical: distanceM <= MATCH_THRESHOLDS.identicalLocationM, reading };
    }
  }
  return null;
}

/**
 * The box a Company's coordinates must fall in, by the Company's country (review A3 H-9: a swapped
 * pair lands outside it and is refused at entry). Only Somalia is known; other countries are not
 * checked. Basis: Somalia spans about 1.7 S to 12 N and 41 E to 51.5 E; a small margin is added.
 */
export const COUNTRY_BOXES: Record<string, { minLat: number; maxLat: number; minLng: number; maxLng: number }> = {
  SO: { minLat: -1.9, maxLat: 12.2, minLng: 40.9, maxLng: 51.6 },
};
const COUNTRY_ALIASES: Record<string, string> = { SO: "SO", SOM: "SO", SOMALIA: "SO", SOOMAALIYA: "SO" };

export function countryBox(country: string | null | undefined) {
  const k = COUNTRY_ALIASES[(country ?? "").trim().toUpperCase()];
  return k ? COUNTRY_BOXES[k] : null;
}

export function withinCountry(country: string | null | undefined, c: Coordinates): boolean {
  const box = countryBox(country);
  if (!box) return true;
  return c.latitude >= box.minLat && c.latitude <= box.maxLat && c.longitude >= box.minLng && c.longitude <= box.maxLng;
}

// R6-H-1: unit numbers within one Building.

const UNIT_MARKERS = new Set(["flat", "unit", "apt", "apartment", "no", "nr", "number", "guri", "door"]);

/** A unit number as a comparable key: "3A", "3-A", "3 a", "3a" and "Flat 03A" all give "3A". */
export function unitNumberKey(s: string | null | undefined): string {
  return normaliseText(s)
    .split(" ")
    .filter(Boolean)
    .filter((t) => !UNIT_MARKERS.has(t))
    .flatMap(splitAlnum)
    .map(normaliseToken)
    .join("")
    .toUpperCase();
}
// ----- end brief 9 SA -----

// ------------------------------------------------------------------ deal states

/**
 * Deal states (section G owns them) that end a deal without a sale. Matched by name, upper case, so
 * the rule does not depend on G's exact enum. Every other state, including one this list does not
 * know, counts as a live sale: err toward refusing.
 */
export const DEAD_DEAL_STATES = new Set([
  "WITHDRAWN", "CANCELLED", "CANCELED", "FALLEN_THROUGH", "FELL_THROUGH", "FORFEITED", "REJECTED", "EXPIRED",
  "LAPSED", "DECLINED", "ABANDONED", "TERMINATED", "VOID", "VOIDED", "RETURNED",
]);
/** States that mean the sale completed. */
export const CLOSED_DEAL_STATES = new Set(["CLOSED", "COMPLETED", "SOLD"]);

export type DealStanding = "LIVE" | "CLOSED" | "DEAD";
export function dealStanding(state: string | null | undefined): DealStanding {
  const s = (state ?? "").toUpperCase();
  if (CLOSED_DEAL_STATES.has(s)) return "CLOSED";
  if (DEAD_DEAL_STATES.has(s)) return "DEAD";
  return "LIVE";
}
