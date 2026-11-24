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

  it("print none of the predecessor's contacts; the footer shows placeholders until the owner supplies Sukaan's (Brief 15 E)", () => {
    for (const def of defs) {
      expect(def.htmlBody).not.toMatch(/0771993322|0771993311|skyport|Enza Home|Wabari/i);
      expect(def.htmlBody).toContain("[phone to be supplied]");
      expect(def.htmlBody).toContain("[e-mail to be supplied]");
      expect(def.htmlBody).toContain("[postal address to be supplied]");
      // The upgrade test in ensureDefaultPlatformEmailTemplates() rewrites a row holding these, so the defaults must not.
      expect(def.htmlBody).not.toMatch(/Welcome aboard|Account access|emailShell/);
    }
  });

  it("carry the version marker that the one-time upgrade tests, so stored templates are not rewritten on every read", () => {
    expect(PLATFORM_EMAIL_TEMPLATE_VERSION_MARKER).toMatch(/^sukaan-platform-email-v\d+$/);
    for (const def of defs) expect(def.htmlBody).toContain(PLATFORM_EMAIL_TEMPLATE_VERSION_MARKER);
  });
});
