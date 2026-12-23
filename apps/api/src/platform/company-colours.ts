/**
 * WHAT A COLOUR IS, AND WHETHER IT CAN BE READ - the API's one door for every colour that enters.
 *
 * The owner, 19 November 2026, 06:30:
 *
 *   section 2 (item V): "The API refuses an unreadable pair at the boundary. Do not copy the recipe;
 *   your sentence stands - 'a ratio measured on one mix and painted with another is a number nobody
 *   measured.' Use the join this codebase already trusts: the recipe lives once per repo and a drift
 *   test joins them, the same join as the catch-up labels and the quota basis names. If the two
 *   copies part, a test reddens by name."
 *
 *   section 4 (item X): "Six-digit, lower-cased hex only, on both API routes and on pdfBrandColor /
 *   pdfAccentColor. The pdf pair also passes the same contrast boundary as the dashboard pair. One
 *   validator; a colour that enters anywhere passes the same door."
 *
 * WHY IT EXISTS. Until this file the refusal lived on the settings SCREEN alone. The company's own
 * profile PUT checked the shape and measured nothing; the two platform routes accepted `#fff`, never
 * lower-cased, and said "Invalid color hex"; the two PDF settings routes had a third spelling of the
 * shape and a fourth sentence. So what a colour was depended on the door it came through, and an
 * unreadable pair needed only a direct request - or a bulk import, or a script - to be stored. A
 * boundary that is only in the interface is not a boundary.
 *
 * THIS IS THE API'S COPY OF THE RECIPE, NOT A SECOND RECIPE. `sukaan-web` holds the other copy in
 * lib/company-colours.ts, and the two repositories share no package, so neither can import the
 * other. They are held together the way HEX_COLOUR_SENTENCE already was: company-colours.test.ts
 * beside this file asserts the literal thresholds, the literal sentences, the measured mixes and a
 * handful of fixed ratios, and lib/company-colours.test.ts on the other side asserts the same. Change
 * one side and that side reddens by name: change both, or neither.
 *
 * WHAT IS MIRRORED IS WHAT IS MEASURED, and nothing else. The web's recipe has twenty-three rows
 * because it PAINTS twenty-three tokens. The API paints none. It carries the three mixes a ratio is
 * taken on (MEASURED_MIXES) and the two fixed text colours (TEXT_ON_CHROME), which is all a
 * measurement needs - a row copied here that nothing measured would be a thing to keep in step for
 * no reason.
 *
 * ONE HOME. This file never names the columns a colour is stored in: it is given a role - "primary"
 * or "secondary" - and the door that calls it says which column that is. The dashboard pair and a
 * document's brand and accent are the same two roles through the same function.
 */
import { z } from "zod";

export type Rgb = readonly [number, number, number];

/** WCAG 2.1 AA for normal text. A failed text check refuses the save. */
export const AA_TEXT = 4.5;
/** WCAG 2.1 for a graphic that must be seen (1.4.11). Reported here, never a refusal. */
export const AA_GRAPHIC = 3;

/**
 * THE ONE SPELLING OF THE SHAPE: # and six hex digits. Not three - `#fff` is valid CSS and the
 * dashboard still cannot paint it, and a value that validates but cannot be shown is the fault this
 * closes. Either case is accepted on the way in; what is stored is lower case (enterColour).
 */
const HEX = /^#[0-9a-f]{6}$/i;

/**
 * WHAT A COLOUR IS, IN ONE SENTENCE - this side's copy. `sukaan-web` carries the same text under the
 * same name in lib/company-colours.ts. It was spelled three ways across the two repositories until
 * 19 November 2026 and, inside this one, three more ways until this file ("Invalid color hex",
 * "... must be a hex color like #2563eb", and this). Those are gone; this is the only one.
 */
export const HEX_COLOUR_SENTENCE = "A color must be written as # and six characters, for example #1A2B3C.";

export function isHexColour(value: unknown): value is string {
  return typeof value === "string" && HEX.test(value.trim());
}

export function parseHex(hex: string): Rgb {
  const h = hex.trim().slice(1);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function toHex(rgb: Rgb): string {
  return `#${rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;
}

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];

/** color-mix(in srgb, a P%, b): the same arithmetic the browser does for the CSS recipe. */
export function mix(a: Rgb, percentOfA: number, b: Rgb): Rgb {
  const w = percentOfA / 100;
  return [a[0] * w + b[0] * (1 - w), a[1] * w + b[1] * (1 - w), a[2] * w + b[2] * (1 - w)];
}

export function relativeLuminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** "4.32" - two places, truncated rather than rounded, so 4.496 is never shown as a pass. */
export function formatRatio(ratio: number): string {
  return (Math.floor(ratio * 100) / 100).toFixed(2);
}

/**
 * THE MIXES A RATIO IS TAKEN ON. Each is a row of the web's CHROME_RECIPE (or, for the ink, the
 * figure inside its inkOnAccent), named by the token the dashboard paints with it. If the web moves
 * the top of the sidebar from 52% to 50%, the ratio the screen shows and the ratio this refuses on
 * are different numbers until this line moves too - which is exactly "measured on one mix and
 * painted with another", and why the drift test pins these three by value.
 */
export const MEASURED_MIXES = {
  /** --rail-top: the lightest point of the sidebar, where the menu text is hardest to read. */
  railTop: { from: "primary", percent: 52, with: "black" },
  /** --company-primary-tint: the surface the colour sits on as a link or a chip. */
  primaryTint: { from: "primary", percent: 7, with: "white" },
  /** The dark ink offered on the accent: 2% of the accent, all but black. */
  inkOnAccent: { from: "secondary", percent: 2, with: "black" },
} as const;

/** The text that sits on the company's colours. The text does not follow the company; the surfaces do. */
export const TEXT_ON_CHROME = {
  /** Buttons, the active menu item, the avatar on a dark accent. */
  white: "#ffffff",
  /** The inactive menu item on the sidebar. */
  railMenuText: "#9db6cb",
} as const;

const mixed = (source: Rgb, row: { percent: number; with: "black" | "white" }): Rgb =>
  mix(source, row.percent, row.with === "black" ? BLACK : WHITE);

/**
 * The text on the accent: white, or the accent darkened to an ink - whichever reads better. One of
 * the two always clears 4.5:1, so the accent is never the reason a colour is refused. It is measured
 * all the same, because "never" is the web's sweep of the colour cube and this side's too.
 */
export function inkOnAccent(secondary: Rgb): Rgb {
  const dark = mixed(secondary, MEASURED_MIXES.inkOnAccent);
  return contrastRatio(dark, secondary) >= contrastRatio(WHITE, secondary) ? dark : WHITE;
}

export type ColourRole = "primary" | "secondary";

export type ContrastCheck = {
  /** What a person sees: the thing that would be hard to read. */
  name: string;
  ratio: number;
  required: number;
  passes: boolean;
  /** A failed text check refuses the save. A failed graphic check is reported and does not. */
  refuses: boolean;
  about: ColourRole;
};

function check(
  name: string,
  about: ColourRole,
  a: Rgb,
  b: Rgb,
  required: number,
  refuses: boolean,
): ContrastCheck {
  const ratio = contrastRatio(a, b);
  // Judged on the figure that is shown, so a ratio printed as 4.50 is never a refusal. The web
  // judges on the same formatted figure; judging the raw ratio here would refuse, by a hair, a
  // colour the screen had just shown as passing.
  const passes = Number(formatRatio(ratio)) >= required;
  return { name, ratio, required, passes, refuses, about };
}

/**
 * THE REFUSAL, IN ONE PLACE: which colour failed, on which surface, the measured ratio and what it
 * needed. The web's refusalSentence is this text exactly, and both figures go through one formatter.
 */
export function refusalSentence(c: ContrastCheck): string {
  return `${c.name} measures ${formatRatio(c.ratio)}:1. It needs at least ${formatRatio(c.required)}:1 to be read, so this ${c.about} color cannot be saved.`;
}

/**
 * WHAT IS SAID ABOUT A FAILED GRAPHIC CHECK. This sentence is the API's own: the web says it in the
 * settings panel's markup, about the one graphic check there is, and has no function for it. It is
 * reported beside a save that SUCCEEDED and is never a reason to refuse one.
 */
export function warningSentence(c: ContrastCheck): string {
  return `${c.name} measures ${formatRatio(c.ratio)}:1. It is easy to pick out from ${formatRatio(c.required)}:1. It can still be saved.`;
}

export type ColourPairMeasurement = {
  /** Every check, in the order the settings screen lists them. */
  checks: ContrastCheck[];
  /** One sentence per failed text check. A pair with any of these is not saved. */
  refusals: string[];
  /** One sentence per failed graphic check. Reported; the pair is saved. */
  warnings: string[];
};

/**
 * Measures a pair. Both must already be #rrggbb. The five checks, their names, their order and what
 * each is taken between are the web's deriveCompanyChrome, check for check.
 */
export function measureColourPair(primaryHex: string, secondaryHex: string): ColourPairMeasurement {
  const primary = parseHex(primaryHex);
  const secondary = parseHex(secondaryHex);
  const railTop = mixed(primary, MEASURED_MIXES.railTop);
  const tint = mixed(primary, MEASURED_MIXES.primaryTint);
  const white = parseHex(TEXT_ON_CHROME.white);
  const menuText = parseHex(TEXT_ON_CHROME.railMenuText);

  const checks: ContrastCheck[] = [
    check("White text on your primary color (buttons and the active menu item)", "primary", white, primary, AA_TEXT, true),
    // The lightest point of the sidebar is the top of its gradient.
    check("Menu text on the sidebar", "primary", menuText, railTop, AA_TEXT, true),
    check("Your primary color as text on its own tint (links and chips)", "primary", primary, tint, AA_TEXT, true),
    check("Initials on your secondary color (the avatar)", "secondary", inkOnAccent(secondary), secondary, AA_TEXT, true),
    check(
      "Your secondary color against the sidebar (the avatar chip and the accent rule)",
      "secondary",
      secondary,
      railTop,
      AA_GRAPHIC,
      false,
    ),
  ];

  return {
    checks,
    refusals: checks.filter((c) => c.refuses && !c.passes).map(refusalSentence),
    warnings: checks.filter((c) => !c.refuses && !c.passes).map(warningSentence),
  };
}

/**
 * The partner a single colour is measured beside. It is black, and it decides nothing.
 *
 * EVERY CHECK THAT CAN REFUSE READS ONE COLOUR ONLY: the three about the primary are taken on the
 * primary and its own mixes, and the one about the secondary on the secondary and its own ink. Only
 * the graphic check reads both, and it never refuses. So a colour can be judged the moment it
 * enters, without the other half - which matters, because a request may send one colour, and a zod
 * field sees only its own value. The drift test proves the independence by sweeping partners; if a
 * future check makes a refusal depend on both, that test reddens and this shortcut has to go.
 */
const ANY_PARTNER = "#000000";

/** The refusals for one colour in one role: empty when it can be read. The value must be #rrggbb. */
export function colourRefusals(role: ColourRole, hex: string): string[] {
  const measured = role === "primary" ? measureColourPair(hex, ANY_PARTNER) : measureColourPair(ANY_PARTNER, hex);
  return measured.checks.filter((c) => c.about === role && c.refuses && !c.passes).map(refusalSentence);
}

export type EnteredColour = { ok: true; value: string } | { ok: false; refusals: string[] };

/**
 * THE DOOR. Every colour that enters the API passes through this function and no other:
 *   1. it is # and six hex digits, or it is refused with HEX_COLOUR_SENTENCE;
 *   2. it is lower-cased, so one colour has one spelling on the record;
 *   3. the text that will sit on it is measured, and a colour that cannot be read is refused with
 *      one sentence per failed check, each naming the surface, the ratio and what it needed.
 *
 * It answers; it does not throw and it does not know about HTTP, so a route, a bulk import and a
 * scheduled job get the same answer from it.
 */
export function enterColour(role: ColourRole, raw: unknown): EnteredColour {
  if (!isHexColour(raw)) return { ok: false, refusals: [HEX_COLOUR_SENTENCE] };
  const value = raw.trim().toLowerCase();
  const refusals = colourRefusals(role, value);
  return refusals.length > 0 ? { ok: false, refusals } : { ok: true, value };
}

/**
 * The door as a zod field, for the doors that validate with zod. It is enterColour and nothing more:
 * each refusal becomes an issue on the field, so the path names which colour and the message says
 * why. A caller adds `.nullable()` / `.optional()` for itself; null and absent are not colours and do
 * not enter.
 */
export function colourField(role: ColourRole) {
  return z.string().transform((raw, ctx) => {
    const entered = enterColour(role, raw);
    if (entered.ok) return entered.value;
    for (const message of entered.refusals) ctx.addIssue({ code: "custom", message });
    return z.NEVER;
  });
}

/**
 * What to REPORT about a stored pair after a save that succeeded: the failed graphic checks. Empty
 * unless both halves are colours - half a pair has nothing to be seen against.
 */
export function colourPairWarnings(primary: unknown, secondary: unknown): string[] {
  if (!isHexColour(primary) || !isHexColour(secondary)) return [];
  return measureColourPair(primary.trim().toLowerCase(), secondary.trim().toLowerCase()).warnings;
}
