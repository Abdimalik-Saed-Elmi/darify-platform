import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CHROME_RECIPE,
  COMPANY_DEFAULT_PRIMARY,
  HEX_COLOUR_SENTENCE,
  COMPANY_DEFAULT_SECONDARY,
  chosenCompanyColours,
  companyColourRecordState,
  deriveCompanyChrome,
  inkOnAccent,
  parseHex,
  refusalSentence,
  toHex,
} from "./company-colours";

/**
 * "THE READABLE FOREGROUND IS COMPUTED, NEVER CHOSEN" (the owner, 18 November 2026, 21:10 §3), and
 * "two values, nothing else".
 *
 * The owner's standard is that there must be NO CODE PATH by which a foreground can be supplied -
 * a defect even if nothing uses it today - so this file is about paths and not about outputs. It
 * asks three things:
 *   1. the foreground is a function of the accent and of nothing else, so there is nothing else for
 *      it to be a function of;
 *   2. nothing can be handed in: an extra argument changes no answer, and a company's choice is
 *      carried as exactly two colours;
 *   3. the screen collects two colours and sends two colours.
 *
 * (3) reads the panel's own source, as lib/company-colours.test.ts reads app/globals.css and
 * app/dashboard/admin/_components/DashboardHero.tsx: the claim is about what the file does, so the
 * file is the evidence. Where the record keeps nothing to put a chosen foreground in, see the API's
 * src/controller/admin/setting/company-theme-audit.test.ts - the request schema's colour keys are
 * exactly two, and an unknown third is dropped rather than stored.
 *
 * NO TOKEN IS SPELLED HERE, and that is the guard's doing rather than taste: harness/colour-layers.mjs
 * lets only the four declared token-layer files name a --company-* token, this file is not one of
 * them, and the first draft of it was refused three times by name. Widening TOKEN_LAYER to admit it
 * was the wrong fix - a section may not widen the thing that judges it - and the right one turned
 * out to be a better test: the computed foreground is found BY ELIMINATION from the derived map
 * (the recipe's rows, plus the two the company chose, plus exactly one more), so the test also pins
 * that nothing else can appear in that map.
 */

/**
 * The tokens of a derived theme that the recipe did not make: the two values the company chose, and
 * the one thing computed for it. Found without naming any of them.
 */
function beyondTheRecipe(primary: string, secondary: string) {
  const { tokens } = deriveCompanyChrome(primary, secondary);
  const fromRecipe = new Set(CHROME_RECIPE.map((row) => row.token));
  const extra = Object.keys(tokens).filter((token) => !fromRecipe.has(token));
  const chosen = extra.filter((token) => tokens[token] === primary || tokens[token] === secondary);
  const computed = extra.filter((token) => tokens[token] !== primary && tokens[token] !== secondary);
  return { tokens, extra, chosen, computed };
}

const read = (relative: string) =>
  fs
    .readFileSync(path.resolve(__dirname, "..", relative), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const PANEL = "app/dashboard/admin/settings/_components/DashboardColoursPanel.tsx";
const DOTS = "app/dashboard/global/(pages)/companies/_components/CompanyThemeDots.tsx";

describe("a derived theme is the recipe, the two values chosen, and one thing computed", () => {
  it("holds nothing else: two tokens carry what was chosen, exactly one carries what was computed", () => {
    const { extra, chosen, computed } = beyondTheRecipe("#0e7490", "#fbbf24");
    expect(extra).toHaveLength(3);
    expect(chosen).toHaveLength(2);
    expect(computed).toHaveLength(1);
  });

  it("the computed one is the same for every primary: only the accent can decide the text on it", () => {
    const values = new Set(
      ["#0e7490", "#7a1f3d", "#00467a", "#123456", "#2563eb"].map((primary) => {
        const { tokens, computed } = beyondTheRecipe(primary, "#fbbf24");
        return tokens[computed[0]];
      }),
    );
    expect([...values]).toHaveLength(1);
  });

  it("the computed one is exactly inkOnAccent(secondary), swept across the colour cube", () => {
    const steps = [0, 51, 102, 153, 204, 255];
    const hex = (n: number) => n.toString(16).padStart(2, "0");
    for (const r of steps)
      for (const g of steps)
        for (const b of steps) {
          const secondary = `#${hex(r)}${hex(g)}${hex(b)}`;
          const { tokens, computed } = beyondTheRecipe("#0e7490", secondary);
          expect(computed, secondary).toHaveLength(1);
          expect(tokens[computed[0]], secondary).toBe(toHex(inkOnAccent(parseHex(secondary))));
        }
  });
});

describe("nothing can be handed a foreground", () => {
  it("an extra argument changes no answer, so a third value cannot arrive by the back door", () => {
    const two = deriveCompanyChrome("#0e7490", "#fbbf24");
    const three = (deriveCompanyChrome as unknown as (a: string, b: string, c: string) => typeof two)(
      "#0e7490",
      "#fbbf24",
      "#ff0000",
    );
    expect(three).toEqual(two);

    const chosenTwo = chosenCompanyColours("#0e7490", "#fbbf24");
    const chosenThree = (
      chosenCompanyColours as unknown as (a: unknown, b: unknown, c: unknown) => typeof chosenTwo
    )("#0e7490", "#fbbf24", "#ff0000");
    expect(chosenThree).toEqual(chosenTwo);
  });

  it("a company's choice is two colours and the family computed from them - there is no third slot", () => {
    const choice = chosenCompanyColours("#0e7490", "#fbbf24");
    expect(choice).not.toBeNull();
    expect(Object.keys(choice!).sort()).toEqual(["chrome", "primary", "secondary"]);
    expect(Object.keys(choice!.chrome).sort()).toEqual(["checks", "refusals", "tokens"]);
  });

  it("the default accent's foreground is computed too, not a literal somebody chose", () => {
    const { tokens, computed } = beyondTheRecipe("#0e7490", COMPANY_DEFAULT_SECONDARY);
    expect(tokens[computed[0]]).toBe(toHex(inkOnAccent(parseHex(COMPANY_DEFAULT_SECONDARY))));
  });
});

/**
 * WHY A RECORD IS NOT PAINTED, told apart - so a screen can say which of the five it is, and so the
 * two screens cannot disagree about the same record (a reviewer's finding, 19 November 2026: the
 * settings screen named an UNREADABLE pair and said nothing at all about an UNPARSEABLE one, and
 * the platform list called the column defaults "cannot be read").
 */
describe("the one reading of a company's colour record", () => {
  const state = (p: unknown, s: unknown) => companyColourRecordState(p, s);

  it("paints a readable chosen pair, lower-cased", () => {
    const r = state("#0E7490", "#FBBF24");
    expect(r.painted).toBe(true);
    if (r.painted) expect([r.choice.primary, r.choice.secondary]).toEqual(["#0e7490", "#fbbf24"]);
  });

  it("is silent about the two kinds of silence: nothing stored, and the pair that means nobody chose", () => {
    expect(state(null, null)).toEqual({ painted: false, reason: "nothing-stored" });
    expect(state(undefined, "")).toEqual({ painted: false, reason: "nothing-stored" });
    // The column defaults, and the default pair saved back unchanged: not a choice that failed.
    expect(state("#000000", "#FFFFFF")).toMatchObject({ painted: false, reason: "is-the-default" });
    expect(state(COMPANY_DEFAULT_PRIMARY, COMPANY_DEFAULT_SECONDARY)).toMatchObject({
      painted: false,
      reason: "is-the-default",
    });
  });

  it("names an unreadable pair, and keeps what was stored so a screen can quote it", () => {
    expect(state("#facc15", "#1e293b")).toEqual({
      painted: false,
      reason: "unreadable",
      stored: { primary: "#facc15", secondary: "#1e293b" },
    });
  });

  it("NAMES AN UNPARSEABLE PAIR, which was the quieter and worse case", () => {
    // It read as "this company has not chosen" on both screens, because both began by asking
    // isHexColour and then said nothing when the answer was no.
    for (const pair of [
      ["red", "blue"],
      ["#fff", "#000000"], // valid CSS; the dashboard still cannot paint it
      ["0e7490", "fbbf24"], // the hash left out
      ["#0e7490", "rgb(1,2,3)"],
    ]) {
      expect(state(pair[0], pair[1]), pair.join(" / ")).toMatchObject({
        painted: false,
        reason: "unparseable",
        stored: { primary: pair[0], secondary: pair[1] },
      });
    }
  });

  it("SAYS HALF A PAIR IS HALF A PAIR, rather than calling a colour not-a-colour", () => {
    // It answered "unparseable" until a reviewer read the sentence it produced: "(#0e7490 and empty)
    // are not written as a color" names, as not-a-colour, a colour that plainly is one.
    expect(state("#0e7490", null)).toEqual({
      painted: false,
      reason: "one-colour-only",
      stored: { primary: "#0e7490", secondary: "" },
      theOneSet: "#0e7490",
    });
    // AND WHICH ONE IS SET IS DECIDED HERE, in both orders, because it is printed on two screens and
    // each had worked it out for itself with an `||` that neither test covered.
    expect(state(null, "#fbbf24")).toMatchObject({ reason: "one-colour-only", theOneSet: "#fbbf24" });
    expect(state("red", "")).toMatchObject({ reason: "one-colour-only", theOneSet: "red" });
    expect(state("   ", "#fbbf24")).toMatchObject({ reason: "one-colour-only", theOneSet: "#fbbf24" });
  });

  it("neither screen works out which colour that is: they print the one value", () => {
    // The render cases in lib/company-theme-platform-list.test.tsx prove the sentence that comes
    // out of a screen; these two lines are what stop the two copies of the `||` coming back.
    for (const file of [PANEL, DOTS]) expect(read(file), file).not.toMatch(/stored\.primary \|\|/);
  });
});

describe("one threshold, one shape", () => {
  /*
   * A reviewer counted three numbers and two shapes in view at once on the settings screen: the
   * refusals said "at least 4.50:1" while the line above them said "at least 4.5:1", typed by hand
   * and not derived from AA_TEXT at all. The aim had been that the two numbers a person compares are
   * shaped by one function; a third number in a third place defeats that on its own.
   */
  const panel = read(PANEL);

  it("reads the threshold from the constant the check measures against", () => {
    expect(panel).toContain("{formatRatio(AA_TEXT)}:1");
  });

  it("and no ratio is typed into the screen by hand", () => {
    // Every figure a person reads here comes from formatRatio now: the measured ones, the required
    // one inside the refusal, and this threshold.
    expect(panel).not.toMatch(/\b\d+(\.\d+)?:1\b/);
  });
});

describe("the refusal sentence has one author", () => {
  it("the list of refusals is the sentence function, applied", () => {
    const { checks, refusals } = deriveCompanyChrome("#facc15", "#1e293b");
    const failed = checks.filter((c) => c.refuses && !c.passes);
    expect(failed.length).toBeGreaterThan(0);
    expect(refusals).toEqual(failed.map(refusalSentence));
  });

  it("the screen prints that sentence and does not re-type it", () => {
    // A SIGNAL, not a proof - the panel is not rendered here. It is worth having because the drift
    // it is watching for actually happened: the panel re-typed the sentence from the parts and said
    // "so this color cannot be saved" where the one source says "so this primary color cannot be
    // saved". Two sentences for one refusal, and nothing could see the difference.
    const panel = read(PANEL);
    expect(panel).toContain("refusalSentence(r)");
    expect(panel).not.toMatch(/measures \{/);
    expect(panel).not.toMatch(/It needs at least/);
  });
});

describe("what a colour is, in one sentence", () => {
  /*
   * WRITTEN BECAUSE A PLANT WENT GREEN. A reviewer counted three spellings of this rule - two on
   * this screen ("Enter the color as…" beside the field, "A color is…" in the record notice) and one
   * in the API - and after they were unified into HEX_COLOUR_SENTENCE, planting a fourth spelling
   * back into the panel reddened NOTHING. Nothing held the thing that had just been fixed.
   */
  const panel = read(PANEL);

  it("is this exact text, which the API carries by hand (there is no shared package)", () => {
    expect(HEX_COLOUR_SENTENCE).toBe("A color must be written as # and six characters, for example #1A2B3C.");
    // THE OTHER SIDE: `dashboardColour` in sukaan-api's
    // src/controller/admin/setting/CompanyProfileController.ts asserts the same literal in
    // src/controller/admin/setting/company-theme-audit.test.ts ("names the reason, in the shape a
    // person types"). If this line is edited, change both or neither.
  });

  it("is read from that one place by both of the screen's two uses", () => {
    expect(panel).toContain("const INVALID_HEX = HEX_COLOUR_SENTENCE;");
    expect(panel).toContain("${HEX_COLOUR_SENTENCE} Choose a pair here to replace them.");
    // And no fourth spelling anywhere on the screen: whatever shape it is typed in, the words
    // "six characters" only ever reach a person through the constant.
    expect(panel).not.toMatch(/six characters/);
  });
});

describe("what the screen says document colours are", () => {
  /*
   * PINNED BECAUSE IT WAS FALSE ONCE, AND WOULD GO FALSE AGAIN IN SILENCE. This screen said the two
   * dashboard colours "are also what your invoices, receipts and other PDFs use when PDF settings do
   * not set their own" - and a reviewer found that worse than false: both the PDF form's pre-fill and
   * the RESOLVED document colour did fall through to this pair, and the resolved one paints the line
   * carrying the amount due, so a near-white dashboard colour would have printed what a tenant owes
   * in near-white on white paper.
   *
   * THE TWO ENDS ARE HELD SEPARATELY, because the repositories share no test runner:
   *  - that the new sentence is TRUE is pinned in the API, by
   *    src/utils/pdf-settings-colour-boundary.test.ts - three cases on the form pre-fill and one on
   *    `resolveEffectivePdfContext`, the resolver that paints the amount-due line;
   *  - that the SCREEN SAYS SO is pinned here.
   * Revert the resolver and the API reddens; revert the copy and this reddens. Neither end can go
   * quiet on its own, which is the most two repositories can do for one sentence.
   */
  const copy = read(PANEL);

  it("says these two are the dashboard's only, and sends a person to PDF settings instead", () => {
    expect(copy).toContain("These two colors are for your dashboard only.");
    expect(copy).toContain("are set under PDF settings, and they do not follow this pair");
  });

  it("no longer claims the pair reaches a document", () => {
    expect(copy).not.toMatch(/also what your invoices/);
    expect(copy).not.toMatch(/when PDF settings do not set their own/);
  });
});

describe("the settings screen collects two colours and sends two colours", () => {
  const panel = read(PANEL);

  it("offers exactly two colour fields", () => {
    expect(panel.match(/<ColourField/g) ?? []).toHaveLength(2);
  });

  it("sends nothing but the two: every request body it writes carries only primaryColor and secondaryColor", () => {
    const bodies = [...panel.matchAll(/JSON\.stringify\(\{([^}]*)\}\)/g)].map((m) => m[1]);
    expect(bodies.length).toBeGreaterThan(0);
    for (const body of bodies) {
      const keys = [...body.matchAll(/([A-Za-z_$][\w$]*)\s*:/g)].map((m) => m[1]).sort();
      expect(keys, body.trim()).toEqual(["primaryColor", "secondaryColor"]);
    }
  });
});

describe("the platform list reads the company's colour from the same place", () => {
  const dots = read(DOTS);

  /*
   * A CHEAP SIGNAL, AND NOT THE GUARD - said plainly, because this assertion has been defeated
   * twice. It began as toContain("chosenCompanyColours"), which a plant satisfied with the IMPORT
   * while re-implementing the rule. Tightened to the call's text, a reviewer satisfied THAT with a
   * dead `void chosenCompanyColours(primary, secondary);` line above a re-implementation, and
   * eleven tests passed. Text cannot express "the value decides the answer".
   *
   * THE GUARD IS lib/company-theme-platform-list.test.tsx: it renders the component with a pair the
   * dashboard refuses and asserts the colour that comes out. These two lines stay as a reading aid
   * that says where to look. They do not say the rule is kept.
   */
  it("reads it through the shared reading of a company record (a signal; the render test is the proof)", () => {
    expect(dots).toContain("companyColourRecordState(primaryColor, secondaryColor)");
    expect(dots).toContain('from "@/lib/company-colours"');
    // And it re-decides no part of that reading for itself: this component asked isHexColour on the
    // two values once, and so called the column defaults an unreadable choice.
    expect(dots).not.toMatch(/isColumnDefaultPair|isCompanyDefaultPair|deriveCompanyChrome|isHexColour/);
  });

  it("calls no route of its own: the two fields are already on the company list's row", () => {
    expect(dots).not.toMatch(/apiFetch|useQuery|fetch\(/);
  });

  it("holds no colour literal for the default to drift from", () => {
    // The same rule DashboardHero.tsx is held to: a hex in a screen is a second opinion about what
    // the default is, and it would not move when app/globals.css does.
    expect(dots.match(/#[0-9a-fA-F]{6}\b/g) ?? []).toEqual([]);
    expect(dots).toContain("COMPANY_DEFAULT_PRIMARY");
    expect(dots).toContain("COMPANY_DEFAULT_SECONDARY");
  });
});
