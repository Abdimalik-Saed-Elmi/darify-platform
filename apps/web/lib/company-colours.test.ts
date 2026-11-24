import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AA_GRAPHIC,
  AA_TEXT,
  CHROME_RECIPE,
  COMPANY_DEFAULT_PRIMARY,
  COMPANY_DEFAULT_SECONDARY,
  HEX_COLOUR_SENTENCE,
  TEXT_ON_CHROME,
  chosenCompanyColours,
  contrastRatio,
  deriveCompanyChrome,
  formatRatio,
  inkOnAccent,
  isCompanyDefaultPair,
  refusalSentence,
  toHex,
  parseHex,
  recipeCss,
} from "./company-colours";

const css = fs.readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8").replace(/\r\n/g, "\n");

/** The body of the one rule whose selector is exactly `selector`. */
function block(selector: string): string {
  const start = css.indexOf(`\n${selector} {\n`);
  expect(start, `globals.css has no rule "${selector}"`).toBeGreaterThan(-1);
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("\n}", open));
}

const CLIENT = 'body:has([data-chrome="client"])';

/*
 * THE JOIN WITH THE API'S COPY, and it is deliberately BOTH-SIDED (items V and X; the owner,
 * 19 November 2026 06:30 section 2: "the recipe lives once per repo and a drift test joins them, the
 * same join as the catch-up labels and the quota basis names. If the two copies part, a test reddens
 * by name.").
 *
 * The other copy is `src/areas/platform/company-colours.ts` in the sukaan API repository, with its
 * own `company-colours.test.ts` beside it pinning these same literals. Change both or neither.
 *
 * WHY THIS BLOCK EXISTS AT ALL: the API side was written first and pinned its figures against this
 * file, which means a change HERE would have reddened only the API's suite - and nobody runs both
 * repositories' suites on one keystroke. A one-sided join is not a join; it is a tripwire pointing
 * the wrong way. These assertions make an edit to this recipe redden THIS side too.
 *
 * It reads no file and skips under no condition: every value is a literal, so it answers the same on
 * every machine and cannot go quiet when the other repository is not checked out.
 */
describe("the API carries the same recipe (change both or neither)", () => {
  const OTHER = "src/areas/platform/company-colours.ts in the sukaan API repository";

  it(`the two thresholds are pinned in ${OTHER}`, () => {
    expect(AA_TEXT, `AA_TEXT is mirrored in ${OTHER}`).toBe(4.5);
    expect(AA_GRAPHIC, `AA_GRAPHIC is mirrored in ${OTHER}`).toBe(3);
  });

  it(`the hex sentence is pinned word for word in ${OTHER}`, () => {
    expect(HEX_COLOUR_SENTENCE).toBe("A color must be written as # and six characters, for example #1A2B3C.");
  });

  it(`the formatter TRUNCATES, which is what makes a refusal reproducible in ${OTHER}`, () => {
    // Truncation, not rounding: 4.499 must not print as 4.50 and then be judged as passing.
    expect(formatRatio(4.499)).toBe("4.49");
    expect(formatRatio(4.5)).toBe("4.50");
    expect(formatRatio(3)).toBe("3.00");
    expect(formatRatio(21)).toBe("21.00");
  });

  it(`the refusal sentence is built the same way in ${OTHER}`, () => {
    expect(
      refusalSentence({
        name: "Menu text on the sidebar",
        ratio: 2.004,
        required: AA_TEXT,
        passes: false,
        refuses: true,
        about: "primary",
      }),
    ).toBe(
      "Menu text on the sidebar measures 2.00:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.",
    );
  });

  it(`the boundary cases the API pins agree here: #707070 passes and #717171 does not`, () => {
    const passes = (hex: string) =>
      deriveCompanyChrome(hex, COMPANY_DEFAULT_SECONDARY).refusals.length === 0;
    expect(passes("#707070")).toBe(true);
    expect(passes("#717171")).toBe(false);
  });
});
const CUSTOM = 'body:has([data-chrome="client"][data-company-colours="custom"])';

const ratio = (a: string, b: string) => formatRatio(contrastRatio(parseHex(a), parseHex(b)));

describe("the contrast method", () => {
  it("reproduces the four ratios the owner measured on the navy rail", () => {
    expect(ratio("#a8bac9", "#06304f")).toBe("6.82");
    expect(ratio("#a8bac9", "#0b2740")).toBe("7.64");
    expect(ratio("#a8bac9", "#00467a")).toBe("4.88");
    expect(ratio("#a8bac9", "#0a5a96")).toBe("3.61");
  });
});

/*
 * THE SPLIT OF 18 NOVEMBER 2026, 21:10. These assertions used to pin "--brand: #00467a;" INSIDE the
 * client scope - the platform's name carrying the client's navy, which is the coupling the owner
 * found. The same values are pinned still, under the names they have now and where they live now:
 * the company's theme at :root as --company-*, and the client scope pointing the roles at it.
 */
describe("the company's theme in globals.css", () => {
  it("defaults to the navy that was always there", () => {
    expect(COMPANY_DEFAULT_PRIMARY).toBe("#00467a");
    const root = block(":root");
    expect(root).toContain(`--company-primary: ${COMPANY_DEFAULT_PRIMARY};`);
    expect(root).toContain(`--company-secondary: ${COMPANY_DEFAULT_SECONDARY};`);
  });

  it("holds the navy family the file held before the brand swap, under the company's names", () => {
    const root = block(":root");
    for (const line of [
      "--company-primary: #00467a;",
      "--company-primary-text: var(--company-primary);",
      "--company-primary-deep: #06304f;",
      "--company-primary-ink: #0b2740;",
      "--company-primary-lift: #0a5a96;",
      "--company-primary-tint: #e9f1f8;",
      "--company-secondary: #ea9e18;",
      "--company-secondary-soft: #f6c669;",
      "--company-on-secondary: #050300;",
    ]) {
      expect(root, line).toContain(line);
    }
  });

  it("gives the default accent the text that is computed for it, not a second opinion", () => {
    // Two halves of one token layer: the stylesheet's default and the function that computes the
    // same token for every other accent. They said #3a2600 and #050300 for the same gold.
    const computed = toHex(inkOnAccent(parseHex(COMPANY_DEFAULT_SECONDARY)));
    expect(block(":root")).toContain(`--company-on-secondary: ${computed};`);
    expect(deriveCompanyChrome("#7a1f3d", COMPANY_DEFAULT_SECONDARY).tokens["--company-on-secondary"]).toBe(computed);
  });

  it("keeps the dashboard hero's default picture, literal for literal", () => {
    const root = block(":root");
    for (const line of [
      "--company-hero-from: #063862;",
      "--company-hero-mid: #0a5088;",
      "--company-hero-to: #0e66ab;",
      "--company-hero-veil-near: #083e68;",
      "--company-hero-veil-far: #0c568e;",
      "--company-hero-sky-top: #2e87cc;",
      "--company-hero-sky-bottom: #1a79be;",
      "--company-hero-skyline-back: #05294a;",
      "--company-hero-skyline-front: #063a63;",
      "--company-hero-window: #9ed0f2;",
      "--company-hero-welcome: #b9d4ea;",
      "--company-hero-seconds: #9fc2de;",
      "--company-hero-date: #a9c8e2;",
    ]) {
      expect(root, line).toContain(line);
    }
  });

  it("declares the company's two values at :root and nowhere below it", () => {
    const declarations = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(declarations.match(/--company-primary:/g)).toHaveLength(1);
    expect(declarations.match(/--company-secondary:/g)).toHaveLength(1);
  });
});

describe("the client scope in globals.css", () => {
  it("declares no platform brand token: the scope points roles at the company's theme", () => {
    for (const selector of [CLIENT, `body.dark:has([data-chrome="client"])`, CUSTOM]) {
      const body = block(selector).replace(/\/\*[\s\S]*?\*\//g, "");
      expect(body, selector).not.toMatch(/--brand(-[a-z-]+)?\s*:/);
      expect(body, selector).not.toMatch(/var\(--brand/);
    }
    const body = block(CLIENT);
    for (const line of [
      "--primary: var(--company-primary-text);",
      "--primary-tint: var(--company-primary-tint);",
      "--highlight: var(--company-secondary);",
      "--on-highlight: var(--company-on-secondary);",
      "--rail: var(--company-primary-deep);",
      "--rail-raised: var(--company-primary-ink);",
    ]) {
      expect(body, line).toContain(line);
    }
  });

  it("holds the rail the file held before the brand swap", () => {
    const body = block(CLIENT);
    for (const line of [
      "--rail-top: #073a60;",
      "--rail-bottom: #052742;",
      "--rail-pill-from: #1570b8;",
      "--rail-pill-to: #0e5b98;",
      "--ink-on-rail: #a8bac9;",
      "--ink-on-rail-strong: #e9eff5;",
      "--ink-on-rail-faint: #6b8ca8;",
      "--ink-on-rail-muted: #9db6cb;",
      "--chrome-muted-on-dark: #7b8ea0;",
    ]) {
      expect(body, line).toContain(line);
    }
  });

  it("does not bring the retired colour names back as tokens", () => {
    const declarations = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(declarations).not.toMatch(/--(navy|gold)/);
  });

  it("leaves :root on the product's own green", () => {
    expect(block(":root")).toContain("--brand: #0f6b5f;");
    expect(block(":root")).toContain("--brand-mint: #6fd6c3;");
  });

  it("still gives the rail the menu text the company check measures against", () => {
    expect(block(CLIENT)).toContain(`--ink-on-rail-muted: ${TEXT_ON_CHROME.railMenuText};`);
  });
});

describe("the recipe", () => {
  it("is written in globals.css exactly as it is measured here", () => {
    const body = block(CUSTOM);
    for (const row of CHROME_RECIPE) expect(body, row.token).toContain(recipeCss(row));
  });

  it("puts white text only on the company's colour or something darker", () => {
    const { tokens } = deriveCompanyChrome("#2563eb", "#f59e0b");
    const onPrimary = Number(ratio("#ffffff", tokens["--company-primary"]));
    for (const surface of ["--company-primary-lift", "--rail-pill-from", "--rail-pill-to", "--company-primary-ink"]) {
      expect(Number(ratio("#ffffff", tokens[surface])), surface).toBeGreaterThanOrEqual(onPrimary);
    }
  });

  it("makes every part of the dashboard hero that carries white text the company's colour or darker", () => {
    const { tokens } = deriveCompanyChrome("#7a1f3d", "#2a9d8f");
    const onPrimary = Number(ratio("#ffffff", tokens["--company-primary"]));
    for (const surface of [
      "--company-hero-from",
      "--company-hero-mid",
      "--company-hero-to",
      "--company-hero-veil-near",
      "--company-hero-veil-far",
      "--company-hero-sky-top",
      "--company-hero-sky-bottom",
      "--company-hero-skyline-back",
      "--company-hero-skyline-front",
    ]) {
      expect(Number(ratio("#ffffff", tokens[surface])), surface).toBeGreaterThanOrEqual(onPrimary);
    }
    // and the quiet texts are white on a company's own colour, not a tint nobody measured
    const custom = block(CUSTOM);
    for (const name of ["welcome", "seconds", "date"]) expect(custom).toContain(`--company-hero-${name}: #ffffff;`);
  });

  it("leaves no colour literal in the dashboard hero for a company's theme to miss", () => {
    const hero = fs
      .readFileSync(path.resolve(__dirname, "../app/dashboard/admin/_components/DashboardHero.tsx"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(hero.match(/#[0-9a-fA-F]{6}\b/g) ?? []).toEqual([]);
    expect(hero).not.toMatch(/rgba?\(/);
  });
});

describe("a company's own colours in dark", () => {
  const DARK_CLIENT = 'body.dark:has([data-chrome="client"])';
  const DARK_CUSTOM = 'body.dark:has([data-chrome="client"][data-company-colours="custom"])';
  const declared = (selector: string) =>
    [...block(selector).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(--[a-z][a-z0-9-]*)\s*:/g)].map((m) => m[1]);

  it("are held against the dark default by specificity, not by where the blocks sit in the file", () => {
    // The dark client block and the custom block have the SAME specificity (0,2,1). Whatever both
    // declare, the later one wins - so a company with its own colours kept them in dark only
    // because of the order the file happens to be in. The dark custom block (0,3,1) must say each
    // of those again, and then the order of the file decides nothing.
    const contested = declared(DARK_CLIENT).filter((name) => declared(CUSTOM).includes(name));
    expect(contested).toEqual(
      expect.arrayContaining(["--highlight", "--company-primary-deep", "--company-primary-ink", "--company-secondary-soft"]),
    );
    const held = declared(DARK_CUSTOM);
    for (const name of contested) expect(held, `${name} is decided by source order`).toContain(name);
  });

  it("keep the company's accent, not the default gold's dark value", () => {
    expect(block(DARK_CLIENT)).toContain("--highlight: #f0b544;");
    expect(block(DARK_CUSTOM)).toContain("--highlight: var(--company-secondary);");
  });
});

describe("refusing a colour that cannot be read", () => {
  it("refuses a light primary by name, with the measured ratio", () => {
    const { refusals } = deriveCompanyChrome("#facc15", "#1e293b");
    // "4.50:1", not "4.5:1", since 19 November 2026: on a reviewer's note that `required` printed
    // raw and read as a ratio only by luck of the two values in use, it now goes through formatRatio
    // like the measured figure, so the two numbers a person is asked to compare are shaped by one
    // function. The sentence is otherwise unchanged and still written in exactly one place
    // (refusalSentence). This expectation is updated deliberately, in the same change as the wording.
    expect(refusals[0]).toBe(
      "White text on your primary color (buttons and the active menu item) measures 1.53:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.",
    );
  });

  it("accepts an ordinary brand blue and an ordinary dark green", () => {
    expect(deriveCompanyChrome("#2563eb", "#f59e0b").refusals).toEqual([]);
    expect(deriveCompanyChrome("#0e7490", "#fbbf24").refusals).toEqual([]);
  });

  it("never refuses for the accent: its text is whichever of white and ink reads", () => {
    // The colour cube in steps of 15 (5,832 colours), and the mid grey that caught the first ink.
    const steps = Array.from({ length: 18 }, (_, i) => i * 15);
    const hex = (n: number) => n.toString(16).padStart(2, "0");
    const all = ["#777777"];
    for (const r of steps) for (const g of steps) for (const b of steps) all.push(`#${hex(r)}${hex(g)}${hex(b)}`);
    let worst = { secondary: "", ratio: Infinity };
    for (const secondary of all) {
      const { checks } = deriveCompanyChrome("#00467a", secondary);
      const initials = checks.find((c) => c.name.startsWith("Initials"));
      if (initials && initials.ratio < worst.ratio) worst = { secondary, ratio: initials.ratio };
    }
    expect(Number(formatRatio(worst.ratio)), worst.secondary).toBeGreaterThanOrEqual(4.5);
    expect(deriveCompanyChrome("#00467a", worst.secondary).refusals).toEqual([]);
  });

  it("shows an accent lost against the sidebar without refusing it", () => {
    const { checks, refusals } = deriveCompanyChrome("#00467a", "#06304f");
    const seen = checks.find((c) => c.name.startsWith("Your secondary color against"));
    expect(seen?.passes).toBe(false);
    expect(seen?.refuses).toBe(false);
    expect(refusals).toEqual([]);
  });
});

describe("what a company's record means", () => {
  it("reads the column defaults as nobody having chosen", () => {
    expect(chosenCompanyColours("#000000", "#FFFFFF")).toBeNull();
  });

  it("reads a missing or malformed colour as the default", () => {
    expect(chosenCompanyColours(null, "#ffffff")).toBeNull();
    expect(chosenCompanyColours("#00467a", undefined)).toBeNull();
    expect(chosenCompanyColours("blue", "#ffffff")).toBeNull();
    expect(chosenCompanyColours("#fff", "#000000")).toBeNull();
  });

  it("does not paint a stored pair that cannot be read", () => {
    expect(chosenCompanyColours("#facc15", "#1e293b")).toBeNull();
  });

  it("reads the default pair, saved back unchanged, as nobody having chosen", () => {
    // The recipe would make a DIFFERENT family from the same navy than the one at :root, so a
    // company that saved the colours it was offered would see its sidebar change.
    expect(isCompanyDefaultPair("#00467A", "#EA9E18")).toBe(true);
    expect(chosenCompanyColours(COMPANY_DEFAULT_PRIMARY, COMPANY_DEFAULT_SECONDARY)).toBeNull();
    expect(chosenCompanyColours("#00467A", " #EA9E18 ")).toBeNull();
    // and that this matters: the recipe's family from the default is not the default family
    const recipe = deriveCompanyChrome(COMPANY_DEFAULT_PRIMARY, COMPANY_DEFAULT_SECONDARY).tokens;
    expect(recipe["--rail-pill-from"]).not.toBe("#1570b8");
    // one colour away from the default is a choice
    expect(chosenCompanyColours("#00467b", COMPANY_DEFAULT_SECONDARY)).not.toBeNull();
    expect(chosenCompanyColours(COMPANY_DEFAULT_PRIMARY, "#ea9e19")).not.toBeNull();
  });

  it("paints a readable pair, lower-cased", () => {
    expect(chosenCompanyColours("#0E7490", "#FBBF24")).toMatchObject({ primary: "#0e7490", secondary: "#fbbf24" });
  });
});

describe("the accent's recipe is pinned HERE too, so the join works both ways", () => {
  const API = "src/areas/platform/company-colours.ts in the sukaan API repository";

  /*
   * LANE D, 24 November 2026. The owner's ruling on the pdf accent was "one recipe, joined by the
   * drift test - as ruled for V. Not a second recipe, and not a gap left open." The recipe is one:
   * the pdf pair and the dashboard both compute the accent's ink with `inkOnAccent`, and the API
   * names it in `MEASURED_MIXES`.
   *
   * THE GAP WAS THAT THE JOIN RAN ONE WAY. The API's drift test reads the API's OWN `MEASURED_MIXES`
   * and its own `inkOnAccent`, and compares the results to literals copied from this repository once.
   * Nothing here pinned them back, and this side's 2% is a bare literal in the body of `inkOnAccent`
   * - `mix(secondary, 2, BLACK)` - not a named constant. So moving it left every test on both sides
   * green: this file's existing accent case compares a computed value to a computed value, so it
   * moves with the change, and the API's case only ever reads API code.
   *
   * A drift test that can catch drift on one side only is not a join. These pin the figures and the
   * outputs against the same literals the API pins, so either side moving now fails on its own side.
   */

  it(`holds the three measured mixes ${API} pins`, () => {
    const row = (token: string) => CHROME_RECIPE.find((r) => r.token === token);
    expect(row("--rail-top"), `--rail-top is mirrored in ${API} as MEASURED_MIXES.railTop`).toMatchObject({
      from: "primary",
      percent: 52,
      with: "black",
    });
    expect(
      row("--company-primary-tint"),
      `--company-primary-tint is mirrored in ${API} as MEASURED_MIXES.primaryTint`,
    ).toMatchObject({ from: "primary", percent: 7, with: "white" });
    /*
     * The ink's 2% is not a recipe row - it is a literal inside `inkOnAccent` - so it is pinned by
     * its effect, through the real function. A mid grey is the case the percentage was chosen on:
     * the comment in company-colours.ts records that at 15% #777777 fell between the two at 4.48:1,
     * so 2% is what puts the dark ink ahead of white there.
     */
    expect(toHex(inkOnAccent(parseHex("#777777"))), `the ink's 2% is MEASURED_MIXES.inkOnAccent in ${API}`).toBe(
      "#020202",
    );
  });

  it(`produces the same four surface triples ${API} measures, literal for literal`, () => {
    // The API's "mixes the way the browser does" case, asserted from THIS side and through the real
    // token map rather than by re-implementing the arithmetic inside the test.
    const surfaces = (primary: string, secondary: string) => {
      const t = deriveCompanyChrome(primary, secondary).tokens;
      return [t["--rail-top"], t["--company-primary-tint"], t["--company-on-secondary"]];
    };
    expect(surfaces("#2563eb", "#f59e0b"), API).toEqual(["#13337a", "#f0f4fe", "#050300"]);
    expect(surfaces("#0e7490", "#fbbf24"), API).toEqual(["#073c4b", "#eef5f7", "#050401"]);
    expect(surfaces("#00467a", "#06304f"), API).toEqual(["#00243f", "#edf2f6", "#ffffff"]);
    expect(surfaces("#facc15", "#1e293b"), API).toEqual(["#826a0b", "#fffbef", "#ffffff"]);
  });

  it("never refuses for the accent, which is why the document needs no recipe of its own", () => {
    /*
     * The pdf puts text on the accent, and the claim both repositories rest on is that one of white
     * and the 2% ink always clears 4.5:1 - so the accent is never the reason a company's colours are
     * refused, and the document can use the dashboard's recipe unchanged. Swept rather than asserted:
     * every 17th value of the colour cube, 4,096 accents.
     */
    let worst = Infinity;
    let worstHex = "";
    for (let r = 0; r < 256; r += 17) {
      for (let g = 0; g < 256; g += 17) {
        for (let b = 0; b < 256; b += 17) {
          const accent = [r, g, b] as const;
          const ratio = contrastRatio(inkOnAccent(accent), accent);
          if (ratio < worst) {
            worst = ratio;
            worstHex = toHex(accent);
          }
        }
      }
    }
    expect(worst, `the worst accent in the sweep was ${worstHex} at ${worst.toFixed(2)}:1`).toBeGreaterThanOrEqual(
      4.5,
    );
  });
});
