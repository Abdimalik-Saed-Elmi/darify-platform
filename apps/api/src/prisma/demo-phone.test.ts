import { describe, expect, it } from "vitest";
import { normalizeWhatsAppPhone } from "@/services/integration/whatsapp.client";
import { normalizeSmsPhone } from "@/services/sms/hormuud.client";
import { normalizeWaafiPhoneNumber } from "@/services/waafipay.service";
import { demoPhone, PLACEHOLDER_PHONE } from "./demo-seed-guard";
import { validatePhone as validateInForms } from "@/lib/utils";
import { validatePhone } from "@/utils/validators";

describe("the demo seeds' phone number", () => {
  it("is the setting when it is set, and the placeholder when it is not", () => {
    expect(demoPhone("+252000000001")).toBe("+252000000001");
    expect(demoPhone(" +252000000001 ")).toBe("+252000000001");
    expect(demoPhone("")).toBe(PLACEHOLDER_PHONE);
    expect(demoPhone("  ")).toBe(PLACEHOLDER_PHONE);
  });

  it("refuses a setting that is not a phone number", () => {
    expect(() => demoPhone("Ahmed")).toThrow("DEMO_SEED_PHONE is not a phone number");
  });

  it("the placeholder passes every check of a number the app makes, and keeps its form", () => {
    expect([validatePhone(PLACEHOLDER_PHONE), validateInForms(PLACEHOLDER_PHONE)]).toEqual([true, true]);
    for (const normal of [normalizeSmsPhone, normalizeWaafiPhoneNumber, normalizeWhatsAppPhone]) expect(normal(PLACEHOLDER_PHONE)).toBe("252000000000");
  });
});
