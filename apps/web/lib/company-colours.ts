/**
 * A company's own dashboard colours (the owner, 18 November 2026: "every dashboard can change the
 * color of their dashboard like the sidebar").
 *
 * Two colours come from the company's record (Company.primaryColor, Company.secondaryColor). This
 * file turns them into the chrome family, measures the text that will sit on each surface, and
 * refuses a colour that cannot be read. It is the ONE place the recipe lives in script:
 *   - app/globals.css applies the same recipe with color-mix() under
 *     body:has([data-chrome="client"][data-company-colours="custom"]);
 *   - lib/company-colours.test.ts fails if the two drift, because a ratio measured on one mix and
 *     painted with another is a number nobody measured.
 *
 * When a company has chosen nothing, nothing here applies and the defaults at :root in
 * globals.css (the navy family, under --company-*) are what it sees.
 *
 * THE NAMES (the owner, 18 November 2026, 21:10: three layers that must never be confused). The
 * recipe used to write --brand, --brand-lift and the rest inside the client scope: the platform's
 * names carrying a company's colours. It writes --company-* now. --brand* is Darify's alone and
 * nothing in this file names it.
 */

/**
 * The default pair: what --company-primary and --company-secondary are at :root in globals.css.
 * "--company-primary defaults to #00467A - the navy that was always there - so the company
 * dashboard goes back to the blue, and nothing changes for a company that never opens the setting."
 * The test fails if globals.css and these two part.
 */
export const COMPANY_DEFAULT_PRIMARY = "#00467a";
export const COMPANY_DEFAULT_SECONDARY = "#ea9e18";

/**
 * Is this pair the default? Then it is NOT a choice, however it got onto the record.
 *
 * The default family at :root is made by hand (the navy as it always was); the recipe makes a
 * different family from the same #00467a - the active pill goes from #1570b8 to #00467a, the top
 * of the rail from #073a60 to #00243f. So a company that opened Settings, was offered its own
 * colours back and pressed Save would watch its sidebar darken, and call it a bug, and be right.
 * The owner's guarantee is "nothing changes for a company that never opens the setting"; this is
 * the other half: nothing changes for a company that opens it and changes nothing.
 */
export function isCompanyDefaultPair(primary: string, secondary: string): boolean {
  return (
    primary.trim().toLowerCase() === COMPANY_DEFAULT_PRIMARY &&
    secondary.trim().toLowerCase() === COMPANY_DEFAULT_SECONDARY
  );
}

export type Rgb = readonly [number, number, number];

/** WCAG 2.1 AA for normal text. */
export const AA_TEXT = 4.5;
/** WCAG 2.1 for a graphic that must be seen (1.4.11). Used for a warning here, never a refusal. */
export const AA_GRAPHIC = 3;

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * WHAT A COLOUR IS, IN ONE SENTENCE, IN ONE PLACE.
 *
 * It was in three by 19 November 2026 - two of them in the very screen where a duplicated refusal
 * sentence had just been removed ("Enter the color as # and six characters…" beside the field, "A
 * color is # and six characters…" in the record notice) and one in the API. A reviewer counted them.
 * Three spellings of one rule are three things to keep in step, and which one a person reads depends
 * on the door they came through.
 *
 * THE API CARRIES THE SAME RECIPE BY HAND, in `src/areas/platform/company-colours.ts` in the
 * sukaan API repository, because the two repositories share no package - the same reason the chrome
 * recipe is written twice and held together by a test rather than imported.
 *
 * UPDATED 23 November 2026 (items V and X): it used to be only the SENTENCE, carried in
 * `dashboardColour` in src/controller/admin/setting/CompanyProfileController.ts. The API now mirrors
 * the measuring recipe too - the owner, 19 November 06:30 section 2: "the recipe lives once per repo
 * and a drift test joins them... If the two copies part, a test reddens by name." So the sentence
 * moved out of that controller into the module named above, and more than the sentence is pinned.
 *
 * Each side asserts the same literals and each side's test names the other file, so editing one
 * reddens that side with "the other carries the same recipe; change both or neither".
 */
export const HEX_COLOUR_SENTENCE =
  "A color must be written as # and six characters, for example #1A2B3C.";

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
 * The recipe. Each row is one token of the chrome family and how it is made from the company's
 * colour. `with: null` means the colour itself. globals.css carries the same rows as color-mix().
 */
export type RecipeRow = {
  token: string;
  from: "primary" | "secondary";
  percent: number;
  with: "black" | "white" | null;
};

export const CHROME_RECIPE: readonly RecipeRow[] = [
  // The colour as text, an icon or a mark on the page: in light, the colour itself.
  { token: "--company-primary-text", from: "primary", percent: 100, with: null },
  // The hover of a fill. It DEEPENS rather than lifts: white text sits on it, and a lighter
  // step would be the weak edge that refuses an otherwise readable colour.
  { token: "--company-primary-lift", from: "primary", percent: 88, with: "black" },
  { token: "--company-primary-deep", from: "primary", percent: 44, with: "black" },
  { token: "--company-primary-ink", from: "primary", percent: 30, with: "black" },
  { token: "--company-primary-tint", from: "primary", percent: 7, with: "white" },
  { token: "--rail-top", from: "primary", percent: 52, with: "black" },
  { token: "--rail-bottom", from: "primary", percent: 36, with: "black" },
  { token: "--rail-pill-from", from: "primary", percent: 100, with: null },
  { token: "--rail-pill-to", from: "primary", percent: 88, with: "black" },
  { token: "--rail-wave-back", from: "primary", percent: 100, with: null },
  { token: "--rail-wave-front", from: "primary", percent: 88, with: "black" },
  // The accent ROLE the shared chrome reads (the avatar chip), pointed at the company's accent.
  { token: "--highlight", from: "secondary", percent: 100, with: null },
  { token: "--company-secondary-soft", from: "secondary", percent: 60, with: "white" },
  // The dashboard hero (DashboardHero.tsx). Its heading and its clock are white, and the clock
  // sits over the sky, so every stop - sky included - is the colour itself or darker. The window
  // glass is the one lighter thing: it is a detail of the picture and nothing is read off it.
  { token: "--company-hero-from", from: "primary", percent: 70, with: "black" },
  { token: "--company-hero-mid", from: "primary", percent: 88, with: "black" },
  { token: "--company-hero-to", from: "primary", percent: 100, with: null },
  { token: "--company-hero-veil-near", from: "primary", percent: 76, with: "black" },
  { token: "--company-hero-veil-far", from: "primary", percent: 92, with: "black" },
  { token: "--company-hero-sky-top", from: "primary", percent: 100, with: null },
  { token: "--company-hero-sky-bottom", from: "primary", percent: 94, with: "black" },
  { token: "--company-hero-skyline-back", from: "primary", percent: 50, with: "black" },
  { token: "--company-hero-skyline-front", from: "primary", percent: 62, with: "black" },
  { token: "--company-hero-window", from: "primary", percent: 35, with: "white" },
];

/** The CSS a recipe row must be written as in globals.css. The test reads the file for this text. */
export function recipeCss(row: RecipeRow): string {
  const source = `var(--company-${row.from})`;
  return row.with === null
    ? `${row.token}: ${source};`
    : `${row.token}: color-mix(in srgb, ${source} ${row.percent}%, ${row.with});`;
}

/**
 * The text that sits on the company's colours. These are the client scope's own values in
 * globals.css (the test checks they still are): the text does not follow the company, the
 * surfaces do, which is why a surface can be refused.
 */
export const TEXT_ON_CHROME = {
  /** Buttons, the active menu item, the avatar on a dark accent. */
  white: "#ffffff",
  /** --ink-on-rail-muted in the client scope: the inactive menu item. */
  railMenuText: "#9db6cb",
} as const;

/**
 * The text on the accent: white, or the accent darkened to an ink - whichever reads better. A
 * light accent (gold) takes the ink; a dark one takes white. One of the two always clears 4.5:1
 * (the test sweeps the colour cube for it; the worst case, a mid grey, is 4.5 and a little), so
 * the accent is never the reason a company is refused. It is measured and shown all the same.
 * The ink is 2% of the accent, all but black: at 15% a mid grey (#777777) fell between the two
 * at 4.48:1, and at 6% a dusty rose (#b45a78) still did, at 4.49:1.
 */
export function inkOnAccent(secondary: Rgb): Rgb {
  const dark = mix(secondary, 2, BLACK);
  return contrastRatio(dark, secondary) >= contrastRatio(WHITE, secondary) ? dark : WHITE;
}

export type ContrastCheck = {
  /** What a person sees: the thing that would be hard to read. */
  name: string;
  ratio: number;
  required: number;
  passes: boolean;
  /** A failed text check refuses the save. A failed graphic check is shown and does not. */
  refuses: boolean;
  about: "primary" | "secondary";
};

export type CompanyChrome = {
  /**
   * token -> colour: the pair itself (--company-primary, --company-secondary), every row of the
   * recipe, and --company-on-secondary.
   */
  tokens: Record<string, string>;
  checks: ContrastCheck[];
  /** One sentence per failed text check, each naming the thing and the measured ratio. */
  refusals: string[];
};

function check(
  name: string,
  about: ContrastCheck["about"],
  a: Rgb,
  b: Rgb,
  required: number,
  refuses: boolean,
): ContrastCheck {
  const ratio = contrastRatio(a, b);
  // Judged on the figure that is shown, so a ratio printed as 4.50 is never a refusal.
  const passes = Number(formatRatio(ratio)) >= required;
  return { name, ratio, required, passes, refuses, about };
}

/**
 * THE REFUSAL, IN ONE PLACE. "A colour failing contrast is refused with the reason named" (the
 * owner, 18 November 2026, 21:10 §3): which pair failed, which surface, the measured ratio and what
 * it needed. This is the only sentence; `refusals` below is a list of it, and the settings screen
 * prints it beside the field and in the toast.
 *
 * WRITTEN ONCE BECAUSE IT WAS WRITTEN TWICE. The panel re-typed it from the parts and said "so this
 * color cannot be saved" where this says "so this primary color cannot be saved" - so the sentence a
 * person read beside the field and the sentence pinned by the test were already different sentences,
 * and nothing could see it. That is the same drift lib/company-colours.test.ts exists to prevent
 * between this recipe and app/globals.css, one layer up. A reviewer found it.
 */
export function refusalSentence(c: ContrastCheck): string {
  // BOTH FIGURES THROUGH ONE FORMATTER. `required` printed raw, so the sentence read "4.5:1" and
  // "3:1" - a ratio by luck of those two values, and a requirement of 4 would have printed "4:1"
  // beside a measurement printed to two places. The two numbers a person is asked to compare are
  // now shaped by the same function, the one that truncates rather than rounds.
  return `${c.name} measures ${formatRatio(c.ratio)}:1. It needs at least ${formatRatio(c.required)}:1 to be read, so this ${c.about} color cannot be saved.`;
}

/** Derives the chrome from two colours and measures it. Both must already be #rrggbb. */
export function deriveCompanyChrome(primaryHex: string, secondaryHex: string): CompanyChrome {
  const sources = { primary: parseHex(primaryHex), secondary: parseHex(secondaryHex) };
  const rgb: Record<string, Rgb> = {
    "--company-primary": sources.primary,
    "--company-secondary": sources.secondary,
  };
  for (const row of CHROME_RECIPE) {
    const source = sources[row.from];
    rgb[row.token] =
      row.with === null ? source : mix(source, row.percent, row.with === "black" ? BLACK : WHITE);
  }
  rgb["--company-on-secondary"] = inkOnAccent(sources.secondary);

  const white = parseHex(TEXT_ON_CHROME.white);
  const menuText = parseHex(TEXT_ON_CHROME.railMenuText);
  const checks: ContrastCheck[] = [
    check(
      "White text on your primary color (buttons and the active menu item)",
      "primary",
      white,
      rgb["--company-primary"],
      AA_TEXT,
      true,
    ),
    // The lightest point of the sidebar is the top of its gradient.
    check("Menu text on the sidebar", "primary", menuText, rgb["--rail-top"], AA_TEXT, true),
    check(
      "Your primary color as text on its own tint (links and chips)",
      "primary",
      rgb["--company-primary-text"],
      rgb["--company-primary-tint"],
      AA_TEXT,
      true,
    ),
    check(
      "Initials on your secondary color (the avatar)",
      "secondary",
      rgb["--company-on-secondary"],
      rgb["--company-secondary"],
      AA_TEXT,
      true,
    ),
    check(
      "Your secondary color against the sidebar (the avatar chip and the accent rule)",
      "secondary",
      rgb["--company-secondary"],
      rgb["--rail-top"],
      AA_GRAPHIC,
      false,
    ),
  ];

  const refusals = checks.filter((c) => c.refuses && !c.passes).map(refusalSentence);

  const tokens: Record<string, string> = {};
  for (const [token, value] of Object.entries(rgb)) tokens[token] = toHex(value);
  return { tokens, checks, refusals };
}

/**
 * Company.primaryColor and Company.secondaryColor are created as #000000 and #FFFFFF (the column
 * defaults), and the Company Profile form used to send that same pair back on every save. So that
 * pair on a record means "nobody chose", not "black and white" - reading it as a choice would
 * paint every existing company's sidebar black the day this shipped.
 */
export function isColumnDefaultPair(primary: string, secondary: string): boolean {
  return primary.trim().toLowerCase() === "#000000" && secondary.trim().toLowerCase() === "#ffffff";
}

export type CompanyColourChoice = { primary: string; secondary: string; chrome: CompanyChrome };

/**
 * What the dashboard should paint from a company's record: the chosen pair, or null for the
 * default. Null when either colour is missing or malformed, when the pair is the column default,
 * when the pair IS the default (isCompanyDefaultPair: saved back unchanged, it must look exactly
 * as it did before it was saved), and when the pair cannot be read - a record written before the
 * check existed, or through a form that does not run it, must not make the sidebar unreadable.
 */
export function chosenCompanyColours(primary: unknown, secondary: unknown): CompanyColourChoice | null {
  if (!isHexColour(primary) || !isHexColour(secondary)) return null;
  const p = primary.trim().toLowerCase();
  const s = secondary.trim().toLowerCase();
  if (isColumnDefaultPair(p, s)) return null;
  if (isCompanyDefaultPair(p, s)) return null;
  const chrome = deriveCompanyChrome(p, s);
  if (chrome.refusals.length > 0) return null;
  return { primary: p, secondary: s, chrome };
}

/**
 * WHY A RECORD IS NOT PAINTED. The five reasons chosenCompanyColours answers null for, told apart,
 * so that a screen can say which one it is.
 *
 * Two of them are silence and must stay silent: nothing stored, and the pair that means "nobody
 * chose". The other three are a record that holds something the dashboard will not show, and a
 * screen that says nothing about those is lying by omission.
 *
 * ADDED 19 NOVEMBER 2026, on a reviewer's finding. The settings screen named an UNREADABLE pair
 * (both values hex, contrast refused) and said nothing at all about an UNPARSEABLE one - "red",
 * "#fff", "0e7490" - because its own condition began with isHexColour on both values. So the worse
 * case was the quieter one: unreadable was named, unparseable read as "this company has not chosen".
 * The API now refuses a non-hex colour outright (one live writer), but a record written before that
 * line, or by another writer, still has to be explained to the person looking at it.
 */
export type CompanyColourRecordState =
  | { painted: true; choice: CompanyColourChoice }
  | { painted: false; reason: "nothing-stored" | "is-the-default" }
  | {
      painted: false;
      reason: "unparseable" | "unreadable";
      stored: { primary: string; secondary: string };
    }
  | {
      painted: false;
      reason: "one-colour-only";
      stored: { primary: string; secondary: string };
      /**
       * WHICH ONE IS SET, decided here and not on a screen. Both screens had grown their own
       * `stored.primary || stored.secondary`, and neither copy was covered: two chances to get an
       * `||` the wrong way round and show a company "( )" about its own record. A value a screen
       * prints is not a thing for a screen to work out twice.
       */
      theOneSet: string;
    };

/**
 * Is the record holding a pair that is not being used? True for the three reasons that are a
 * screen's business to explain, false for the two that are silence. One place, so the settings
 * screen and the platform list cannot disagree about which is which - and so neither of them has to
 * list the reasons by hand to get a type narrowed.
 */
export function recordHoldsAnUnusedPair(
  state: CompanyColourRecordState,
): state is Extract<CompanyColourRecordState, { stored: { primary: string; secondary: string } }> {
  return !state.painted && "stored" in state;
}

export function companyColourRecordState(primary: unknown, secondary: unknown): CompanyColourRecordState {
  const choice = chosenCompanyColours(primary, secondary);
  if (choice) return { painted: true, choice };

  const asText = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const p = asText(primary);
  const s = asText(secondary);
  if (p.length === 0 && s.length === 0) return { painted: false, reason: "nothing-stored" };

  const stored = { primary: p, secondary: s };
  /*
   * HALF A PAIR IS ITS OWN ANSWER (a reviewer's finding, 19 November 2026). This used to fall into
   * "unparseable", so a record holding #0e7490 and nothing was described to its owner as "(#0e7490
   * and empty) are not written as a color" - naming, as not-a-colour, a colour that plainly is one.
   * It is a theme that needs two values and has one, and that is what the screens now say.
   */
  if (p.length === 0 || s.length === 0) {
    return { painted: false, reason: "one-colour-only", stored, theOneSet: p.length === 0 ? s : p };
  }
  if (isHexColour(p) && isHexColour(s)) {
    // The column defaults and the default pair are both "nobody chose", not a choice that failed.
    if (isColumnDefaultPair(p, s) || isCompanyDefaultPair(p, s)) {
      return { painted: false, reason: "is-the-default" };
    }
    return { painted: false, reason: "unreadable", stored };
  }
  return { painted: false, reason: "unparseable", stored };
}
