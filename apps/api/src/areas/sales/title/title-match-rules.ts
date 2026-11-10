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
  /** When both readings record their own accuracy, the radius widens to accA + accB, up to this. */
  maxLocationRadiusM: 50,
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

export type Coordinates = { latitude: number; longitude: number; accuracyM?: number | null };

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

/** The radius two readings are compared within: 15 m, or the sum of their recorded accuracies (max 50 m). */
export function locationRadiusM(a: Coordinates, b: Coordinates): number {
  const t = MATCH_THRESHOLDS;
  const accA = a.accuracyM ?? 0;
  const accB = b.accuracyM ?? 0;
  return Math.min(t.maxLocationRadiusM, Math.max(t.sameLocationRadiusM, accA + accB));
}

export type LocationMatch = { distanceM: number; radiusM: number; identical: boolean };

export function matchLocation(a: Coordinates | null, b: Coordinates | null): LocationMatch | null {
  if (!validCoordinates(a) || !validCoordinates(b)) return null;
  const distanceM = distanceMetres(a, b);
  const radiusM = locationRadiusM(a, b);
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

/** Lower case, diacritics and punctuation removed, whitespace collapsed. */
export function normaliseText(s: string | null | undefined): string {
  if (!s) return "";
  return s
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

/** A plot or parcel number as a comparable key: "Plot No. 012/B" -> "12b". */
export function normaliseIdKey(s: string | null | undefined): string {
  const tokens = normaliseText(s)
    .split(" ")
    .filter(Boolean)
    .flatMap(splitAlnum)
    .filter((t) => !MARKER_WORDS.has(t))
    .map(normaliseToken);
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
  const sharedPlot = a.plotKeys.find((k) => b.plotKeys.includes(k));
  if (sharedPlot) {
    const bothLocal = a.localityWords.length > 0 && b.localityWords.length > 0;
    const sameLocality = !bothLocal || a.localityWords.some((w) => b.localityWords.includes(w));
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
  const v = s.normalize("NFKD").toUpperCase().replace(/[^A-Z0-9]/g, "");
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
