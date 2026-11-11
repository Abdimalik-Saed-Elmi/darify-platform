import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CountryPhoneField } from "./country-phone-field";

describe("CountryPhoneField", () => {
  it("shows Somalia as the default country when none is chosen", () => {
    const html = renderToStaticMarkup(<CountryPhoneField country="" phone="" onChange={() => {}} />);
    expect(html).toContain("Somalia (+252)");
    expect(html).toContain('type="tel"');
  });
  it("shows an existing number untouched", () => {
    const html = renderToStaticMarkup(<CountryPhoneField country="Kenya" phone="+254712345678" onChange={() => {}} />);
    expect(html).toContain("Kenya (+254)");
    expect(html).toContain('value="+254712345678"');
  });
});
