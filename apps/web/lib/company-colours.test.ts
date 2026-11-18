import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CHROME_RECIPE,
  TEXT_ON_CHROME,
  chosenCompanyColours,
  contrastRatio,
  deriveCompanyChrome,
  formatRatio,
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

describe("the client scope in globals.css", () => {
  it("holds the values the file held before the brand swap, under the new names", () => {
    const body = block(CLIENT);
    for (const line of [
      "--brand: #00467a;",
      "--brand-deep: #06304f;",
      "--brand-ink: #0b2740;",
      "--brand-lift: #0a5a96;",
      "--highlight: #ea9e18;",
      "--highlight-soft: #f6c669;",
      "--rail-top: #073a60;",
      "--rail-bottom: #052742;",
      "--rail-pill-from: #1570b8;",
      "--rail-pill-to: #0e5b98;",
      "--ink-on-rail: #a8bac9;",
      "--ink-on-rail-strong: #e9eff5;",
      "--ink-on-rail-faint: #6b8ca8;",
      "--ink-on-rail-muted: #9db6cb;",
      "--brand-muted-on-dark: #7b8ea0;",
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
    const onPrimary = Number(ratio("#ffffff", tokens["--brand"]));
    for (const surface of ["--brand-lift", "--rail-pill-from", "--rail-pill-to", "--brand-ink"]) {
      expect(Number(ratio("#ffffff", tokens[surface])), surface).toBeGreaterThanOrEqual(onPrimary);
    }
  });
});

describe("refusing a colour that cannot be read", () => {
  it("refuses a light primary by name, with the measured ratio", () => {
    const { refusals } = deriveCompanyChrome("#facc15", "#1e293b");
    expect(refusals[0]).toBe(
      "White text on your primary color (buttons and the active menu item) measures 1.53:1. It needs at least 4.5:1 to be read, so this primary color cannot be saved.",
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

  it("paints a readable pair, lower-cased", () => {
    expect(chosenCompanyColours("#0E7490", "#FBBF24")).toMatchObject({ primary: "#0e7490", secondary: "#fbbf24" });
  });
});
