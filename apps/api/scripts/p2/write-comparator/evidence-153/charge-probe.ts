/*
 * #153 (P3-1, M4) - WHAT A COMPANY IS CHARGED, WITH LIVE OVERRIDES, ON A REAL DATABASE. Evidence, not a tool: run by
 * docs/docs/findings/P3-01-overrides/as-run.sh against the lane's database once per arm, after the comparator.
 *
 *   SUKAAN_DB=postgres DATABASE_URL_POSTGRES=... npx ts-node -r tsconfig-paths/register --transpile-only \
 *     scripts/p2/write-comparator/evidence-153/charge-probe.ts <out.json>
 *   SUKAAN_DB=mongo DATABASE_URL=...            (the same, on the MongoDB arm)
 *
 * The two charge paths stay on Express and read what a Company pays from ONE function, companyBillingPicture
 * (company-override.service.ts): MembershipController.createSubscriptionPaymentIntent (:302) and
 * PlatformWaafiPayController (:62, which then asks a phone through WaafiPay and so is not called here: it reads the
 * same `picture.effectiveMonthly`). This drives the first through the REAL client of the arm, on the fixture's
 * Company (Hamar Homes):
 *   1. the picture as it stands;
 *   2. three LIVE overrides written through the client IN ITS OWN SPELLING (DISCOUNT_AMOUNT, DISCOUNT_PERCENT,
 *      EXTRA_BUILDINGS on PostgreSQL - what the PostgreSQL client accepts and hands back - the lower-case spelling on
 *      MongoDB): 10 off, 20 per cent off, one more building;
 *   3. the picture again: each override counted (discountAmount + 10, discountPercent + 20, extraBuildingsGranted + 1)
 *      and effectiveMonthly what the owner's order gives from the picture's own pinned figures - plan, plus buildings
 *      over the allowance at the pinned rate, less the per cent, less the money, never below zero;
 *   4. THE CHARGE: createSubscriptionPaymentIntent answers 201 and the PlatformPayment it wrote is for exactly that
 *      discounted amount;
 * then everything it wrote is deleted and the counts read back. Before #153's fix the PostgreSQL arm fails step 3:
 * the three rows are ignored and the Company is charged full price. THE VERDICT IS THE EXIT CODE: 0 = every step as
 * stated; 1 = one was not; 2 = it could not run.
 */
import fs from "fs";
import prisma from "@/lib/prisma";
import { companyBillingPicture } from "@/services/company-override.service";
import { createSubscriptionPaymentIntent } from "@/controller/global/billing/MembershipController";

const OUT = process.argv[2];
const arm = process.env.SUKAAN_DB === "postgres" ? "postgres" : "mongo";
const db = prisma as unknown as Record<string, any>;
const round2 = (n: number) => Math.round(n * 100) / 100;
const REASON = "P3-01 charge probe";

async function main() {
  const steps: Array<Record<string, unknown>> = [];
  let ok = true;
  const expect = (name: string, cond: boolean, detail: Record<string, unknown>) => {
    steps.push({ step: name, asStated: cond, ...detail });
    if (!cond) ok = false;
  };

  const company = await db.company.findFirst({ where: { name: "Hamar Homes" }, select: { id: true } });
  if (!company) throw new Error("the fixture's Hamar Homes is not in this database");
  const overridesBefore = await db.companyOverride.count({ where: { companyId: company.id } });
  const paymentsBefore = await db.platformPayment.count({ where: { companyId: company.id } });

  const before = await companyBillingPicture(company.id);
  const pick = (p: typeof before) => ({
    buildingsUsed: p.buildingsUsed, buildingAllowance: p.buildingAllowance, extraBuildingsGranted: p.extraBuildingsGranted, buildingsOverAllowance: p.buildingsOverAllowance,
    extraBuildingCharge: p.extraBuildingCharge, discountAmount: p.discountAmount, discountPercent: p.discountPercent, effectiveMonthly: p.effectiveMonthly,
  });
  expect("1 the picture as it stands: a pinned version", Boolean(before.plan && before.plan.version !== null && before.pinned), { pinned: before.pinned, picture: pick(before) });

  const kinds = arm === "postgres" ? { amount: "DISCOUNT_AMOUNT", percent: "DISCOUNT_PERCENT", grant: "EXTRA_BUILDINGS" } : { amount: "discount_amount", percent: "discount_percent", grant: "extra_buildings" };
  const startsOn = new Date(Date.now() - 86_400_000);
  const written: string[] = [];
  let paymentId: string | null = null;
  try {
    for (const data of [
      { kind: kinds.amount, amount: 10 },
      { kind: kinds.percent, percent: 20 },
      { kind: kinds.grant, buildings: 1 },
    ]) {
      const row = await db.companyOverride.create({ data: { companyId: company.id, startsOn, endsOn: null, reason: REASON, revokedAt: null, revokedById: null, revokedReason: null, ...data }, select: { id: true, kind: true } });
      written.push(row.id);
    }
    const stored =
      arm === "postgres"
        ? ((await db.$queryRawUnsafe(`SELECT kind::text AS kind FROM company_override WHERE id = ANY($1::text[]) ORDER BY kind::text`, written)) as Array<{ kind: string }>).map((r) => r.kind)
        : null;

    const after = await companyBillingPicture(company.id);
    const p = after.pinned!;
    const allowance = p.maxBuildings < 0 ? -1 : Math.max(0, p.maxBuildings + after.extraBuildingsGranted);
    const over = p.maxBuildings < 0 ? 0 : Math.max(0, after.buildingsUsed - allowance);
    const base = round2(p.monthlyPrice + round2(over * p.pricePerExtraBuilding));
    const expected = Math.max(0, round2(round2(base * (1 - Math.min(after.discountPercent, 100) / 100)) - after.discountAmount));
    /*
     * WITHIN A CENT, AND WHY (#153, found by this probe on the measurement run): the picture's discountAmount is the
     * unrounded sum of the live amounts passed through round2 for display, while effectiveMonthly subtracts the
     * UNROUNDED sum. A sub-cent amount left by the comparator's grant-sub-cent-amount scenario (0.005) makes the sum
     * 30.505 then 40.505, and round2 gives 30.51 then 40.5 (binary floating point), so the displayed figures move by
     * 9.99, and an expectation recomputed from them can be a cent off the charge. The charge itself is asserted to
     * the cent in step 4; here a cent of display rounding is allowed and recorded.
     */
    const cent = (a: number, b: number) => Math.abs(a - b) <= 0.01 + 1e-9;
    expect("3 each live override counted, in the client's spelling, and the bill is the owner's order", (
      cent(after.discountAmount - before.discountAmount, 10) &&
      round2(after.discountPercent - before.discountPercent) === 20 &&
      after.extraBuildingsGranted - before.extraBuildingsGranted === 1 &&
      cent(after.effectiveMonthly, expected) &&
      after.effectiveMonthly < before.effectiveMonthly
    ), { displayedDiscountMoved: round2(after.discountAmount - before.discountAmount), centOfDisplayRounding: after.effectiveMonthly !== expected, written: kinds, storedKinds: stored, picture: pick(after), expectedEffectiveMonthly: expected, overridesReturned: after.overrides.filter((o) => o.reason === REASON).map((o) => o.kind).sort() });

    let status = 0;
    let body: { data?: { id?: string; amount?: number } } = {};
    const res = { status(s: number) { status = s; return this; }, json(b: unknown) { body = b as typeof body; return this; } };
    await createSubscriptionPaymentIntent({ params: { id: company.id }, body: {} } as never, res as never);
    paymentId = body?.data?.id ?? null;
    const row = paymentId ? await db.platformPayment.findUnique({ where: { id: paymentId }, select: { amount: true, discountAmount: true, status: true, type: true } }) : null;
    expect("4 THE CHARGE: the payment intent is for the discounted amount", status === 201 && row?.amount === after.effectiveMonthly, { status, payment: row, effectiveMonthly: after.effectiveMonthly });
  } finally {
    if (paymentId) await db.platformPayment.delete({ where: { id: paymentId } });
    for (const id of written) await db.companyOverride.delete({ where: { id } });
  }
  const overridesAfter = await db.companyOverride.count({ where: { companyId: company.id } });
  const paymentsAfter = await db.platformPayment.count({ where: { companyId: company.id } });
  expect("5 put back: the three overrides and the payment deleted", overridesAfter === overridesBefore && paymentsAfter === paymentsBefore, { overridesBefore, overridesAfter, paymentsBefore, paymentsAfter });

  const report = { probe: "p3-01-charge-probe", arm, verdict: ok ? "PASS" : "FAIL", exitCode: ok ? 0 : 1, steps };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n", "utf8");
  await db.$disconnect();
  process.exit(ok ? 0 : 1);
}

if (!OUT) {
  console.error("usage: charge-probe.ts <out.json>");
  process.exit(2);
}
main().catch(async (e) => {
  fs.writeFileSync(OUT, JSON.stringify({ probe: "p3-01-charge-probe", arm, verdict: "COULD NOT RUN", exitCode: 2, error: String(e?.stack ?? e) }, null, 2) + "\n", "utf8");
  await db.$disconnect().catch(() => undefined);
  process.exit(2);
});
