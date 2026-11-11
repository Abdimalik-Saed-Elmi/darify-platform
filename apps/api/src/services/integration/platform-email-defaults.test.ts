import { describe, expect, it } from "vitest";
import { getPlatformDefaultTemplateDefs, PLATFORM_EMAIL_TEMPLATE_VERSION_MARKER } from "./platform-email-defaults";

describe("platform e-mail defaults (round 10 H3)", () => {
  const defs = getPlatformDefaultTemplateDefs();

  it("name Sukaan and never the predecessor or its developer", () => {
    for (const def of defs) {
      expect(def.subject).toContain("Sukaan");
      expect(def.htmlBody).toContain("Sukaan");
      expect(def.subject).not.toMatch(/SkyProperty|Sky Nova/);
      expect(def.htmlBody).not.toMatch(/SkyProperty|Sky Nova/);
      expect(def.htmlBody).toContain("© {{year}} Sukaan.");
      expect(def.htmlBody).not.toContain("{{developerLogo}}");
    }
  });

  it("carry the version marker that the one-time upgrade tests, so stored templates are not rewritten on every read", () => {
    expect(PLATFORM_EMAIL_TEMPLATE_VERSION_MARKER).toMatch(/^sukaan-platform-email-v\d+$/);
    for (const def of defs) expect(def.htmlBody).toContain(PLATFORM_EMAIL_TEMPLATE_VERSION_MARKER);
  });
});
