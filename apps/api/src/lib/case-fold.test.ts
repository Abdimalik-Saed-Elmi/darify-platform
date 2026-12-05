/*
 * Ticket 64: the case fold's exact outputs, including every character the measurement found at the
 * boundary between Unicode FULL case conversion and SIMPLE case folding. These are the cases that
 * `scripts/m2/measure-case-fold.mjs` compares against a real mongod; this file pins them without
 * needing a database, so a regression shows up in the unit suite rather than only in a lane run.
 */
import { describe, expect, it } from "vitest";
import { caseFold, caseFoldedContains, caseFoldOrNull } from "./case-fold";

describe("caseFold", () => {
  it("folds ASCII, which is the part COLLATE \"C\" would have handled anyway", () => {
    expect(caseFold("BECO Hardware")).toBe("beco hardware");
    expect(caseFold("beco hardware")).toBe("beco hardware");
  });

  it("folds the accented case COLLATE \"C\" stops folding - the regression this exists to undo", () => {
    expect(caseFold("Ömer")).toBe(caseFold("ömer"));
    expect(caseFold("ÄÉÖ")).toBe("äéö");
    // "Ömer" DOES contain "öm"; "Özdemir" does not - it contains "öz". Written out because the
    // first version of this test asserted the wrong pair and the assertion, not the fold, was wrong.
    expect(caseFoldedContains("Ömer Supplies", "öm")).toBe(true);
    expect(caseFoldedContains("ömer Supplies", "ÖM")).toBe(true);
    expect(caseFoldedContains("Özdemir", "öz")).toBe(true);
    expect(caseFoldedContains("Özdemir", "öm")).toBe(false);
  });

  /*
   * THE REASON PLAIN toLowerCase() IS NOT ENOUGH. Both of these are already lower case, so
   * toLowerCase() leaves them - and MongoDB matches them against their folded form.
   */
  it("folds a character that is already lower case but folds to something else", () => {
    expect(caseFold("ſ")).toBe("s"); // LONG S -> s
    expect(caseFoldedContains("ſomething", "s")).toBe(true);
    expect(caseFold("ς")).toBe("σ"); // GREEK FINAL SIGMA -> SIGMA
    expect(caseFold("Σ")).toBe("σ");
    expect(caseFoldedContains("ς", "σ")).toBe(true);
    expect(caseFoldedContains("Σ", "ς")).toBe(true);
  });

  /*
   * THE REASON toUpperCase().toLowerCase() ALONE IS NOT ENOUGH either: these four have a FULL case
   * conversion that is multi-character or language-sensitive, and MongoDB uses SIMPLE folding. Each
   * must come back UNCHANGED (or at its simple fold), not at its full conversion.
   */
  it("pins the four characters where full conversion and simple folding disagree", () => {
    expect(caseFold("ß")).toBe("ß"); // SHARP S stays: full upper would be "SS"
    expect(caseFoldedContains("ß", "ss")).toBe(false);
    expect(caseFold("ẞ")).toBe("ß"); // CAPITAL SHARP S folds to SHARP S
    expect(caseFoldedContains("ẞ", "ß")).toBe(true);
    expect(caseFold("ı")).toBe("ı"); // DOTLESS I stays: full upper would be "I"
    expect(caseFoldedContains("ı", "i")).toBe(false);
    expect(caseFold("İ")).toBe("İ"); // CAPITAL I WITH DOT stays: full lower adds U+0307
    expect(caseFoldedContains("İ", "i")).toBe(false);
  });

  it("folds per CODE POINT, so a surrogate pair is never split", () => {
    const emoji = "😀";
    expect(caseFold(`${emoji} Emoji`)).toBe(`${emoji} emoji`);
    expect([...caseFold(emoji)].length).toBe(1);
  });

  it("is idempotent, which a companion column depends on", () => {
    for (const s of ["BECO", "Ömer", "ſ", "ς", "ß", "ẞ", "İ", "ı"]) {
      expect(caseFold(caseFold(s))).toBe(caseFold(s));
    }
  });

  it("keeps null and undefined distinguishable from the empty string", () => {
    expect(caseFoldOrNull(null)).toBeNull();
    expect(caseFoldOrNull(undefined)).toBeNull();
    expect(caseFoldOrNull("")).toBe("");
    expect(caseFoldOrNull("Ä")).toBe("ä");
  });
});
