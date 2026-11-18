import { describe, expect, it } from "vitest";

import { canonicalize } from "./canonical";
import { FROZEN_NOW_ISO } from "./controls";

/**
 * R3: A PROVIDER REFERENCE GENERATED AT THE FROZEN INSTANT IS MASKED, AND NOTHING ELSE IS.
 *
 * `waafipay.service.ts` builds its invoice id as `${Date.now()}${Math.floor(Math.random() * 100)}`.
 * Under the harness the clock is frozen, so the leading milliseconds are constant and the tail comes
 * from the seeded `Math.random` stream that the whole run shares. Any change anywhere that draws one
 * more random number moves those ids, and the golden master then reports a difference in a file where
 * no figure moved - which happened three times on 18 November 2026, each time answered by recording a
 * sha that was going to move again.
 *
 * So the value is masked. The danger of masking is the opposite one: a rule that quietly swallows a
 * real figure. These cases exist to hold both edges - what it must catch, and what it must not.
 */
const FROZEN_MS = Date.parse(FROZEN_NOW_ISO);
const run = (value: unknown) => canonicalize(value, new Map());

describe("the canonicaliser masks a provider reference, and only that", () => {
  it("PLANTED: the frozen instant canonical.ts copies is the one the controls install", () => {
    /*
     * THE JOIN. `canonical.ts` writes the frozen instant out rather than importing it, because that
     * import closed a cycle - controls reaches canonical - and ts-node answered "Cannot access
     * 'controls_1' before initialization", which killed the entire golden-master run before it wrote
     * a single file.
     *
     * A copied constant drifts, and if this one drifts the mask silently stops matching: the ids come
     * back into the baseline and start moving again on every unrelated change, which is the whole
     * problem it was added to end. So the two are held together here, the same way this repository
     * joins the two catch-up label maps and the two lists of quota basis names. A test may import
     * both modules; canonical.ts may not.
     */
    const masked = run({ invoiceId: `${FROZEN_MS}7` });
    expect(masked.json, "the rule is built from the instant the controls actually freeze").toContain("providerRef#frozen");
  });

  it("PLANTED: the two shapes that generator emits are masked", () => {
    // Math.floor(Math.random() * 100) is 0..99, so one or two digits follow the milliseconds.
    for (const tail of ["0", "7", "13", "99"]) {
      const { json, report } = run({ invoiceId: `${FROZEN_MS}${tail}` });
      expect(json, `tail ${tail}`).toContain("providerRef#frozen");
      expect(json, `tail ${tail}`).not.toContain(tail === "0" ? `${FROZEN_MS}0` : `${FROZEN_MS}${tail}`);
      expect(report.providerRefs).toBe(1);
    }
  });

  it("PLANTED: the reference the provider call actually asserts is NOT masked", () => {
    /*
     * referenceId, the amount, the currency and the description are ours - they say what we asked the
     * provider to do, and they are the reason this file is in the golden master at all.
     */
    const { json, report } = run({
      referenceId: "INV-00000d61-m8e9j1c0",
      amount: 1100,
      currency: "USD",
      description: "Invoice INV-25-000001",
    });
    expect(json).toContain("INV-00000d61-m8e9j1c0");
    expect(json).toContain("1100");
    expect(json).toContain("Invoice INV-25-000001");
    expect(report.providerRefs).toBe(0);
  });

  it("PLANTED: a number that merely looks big is left alone", () => {
    /*
     * The rule is anchored on the frozen instant, not on a digit count, so it cannot reach a figure.
     * A money amount in minor units, a long account number, a different instant's milliseconds and
     * three digits of tail all stay exactly as they are.
     */
    const cases = [
      String(FROZEN_MS),                 // the instant itself, with no tail
      `${FROZEN_MS}123`,                 // three digits: not what that generator emits
      `${FROZEN_MS - 1}42`,              // a DIFFERENT instant - a real clock would give these
      "1742288400000000",                // longer, no boundary
      "57000000000",                     // a value in thousandths
      "9007199254740993",                // past a safe integer
    ];
    for (const v of cases) {
      const { json, report } = run({ anything: v });
      expect(json, v).toContain(v);
      expect(report.providerRefs, v).toBe(0);
    }
  });

  it("PLANTED: masking is by VALUE, so the same reference is masked wherever it appears", () => {
    const ref = `${FROZEN_MS}42`;
    const { json, report } = run({ request: { invoiceId: ref }, reply: { invoiceId: ref }, note: "unrelated" });
    expect(json.match(/providerRef#frozen/g) ?? []).toHaveLength(2);
    expect(json).toContain("unrelated");
    expect(report.providerRefs).toBe(2);
  });
});
