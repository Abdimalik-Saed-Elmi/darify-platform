import { describe, expect, it } from "vitest";
import { COUNTRIES, DEFAULT_COUNTRY_NAME, dialCodeFor, findCountry } from "./countries";
import { normalizePhone, phoneAfterCountryChange } from "./country-phone";
import { pinToText, textToPin } from "./map-picker-rules";

describe("countries", () => {
  it("lists Somalia first as the default, with no Other", () => {
    expect(COUNTRIES[0].name).toBe(DEFAULT_COUNTRY_NAME);
    expect(COUNTRIES.some((c) => c.name === "Other")).toBe(false);
    expect(COUNTRIES.length).toBeGreaterThan(190);
    expect(new Set(COUNTRIES.map((c) => c.iso)).size).toBe(COUNTRIES.length);
  });
  it("gives +252 for Somalia and keeps the stored English name", () => {
    expect(dialCodeFor("Somalia")).toBe("+252");
    expect(findCountry("somalia")?.name).toBe("Somalia");
    expect(dialCodeFor("Kenya")).toBe("+254");
    expect(dialCodeFor("Other")).toBe("");
  });
});

describe("phone follows the country (R10-C4)", () => {
  it("fills +252 when Somalia is chosen on an empty number", () => {
    expect(phoneAfterCountryChange("", "Kenya", "Somalia")).toBe("+252");
  });
  it("moves the code while the number is only the previous code", () => {
    expect(phoneAfterCountryChange("+252", "Somalia", "Kenya")).toBe("+254");
  });
  it("never touches a typed or existing number", () => {
    expect(phoneAfterCountryChange("+252615123456", "Somalia", "Kenya")).toBe("+252615123456");
    expect(phoneAfterCountryChange("0615123456", "Somalia", "Kenya")).toBe("0615123456");
  });
  it("stores the full international form", () => {
    expect(normalizePhone("0615 123 456", "Somalia")).toBe("+252615123456");
    expect(normalizePhone("615123456", "Somalia")).toBe("+252615123456");
    expect(normalizePhone("+254 712 345 678", "Somalia")).toBe("+254712345678");
    expect(normalizePhone("00254712345678", "Somalia")).toBe("+254712345678");
    expect(normalizePhone("+252", "Somalia")).toBe("");
    expect(normalizePhone("", "Somalia")).toBe("");
  });
});

describe("map picker text rules (R10-C7, C10)", () => {
  it("writes a tap as six-decimal text and wraps longitude", () => {
    expect(pinToText({ lat: 2.0469343, lng: 45.3181623 })).toEqual({ latitude: "2.046934", longitude: "45.318162" });
    expect(pinToText({ lat: 1, lng: 190 }).longitude).toBe("-170.000000");
  });
  it("reads typed coordinates back as a pin, and refuses bad or partial text", () => {
    expect(textToPin("2.0469", "45.3182")).toEqual({ lat: 2.0469, lng: 45.3182 });
    expect(textToPin("2.0469", "")).toBeNull();
    expect(textToPin("95", "45")).toBeNull();
    expect(textToPin("abc", "45")).toBeNull();
  });
});
