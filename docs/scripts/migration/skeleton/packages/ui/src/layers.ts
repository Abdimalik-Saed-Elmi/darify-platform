/**
 * Three colour layers, never confused:
 *
 *   brand    `--brand*`                           Darify's own. Platform surfaces only.
 *   company  `--company-primary` / `-secondary`   the client's, defaulting to #00467A.
 *   meaning  paid, due, overdue, vacant, ...      never themeable by anyone.
 *
 * A brand colour must never carry a data meaning. `harness/colour-layers.mjs` is the gate and it
 * reads the whole tree, not the diff - a layer crossed last month is as wrong as one crossed
 * today. This module is the vocabulary that gate and the components share.
 */

export const COLOUR_LAYERS = ["brand", "company", "meaning"] as const;
export type ColourLayer = (typeof COLOUR_LAYERS)[number];

/** The meaning colours, by name. This list is a product decision, not a palette: adding to it is
 *  a domain change. */
export const MEANING_COLOURS = ["paid", "due", "overdue", "vacant", "occupied", "alarm"] as const;

export const COMPANY_PRIMARY_DEFAULT = "#00467A";

/** Which layer a CSS custom property belongs to, or null when it belongs to none.
 *  `--brand-paid` returns null - it is neither a brand token nor a meaning token, it is the
 *  crossing the gate exists to refuse, and callers must treat null as a fault, not a default. */
export function layerOf(cssVariable: string): ColourLayer | null {
  const name = cssVariable
    .replace(/^var\(\s*/, "")
    .replace(/\s*\)$/, "")
    .trim();
  if (!name.startsWith("--")) return null;
  const bare = name.slice(2);
  // Segment-wise, not prefix-wise. `--brand-paid` has to read as BOTH brand and meaning, or the
  // crossing this function exists to catch would be classified as a plain brand token.
  const segments = bare.split("-").filter((s) => s.length > 0);
  if (segments.length === 0) return null;

  const isMeaning = segments.some((s) => (MEANING_COLOURS as readonly string[]).includes(s));
  const isBrand = segments[0] === "brand";
  const isCompany = segments[0] === "company";

  // A token that reads as two layers at once is the fault, so it is reported as no layer.
  if ([isMeaning, isBrand, isCompany].filter(Boolean).length !== 1) return null;
  if (isBrand) return "brand";
  if (isCompany) return "company";
  return "meaning";
}
