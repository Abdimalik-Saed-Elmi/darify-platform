/**
 * The rules for a map reading (WGS84 decimal degrees), shared by what keeps one: a Building's pin on
 * its Address (brief 17) and a title chain's plot (brief 8 section H). Pure: no Prisma client here.
 *
 * These were written for the title chain and lived in src/business/sales/title/title-match-rules.ts; they
 * moved here unchanged, because core may not import sales (ADR-041) and the Building's pin must follow
 * the same rules, not new ones. title-match-rules.ts imports them and re-exports them, so every
 * existing import of them keeps working.
 */

export type LatLng = { latitude: number; longitude: number };

export function validCoordinates(c: Partial<LatLng> | null | undefined): c is LatLng {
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

export function withinCountry(country: string | null | undefined, c: LatLng): boolean {
  const box = countryBox(country);
  if (!box) return true;
  return c.latitude >= box.minLat && c.latitude <= box.maxLat && c.longitude >= box.minLng && c.longitude <= box.maxLng;
}
