import { describe, expect, it } from "vitest";
import {
  AA_GRAPHIC,
  AA_TEXT,
  HEX_COLOUR_SENTENCE,
  MEASURED_MIXES,
  TEXT_ON_CHROME,
  colourField,
  colourPairWarnings,
  colourRefusals,
  contrastRatio,
  enterColour,
  formatRatio,
  inkOnAccent,
  isHexColour,
  measureColourPair,
  mix,
  parseHex,
  refusalSentence,
  toHex,
} from "./company-colours";

/**
 * THE JOIN BETWEEN THE TWO COPIES OF THE CONTRAST RECIPE.
 *
 * The owner, 19 November 2026, 06:30, section 2: "the recipe lives once per repo and a drift test
 * joins them ... If the two copies part, a test reddens by name."
 *
 * THE OTHER COPY IS `lib/company-colours.ts` IN `sukaan-web`, and its test is
 * `lib/company-colours.test.ts`. The two repositories share no package, so this file cannot read
 * that one - and it must not try: a test that looks for the other checkout and skips when it is
 * missing is a test that does not run, and this repository's gate refuses a suite that skips. So the
 * join is made of LITERALS, the same way the hex sentence was already joined: every value below is
 * written out here, and THE OTHER SIDE ASSERTS THE SAME. CHANGE BOTH, OR NEITHER.
 *
 * WHERE THE NUMBERS CAME FROM. Not from this repository. Each figure in "the fixed ratios" was
 * produced by running the WEB's deriveCompanyChrome on the pair and copying what it printed, and
 * only then asserted against this side's measureColourPair. A figure computed here and pinned here
 * would prove this copy agrees with itself.
 *
 * If one of these reddens, do not edit the expectation to match. Find which side moved, and move
 * the other - or move it back.
 */
const OTHER_SIDE = "sukaan-web lib/company-colours.ts carries the same value; change both or neither";

/** The five checks of a pair as the screen prints them: [figure, passes]. */
const figures = (primary: string, secondary: string) =>
  measureColourPair(primary, secondary).checks.map((c) => [formatRatio(c.ratio), c.passes]);

describe("the drift join with sukaan-web lib/company-colours.ts", () => {
  it("holds the same two thresholds", () => {
    expect(AA_TEXT, OTHER_SIDE).toBe(4.5);
    expect(AA_GRAPHIC, OTHER_SIDE).toBe(3);
  });

  it("says what a colour is in the same sentence", () => {
    expect(HEX_COLOUR_SENTENCE, OTHER_SIDE).toBe(
      "A color must be written as # and six characters, for example #1A2B3C.",
    );
  });

  it("measures on the same mixes the dashboard is painted with", () => {
    // CHROME_RECIPE's --rail-top and --company-primary-tint rows, and the 2% inside inkOnAccent.
    expect(MEASURED_MIXES, OTHER_SIDE).toEqual({
      railTop: { from: "primary", percent: 52, with: "black" },
      primaryTint: { from: "primary", percent: 7, with: "white" },
      inkOnAccent: { from: "secondary", percent: 2, with: "black" },
    });
    // TEXT_ON_CHROME on the other side.
    expect(TEXT_ON_CHROME, OTHER_SIDE).toEqual({ white: "#ffffff", railMenuText: "#9db6cb" });
  });

  it("mixes the way the browser does: the surfaces come out as the same colours", () => {
    // What the web's `tokens` held for --rail-top, --company-primary-tint and --company-on-secondary.
    const surfaces = (primary: string, secondary: string) => [
      toHex(mix(parseHex(primary), 52, [0, 0, 0])),
      toHex(mix(parseHex(primary), 7, [255, 255, 255])),
      toHex(inkOnAccent(parseHex(secondary))),
    ];
    expect(surfaces("#2563eb", "#f59e0b"), OTHER_SIDE).toEqual(["#13337a", "#f0f4fe", "#050300"]);
    expect(surfaces("#0e7490", "#fbbf24"), OTHER_SIDE).toEqual(["#073c4b", "#eef5f7", "#050401"]);
    expect(surfaces("#00467a", "#06304f"), OTHER_SIDE).toEqual(["#00243f", "#edf2f6", "#ffffff"]);
    expect(surfaces("#facc15", "#1e293b"), OTHER_SIDE).toEqual(["#826a0b", "#fffbef", "#ffffff"]);
  });

  it("names the five checks the same, in the same order, with the same threshold and the same consequence", () => {
    expect(
      measureColourPair("#00467a", "#ea9e18").checks.map((c) => [c.name, c.about, c.required, c.refuses]),
      OTHER_SIDE,
    ).toEqual([
      ["White text on your primary color (buttons and the active menu item)", "primary", 4.5, true],
      ["Menu text on the sidebar", "primary", 4.5, true],
      ["Your primary color as text on its own tint (links and chips)", "primary", 4.5, true],
      ["Initials on your secondary color (the avatar)", "secondary", 4.5, true],
      ["Your secondary color against the sidebar (the avatar chip and the accent rule)", "secondary", 3, false],
    ]);
  });

  it("measures the fixed ratios the web measures, to the figure it prints", () => {
    // Each row: a pair, and what the WEB's deriveCompanyChrome printed for its five checks.
    expect(figures("#facc15", "#1e293b"), OTHER_SIDE).toEqual([["1.53", false], ["2.48", false], ["1.48", false], ["14.62", true], ["2.79", false]]);
    expect(figures("#2563eb", "#f59e0b"), OTHER_SIDE).toEqual([["5.16", true], ["5.57", true], ["4.69", true], ["9.58", true], ["5.45", true]]);
    // The document baseline pair (src/utils/pdf-settings.ts): it must pass every text check.
    expect(figures("#2563eb", "#7c3aed"), OTHER_SIDE).toEqual([["5.16", true], ["5.57", true], ["4.69", true], ["5.69", true], ["2.05", false]]);
    expect(figures("#0e7490", "#fbbf24"), OTHER_SIDE).toEqual([["5.35", true], ["5.66", true], ["4.86", true], ["12.29", true], ["7.13", true]]);
    // The dashboard's default pair.
    expect(figures("#00467a", "#ea9e18"), OTHER_SIDE).toEqual([["9.73", true], ["7.50", true], ["8.64", true], ["9.21", true], ["7.06", true]]);
    // An accent lost against the sidebar: shown, never a refusal.
    expect(figures("#00467a", "#06304f"), OTHER_SIDE).toEqual([["9.73", true], ["7.50", true], ["8.64", true], ["13.60", true], ["1.16", false]]);
    // The column defaults: "nobody chose", and still a pair that can be read.
    expect(figures("#000000", "#ffffff"), OTHER_SIDE).toEqual([["21.00", true], ["9.98", true], ["17.96", true], ["20.36", true], ["21.00", true]]);
    // The pair src/utils/pdf-settings-colour-boundary.test.ts is about.
    expect(figures("#fffde0", "#fffff0"), OTHER_SIDE).toEqual([["1.03", false], ["1.80", false], ["1.02", false], ["20.19", true], ["3.76", true]]);
  });

  it("agrees at the edge, where a hair is the whole fault", () => {
    // The mid grey and the dusty rose the web's own comments name: 4.47 and 4.49 on white, refused.
    expect(figures("#777777", "#777777"), OTHER_SIDE).toEqual([["4.47", false], ["5.09", true], ["4.12", false], ["4.62", true], ["2.39", false]]);
    expect(figures("#b45a78", "#b45a78"), OTHER_SIDE).toEqual([["4.49", false], ["5.13", true], ["4.11", false], ["4.61", true], ["2.40", false]]);
    // The last grey that passes all three, and the first that does not: the web prints 4.54 for
    // #707070 on its own tint and 4.47 for #717171.
    expect(colourRefusals("primary", "#707070"), OTHER_SIDE).toEqual([]);
    expect(colourRefusals("primary", "#717171"), OTHER_SIDE).toEqual([
      "Your primary color as text on its own tint (links and chips) measures 4.47:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.",
    ]);
  });

  it("truncates rather than rounds, and judges on the figure that is shown", () => {
    expect(formatRatio(4.496), OTHER_SIDE).toBe("4.49");
    expect(formatRatio(4.5), OTHER_SIDE).toBe("4.50");
    expect(formatRatio(21), OTHER_SIDE).toBe("21.00");
    for (const c of measureColourPair("#767676", "#777777").checks) {
      expect(c.passes, c.name).toBe(Number(formatRatio(c.ratio)) >= c.required);
    }
  });

  it("refuses in the same sentence, word for word", () => {
    // lib/company-colours.test.ts, "refuses a light primary by name, with the measured ratio".
    expect(measureColourPair("#facc15", "#1e293b").refusals, OTHER_SIDE).toEqual([
      "White text on your primary color (buttons and the active menu item) measures 1.53:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.",
      "Menu text on the sidebar measures 2.48:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.",
      "Your primary color as text on its own tint (links and chips) measures 1.48:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.",
    ]);
    expect(
      refusalSentence({ name: "X", ratio: 3.999, required: 4, passes: false, refuses: true, about: "secondary" }),
      OTHER_SIDE,
    ).toBe("X measures 3.99:1. It needs at least 4.00:1 to be read, so this secondary color cannot be saved.");
  });

  it("never refuses for the accent: its text is whichever of white and ink reads", () => {
    // The web sweeps the same cube (steps of 15, and the mid grey that caught the first ink).
    const steps = Array.from({ length: 18 }, (_, i) => i * 15);
    const hex = (n: number) => n.toString(16).padStart(2, "0");
    const all = ["#777777"];
    for (const r of steps) for (const g of steps) for (const b of steps) all.push(`#${hex(r)}${hex(g)}${hex(b)}`);
    let worst = { secondary: "", ratio: Infinity };
    for (const secondary of all) {
      const rgb = parseHex(secondary);
      const ratio = contrastRatio(inkOnAccent(rgb), rgb);
      if (ratio < worst.ratio) worst = { secondary, ratio };
    }
    expect(Number(formatRatio(worst.ratio)), worst.secondary).toBeGreaterThanOrEqual(4.5);
    expect(colourRefusals("secondary", worst.secondary)).toEqual([]);
  });
});

describe("a colour is judged alone, because every check that refuses reads one colour", () => {
  /*
   * enterColour measures a colour without its partner (ANY_PARTNER in the module). That is only
   * honest while no refusing check reads both colours. This proves it against the pair measurement
   * rather than assuming it: the refusals a pair gets are exactly the refusals its two halves get
   * alone, whatever the other half is.
   */
  const colours = ["#000000", "#ffffff", "#facc15", "#777777", "#717171", "#00467a", "#fffde0", "#06304f", "#b45a78", "#2563eb"];

  it("gives a pair exactly the refusals of its two halves, for every partner", () => {
    for (const primary of colours) {
      for (const secondary of colours) {
        expect(measureColourPair(primary, secondary).refusals, `${primary} ${secondary}`).toEqual([
          ...colourRefusals("primary", primary),
          ...colourRefusals("secondary", secondary),
        ]);
      }
    }
  });

  it("has exactly one check that reads both, and that one never refuses", () => {
    const moved = (a: ReturnType<typeof measureColourPair>, b: ReturnType<typeof measureColourPair>) =>
      a.checks.filter((c, i) => c.ratio !== b.checks[i].ratio).map((c) => [c.about, c.refuses]);
    // Change only the secondary: nothing about the primary moves.
    expect(moved(measureColourPair("#00467a", "#ea9e18"), measureColourPair("#00467a", "#06304f")).filter(([about]) => about === "primary")).toEqual([]);
    // Change only the primary: the one secondary check that moves is the graphic one.
    expect(moved(measureColourPair("#00467a", "#ea9e18"), measureColourPair("#facc15", "#ea9e18")).filter(([about]) => about === "secondary")).toEqual([
      ["secondary", false],
    ]);
  });
});

describe("the door: enterColour", () => {
  it("refuses anything that is not # and six hex digits, in the one sentence", () => {
    for (const bad of ["#fff", "#FFF", "red", "0e7490", "#0e749", "#0e74900", "#ggghhh", "rgb(1,2,3)", "", "  ", null, undefined, 7, {}]) {
      expect(enterColour("primary", bad), String(bad)).toEqual({ ok: false, refusals: [HEX_COLOUR_SENTENCE] });
      expect(enterColour("secondary", bad), String(bad)).toEqual({ ok: false, refusals: [HEX_COLOUR_SENTENCE] });
      expect(isHexColour(bad), String(bad)).toBe(false);
    }
  });

  it("accepts either case and answers in lower case", () => {
    expect(enterColour("primary", "#0E7490")).toEqual({ ok: true, value: "#0e7490" });
    expect(enterColour("secondary", "  #FBBF24 ")).toEqual({ ok: true, value: "#fbbf24" });
  });

  it("refuses an unreadable primary with one sentence per failed check", () => {
    expect(enterColour("primary", "#FFFDE0")).toEqual({
      ok: false,
      refusals: [
        "White text on your primary color (buttons and the active menu item) measures 1.03:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.",
        "Menu text on the sidebar measures 1.80:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.",
        "Your primary color as text on its own tint (links and chips) measures 1.02:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.",
      ],
    });
  });

  it("judges a colour in the role it is given: the same value is an accent that can be saved", () => {
    expect(enterColour("secondary", "#fffde0")).toEqual({ ok: true, value: "#fffde0" });
  });

  it("is the same door as a zod field: the same refusals, as issues on the field", () => {
    const schema = colourField("primary").nullable().optional();
    expect(schema.parse("#0E7490")).toBe("#0e7490");
    expect(schema.parse(null)).toBeNull();
    expect(schema.parse(undefined)).toBeUndefined();
    const short = schema.safeParse("#fff");
    expect(short.success).toBe(false);
    expect(short.error?.issues.map((i) => i.message)).toEqual([HEX_COLOUR_SENTENCE]);
    const pale = schema.safeParse("#fffde0");
    expect(pale.error?.issues.map((i) => i.message)).toEqual((enterColour("primary", "#fffde0") as { refusals: string[] }).refusals);
  });
});

describe("a failed graphic check is reported and does not refuse", () => {
  it("lets the pair in and says what will be hard to pick out", () => {
    expect(enterColour("primary", "#00467a").ok).toBe(true);
    expect(enterColour("secondary", "#06304f").ok).toBe(true);
    expect(colourPairWarnings("#00467A", "#06304F")).toEqual([
      "Your secondary color against the sidebar (the avatar chip and the accent rule) measures 1.16:1. It is easy to pick out from 3.00:1. It can still be saved.",
    ]);
  });

  it("says nothing about a pair with nothing wrong, or about half a pair", () => {
    expect(colourPairWarnings("#00467a", "#ea9e18")).toEqual([]);
    expect(colourPairWarnings("#00467a", null)).toEqual([]);
    expect(colourPairWarnings(null, null)).toEqual([]);
    expect(colourPairWarnings("#fff", "#06304f")).toEqual([]);
  });
});

describe("one spelling of the rule in the API", () => {
  /*
   * "One validator; a colour that enters anywhere passes the same door." Before this there were
   * four spellings of the shape and three sentences in this repository. This reads the source so a
   * fifth cannot arrive quietly: no non-test file outside the module may carry a hex-colour regex or
   * either of the retired sentences.
   */
  // It reads every source file, so it has the time the architecture tests give themselves: on a
  // machine that is also running the gate the default five seconds is not enough, and a timeout is
  // not a finding.
  it("leaves no second hex-colour pattern and no retired sentence in src", { timeout: 120_000 }, async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const root = path.resolve(__dirname, "..", "..", "..");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
          const rel = path.relative(root, full).replace(/\\/g, "/");
          if (rel === "src/areas/platform/company-colours.ts") continue;
          const text = fs.readFileSync(full, "utf8");
          // A regex literal for a hex colour: "#" then a hex character class with a {6} or {3} count.
          if (/#\(?\[[^\]]*a-f[^\]]*\]\{[36]\}/i.test(text)) offenders.push(`${rel}: a hex-colour pattern of its own`);
          if (text.includes("Invalid color hex")) offenders.push(`${rel}: "Invalid color hex"`);
          if (text.includes("must be a hex color like")) offenders.push(`${rel}: "must be a hex color like"`);
          if (text.includes("A color must be written as #")) offenders.push(`${rel}: its own copy of HEX_COLOUR_SENTENCE`);
        }
      }
    };
    walk(path.join(root, "src"));
    expect(
      offenders,
      `${offenders.join("; ")}. A colour enters through enterColour / colourField in src/areas/platform/company-colours.ts and nowhere else.`,
    ).toEqual([]);
  });
});
