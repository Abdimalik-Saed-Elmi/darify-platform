import { readFileSync } from "node:fs";
import path from "node:path";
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

  it("no seed file holds a phone number of its own: only the placeholder", () => {
    // A number with its country's code, or nine digits as a mobile number in Somalia has them; spaces, dots and dashes between them count too.
    const PHONE = /\+\d(?:[ .()-]*\d){6,}|(?<![\d.-])(?:(?:00)?252[ .-]?)?0?[679](?:[ .-]?\d){8}(?!\d)/g;
    expect("+252 60 000 0000, 252600000000, 060-000-0000, 600000000".match(PHONE)).toHaveLength(4);
    const files = ["src/prisma/demo-company.ts", "src/prisma/demo-seed-guard.ts", "scripts/seed-demo-company.ts", "scripts/upgrade-xamar-demo.ts"];
    const found = files.flatMap((f) => readFileSync(path.join(__dirname, "../..", f), "utf8").match(PHONE) ?? []);
    expect(found).toEqual([PLACEHOLDER_PHONE]);
  });
});
