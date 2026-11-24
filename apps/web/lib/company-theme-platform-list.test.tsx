import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CompanyThemeDots } from "@/app/dashboard/global/(pages)/companies/_components/CompanyThemeDots";
import { COMPANY_DEFAULT_PRIMARY, COMPANY_DEFAULT_SECONDARY } from "./company-colours";

/**
 * THE PLATFORM'S COMPANY LIST SHOWS WHAT THE CLIENT SEES - asserted on the rendered output, because
 * a text assertion was not enough (the owner, 18 November 2026, 21:10 §3: "the platform reads it
 * from the same place - one source for both").
 *
 * WHY THIS FILE EXISTS, written down because it is the second notch on the same rule. The claim
 * "this list reads the company's colour through the one function the dashboard paints through"
 * started as `toContain("chosenCompanyColours")`, which a plant satisfied with the IMPORT while the
 * component decided the pair itself. Tightened to the call's text, a reviewer then satisfied THAT
 * with a dead `void chosenCompanyColours(primary, secondary);` line above a re-implementation, and
 * eleven tests passed. So "an import is not a use" became "the call text must appear", which is
 * still not "the value decides the answer".
 *
 * Only rendering closes it: give the component a pair the dashboard would refuse and look at the
 * swatch that comes out. No re-implementation can pass this, however it is spelled, because the
 * assertion is about the colour on the page.
 *
 * It renders with renderToStaticMarkup, as components/ui/country-phone-field.test.tsx does: the
 * vitest environment is node, and this component needs no DOM.
 */

const html = (primaryColor?: string | null, secondaryColor?: string | null) =>
  renderToStaticMarkup(<CompanyThemeDots primaryColor={primaryColor} secondaryColor={secondaryColor} />);

/** The colours actually painted, in the order the two swatches are drawn. */
const swatches = (markup: string) =>
  [...markup.matchAll(/background-color:\s*([^";]+)/g)].map((m) => m[1].trim().toLowerCase());

describe("the swatches are the colours the client's own dashboard wears", () => {
  it("a readable chosen pair is shown as chosen", () => {
    const markup = html("#0e7490", "#fbbf24");
    expect(swatches(markup)).toEqual(["#0e7490", "#fbbf24"]);
    expect(markup).toContain("Own dashboard colors: #0e7490 and #fbbf24");
  });

  it("AN UNREADABLE PAIR SHOWS THE DEFAULT, because that is what the dashboard paints", () => {
    // #facc15 with white text measures 1.53:1 and is refused on the company's own settings screen,
    // so no dashboard wears it. A list that drew it would be showing a colour nobody sees.
    const markup = html("#facc15", "#1e293b");
    expect(swatches(markup)).toEqual([COMPANY_DEFAULT_PRIMARY, COMPANY_DEFAULT_SECONDARY]);
    expect(markup).toContain("cannot be read on a dashboard");
    expect(markup).toContain("#facc15");
  });

  it("the column defaults mean nobody chose, and show the default without an excuse", () => {
    const markup = html("#000000", "#FFFFFF");
    expect(swatches(markup)).toEqual([COMPANY_DEFAULT_PRIMARY, COMPANY_DEFAULT_SECONDARY]);
    expect(markup).toContain("has not chosen its own");
  });

  it("the default pair, saved back unchanged, is not a choice either", () => {
    const markup = html(COMPANY_DEFAULT_PRIMARY, COMPANY_DEFAULT_SECONDARY);
    expect(swatches(markup)).toEqual([COMPANY_DEFAULT_PRIMARY, COMPANY_DEFAULT_SECONDARY]);
  });

  it("nothing stored shows the default", () => {
    expect(swatches(html(null, null))).toEqual([COMPANY_DEFAULT_PRIMARY, COMPANY_DEFAULT_SECONDARY]);
    expect(swatches(html(undefined, undefined))).toEqual([COMPANY_DEFAULT_PRIMARY, COMPANY_DEFAULT_SECONDARY]);
  });

  it("an unparseable value shows the default and is not mistaken for a choice", () => {
    expect(swatches(html("red", "blue"))).toEqual([COMPANY_DEFAULT_PRIMARY, COMPANY_DEFAULT_SECONDARY]);
    // #fff is valid CSS and the dashboard still cannot paint it: six digits or nothing.
    expect(swatches(html("#fff", "#000000"))).toEqual([COMPANY_DEFAULT_PRIMARY, COMPANY_DEFAULT_SECONDARY]);
  });

  /*
   * THE FIFTH STATE, AT A SCREEN. It was pinned at the function and at neither screen - in the file
   * whose own header argues that only rendering closes this class of claim. A reviewer said so, and
   * this is the case that covers what it was warning about: both screens had grown their own
   * `stored.primary || stored.secondary`, and neither copy was covered.
   *
   * What a secondary-only record renders, measured rather than assumed: the colour that IS set, in
   * both orders. I could not reproduce an empty "()" from either screen before the change - the `||`
   * was the right way round in both copies - so what this pins is that it can no longer GO wrong,
   * now that neither screen works it out.
   */
  it("only one colour set: the default swatches, and the sentence names the colour that is set", () => {
    const onlyPrimary = html("#0e7490", null);
    expect(swatches(onlyPrimary)).toEqual([COMPANY_DEFAULT_PRIMARY, COMPANY_DEFAULT_SECONDARY]);
    expect(onlyPrimary).toContain("Only one of the two colors is set");
    expect(onlyPrimary).toContain("(#0e7490)");

    const onlySecondary = html(null, "#fbbf24");
    expect(swatches(onlySecondary)).toEqual([COMPANY_DEFAULT_PRIMARY, COMPANY_DEFAULT_SECONDARY]);
    expect(onlySecondary).toContain("Only one of the two colors is set");
    expect(onlySecondary).toContain("(#fbbf24)");

    // The one thing that must never reach a person: empty brackets where a colour should be.
    for (const markup of [onlyPrimary, onlySecondary]) expect(markup).not.toContain("record ()");
  });

  /*
   * AND THE LABEL IS REALLY IN THE OUTPUT, which is the quiet reason the cases above work at all:
   * renderToStaticMarkup does not render a CLOSED radix tooltip, so every `toContain` on a sentence
   * here is reading the visually-hidden span and nothing else. Reverting it to an aria-label on the
   * trigger reddened nothing before this case existed - a residual a reviewer noted rather than
   * blocked - and the swatches must stay decoration, or a screen reader hears two colours twice.
   */
  it("carries its sentence as real text, and the swatches stay decoration", () => {
    const markup = html("#0e7490", "#fbbf24");
    expect(markup).toContain('class="sr-only"');
    expect(markup).not.toContain("aria-label");
    expect(markup.match(/aria-hidden="true"/g) ?? []).toHaveLength(2);
  });
});
