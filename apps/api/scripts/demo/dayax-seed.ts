/**
 * The Dayax Apartments story (Brief 16): the little that must exist BEFORE January 2026. Run once after
 * `npm run demo:reset` (same DEMO_* env vars), before the click-through (scripts/demo/dayax-click.cjs):
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/demo/dayax-seed.ts
 *
 * The story is told in its own demo Company, "Dayax Holdings", whose books start on 1 January 2026 (the
 * owner's ruling: the proof page says Jan to Mar and the client's paper says March, so the sale must be
 * dated in March, and a deposit cannot be dated before the Books Start Date). The first demo Company
 * (Hamar Homes: its data, dates and logins) is not touched. This seed adds, through the same services the
 * first Company's seed uses (src/prisma/demo-company.ts, scripts/demo/seed-three-lines.ts):
 *
 *   - the Company, an active Membership on the Enterprise Plan (all three businesses), its Settings;
 *   - Entitlements for Association Management and Real Estate (through the Entitlement service);
 *   - an administrator, a second administrator (who clears a hold if one is ever raised) and a building
 *     manager, Hassan, each with a login; the administrators each get a Person, as the first seed does;
 *   - the Books Start Date 2026-01-01, two Cash & Bank accounts with their Opening Balances dated in
 *     December 2025 and confirmed, two payment methods, the unit types the building screen offers;
 *   - the four buyers as recorded Persons, because no screen records a Person who owns nothing yet
 *     (the handover dialog gives a login to an EXISTING Person; the committee picker and the offer form only pick).
 *
 * Everything from "Register Dayax Apartments" on is clicked. Every login ends @dayaxholdings.test and has the
 * same password as the first Company's (DEMO_PASSWORD). The four buyers' OWNER logins are made by the
 * handover dialog during the click-through (first name.last name@dayaxholdings.test).
 *
 * It writes through the services, never a collection directly (Company, logins, unit types and payment
 * methods are plain set-up records no service builds, as in the first seed). Idempotent: a Company with the same
 * e-mail is reused, a buyer already recorded (same national id) is left alone. The ids are printed and
 * saved to .demo/dayax-state.json.
 */
import fs from "fs";
import path from "path";
import { applyDemoEnv, DEMO_DIR, demoDatabaseUrl } from "./env";

applyDemoEnv("seed");

export const DAYAX_COMPANY = {
  name: "Dayax Holdings",
  code: "DX",
  email: "info@dayaxholdings.test",
  booksStartDate: "2026-01-01",
  openingDate: "2025-12-28",
} as const;

/** One scheme: every login of the Dayax company is <name>@dayaxholdings.test. */
export const DAYAX_LOGINS = {
  admin: "ahmed@dayaxholdings.test",
  secondAdmin: "yusuf.admin@dayaxholdings.test",
  manager: "hassan.manager@dayaxholdings.test",
} as const;

export const DAYAX_BUYERS = [
  { key: "hodan", name: "Hodan Cumar", nationalId: "DX-1001", phone: "+252615551001" },
  { key: "cali", name: "Cali Nuur", nationalId: "DX-1002", phone: "+252615551002" },
  { key: "zahra", name: "Zahra Maxamed", nationalId: "DX-1003", phone: "+252615551003" },
  { key: "faarax", name: "Faarax Yuusuf", nationalId: "DX-1004", phone: "+252615551004" },
] as const;

const PHONE = "+252616666886";

async function main(): Promise<void> {
  const { decideDemoSeedRun } = await import("../../src/prisma/demo-seed-guard");
  const decision = decideDemoSeedRun({ databaseUrl: demoDatabaseUrl(), productionUrl: undefined, confirmed: true, allowRemote: false });
  if (!decision.ok) throw new Error(`refused: ${decision.reason}`);

  const prisma = (await import("../../src/lib/prisma")).default as any;
  const bcrypt = (await import("bcryptjs")).default;
  const { DEMO_PASSWORD } = await import("../../src/prisma/demo-company");
  const { PLATFORM_STAFF_EMAIL } = await import("./seed-three-lines");
  const { createPerson } = await import("../../src/areas/core/person.service");
  const { setEntitlement } = await import("../../src/areas/platform/entitlements/entitlement.service");
  const { setBooksStartDate } = await import("../../src/services/books/accounting.service");
  const { confirmOpeningBalances } = await import("../../src/services/books/opening-balances.service");
  const { postCashAndBankOpening } = await import("../../src/services/books/event-postings.service");
  const { postOpeningBalance, withCashAndBankTransaction } = await import("../../src/services/financial/cash-and-bank-posting.service");
  const { registerBooksModulePorts } = await import("../../src/routes/books-module-ports");
  registerBooksModulePorts(); // the same composition root src/index.ts uses; the Opening Balances read stock and shop through it

  const stateFile = path.join(DEMO_DIR, "dayax-state.json");
  const buyers: Record<string, { personId: string; name: string }> = {};
  try {
    let company = await prisma.company.findFirst({ where: { email: DAYAX_COMPANY.email }, select: { id: true } });
    if (!company) {
      const taken = await prisma.user.findMany({ where: { email: { in: Object.values(DAYAX_LOGINS) } }, select: { email: true } });
      if (taken.length) throw new Error(`These logins already exist: ${taken.map((u: { email: string }) => u.email).join(", ")}; nothing was changed`);
      const platform = await prisma.user.findFirst({ where: { email: PLATFORM_STAFF_EMAIL }, select: { id: true } });
      if (!platform) throw new Error(`no platform staff login (${PLATFORM_STAFF_EMAIL}): run \`npm run demo:reset\` first`);

      // ---------------------------------------------------------------- Company, Membership, Settings
      console.log(`  creating ${DAYAX_COMPANY.name}`);
      company = await prisma.company.create({
        data: {
          name: DAYAX_COMPANY.name,
          businessType: "PROPERTY_MANAGEMENT",
          code: DAYAX_COMPANY.code,
          phone: PHONE,
          email: DAYAX_COMPANY.email,
          country: "Somalia",
          city: "Mogadishu",
          address: "Hodan Road, Hamar Weyne, Mogadishu",
          currency: "USD",
          timezone: "Africa/Mogadishu",
          maxBuildings: 5,
          primaryColor: "#0E7490",
        },
        select: { id: true },
      });
      const C: string = company.id;
      // As the first seed: the Enterprise Plan, else the highest active Plan, else a free "Demo" Plan.
      const plan =
        (await prisma.subscriptionPlan.findFirst({ where: { name: "Enterprise", isActive: true, isDeleted: false } })) ??
        (await prisma.subscriptionPlan.findFirst({ where: { isActive: true, isDeleted: false }, orderBy: { sortOrder: "desc" } })) ??
        (await prisma.subscriptionPlan.create({ data: { name: "Demo", monthlyPrice: 0, setupPrice: 0, maxBuildings: 5, maxUnits: -1, maxStaffUsers: -1, sortOrder: 99 } }));
      // The subscription starts in the month before the books do (December 2025) and runs past the story's last month.
      const membership = await prisma.companyMembership.create({
        data: { companyId: C, planId: plan.id, startDate: new Date(Date.UTC(2025, 11, 1)), endDate: new Date(Date.UTC(2027, 11, 31)), status: "ACTIVE" },
      });
      await prisma.company.update({ where: { id: C }, data: { currentPlanId: plan.id, currentMembershipId: membership.id } });
      console.log(`    Plan: ${plan.name}`);
      await prisma.companySettings.create({ data: { companyId: C, invoiceDueDay: 5, rentReminderDays: [7, 3, 1], leaseExpiryReminderDays: [60, 30, 7] } });

      // ---------------------------------------------------------------- Logins
      const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
      const admin = await prisma.user.create({ data: { email: DAYAX_LOGINS.admin, password: passwordHash, name: "Ahmed", role: "ADMIN", phone: PHONE, companyId: C }, select: { id: true } });
      const second = await prisma.user.create({
        data: { email: DAYAX_LOGINS.secondAdmin, password: passwordHash, name: "Yusuf Omar Geedi", role: "ADMIN", phone: PHONE, companyId: C, isActive: true },
        select: { id: true },
      });
      // A hold is cleared only by a login linked to a Person, and never by anyone who touched the deal (as seed-three-lines.ts).
      await createPerson(prisma, { companyId: C, origin: "RECORDED", identity: { name: "Ahmed", phone: PHONE }, userId: admin.id });
      await createPerson(prisma, { companyId: C, origin: "RECORDED", identity: { name: "Yusuf Omar Geedi", phone: PHONE }, userId: second.id });
      // Hassan, as the Staff screen makes a manager with Login Access on: a MANAGER login and its Employee. No building yet:
      // the click-through assigns Dayax Apartments to him (step 14).
      const hassan = await prisma.user.create({
        data: { companyId: C, email: DAYAX_LOGINS.manager, name: "Hassan Abdi Warsame", password: passwordHash, role: "MANAGER", phone: PHONE, isActive: true },
        select: { id: true },
      });
      await prisma.employee.create({
        data: {
          companyId: C,
          fullName: "Hassan Abdi Warsame",
          employeeCode: "DX-001",
          role: "MANAGER",
          phone: PHONE,
          emergencyContactPhone: PHONE,
          joiningDate: new Date(Date.UTC(2025, 11, 1, 9)),
          email: DAYAX_LOGINS.manager,
          loginEnabled: true,
          userId: hassan.id,
        },
      });

      // ---------------------------------------------------------------- Entitlements: Association Management and Real Estate
      for (const capability of ["assoc", "sales"] as const) {
        const r = await setEntitlement(
          {
            companyId: C,
            capability,
            status: "active",
            source: "manual_override",
            reason: `Demo: ${capability === "assoc" ? "Association Management" : "Real Estate"} switched on for ${DAYAX_COMPANY.name} by platform staff`,
            actor: { userId: platform.id, role: "GLOBAL_ADMIN" },
          },
          prisma as never,
        );
        console.log(`    Entitlement: ${capability} is ${r.entitlement.status}`);
      }

      // ---------------------------------------------------------------- Books Start Date, Cash & Bank, Opening Balances
      await setBooksStartDate(C, DAYAX_COMPANY.booksStartDate);
      console.log(`    Books Start Date ${DAYAX_COMPANY.booksStartDate}`);
      const openingDate = new Date(`${DAYAX_COMPANY.openingDate}T09:00:00.000Z`);
      const run = <T>(work: (tx: any) => Promise<T>) => withCashAndBankTransaction(work, { client: prisma });
      for (const spec of [
        { name: "Premier Bank", code: "PREMIER", type: "BANK", bankName: "Premier Bank", accountNumber: "2201-339-0045", opening: 20000 },
        { name: "Cash box", code: "CASH", type: "CASH", bankName: null, accountNumber: null, opening: 1500 },
      ]) {
        // As the Cash & Bank screen does: the account, its Opening Balance, its Ledger Account.
        await run(async (tx) => {
          const account = await tx.account.create({ data: { companyId: C, name: spec.name, code: spec.code, type: spec.type, bankName: spec.bankName, accountNumber: spec.accountNumber } });
          const opened = await postOpeningBalance(tx, { companyId: C, accountId: account.id, openingBalance: spec.opening, openingDate });
          await postCashAndBankOpening(tx, { companyId: C, accountId: account.id, accountName: spec.name, amount: opened.balance, openingDate, recordedById: admin.id });
        });
      }
      await run((tx) => confirmOpeningBalances(tx, C, { memo: "Balances carried over from the old books" }, { createdById: admin.id }));
      console.log("    Opening Balances confirmed");
      for (const name of ["Cash", "Bank transfer"]) await prisma.paymentMethod.create({ data: { companyId: C, name } });
      // The unit types the first Company has (the building screen's auto-generated flats are typed from them).
      for (const t of [
        { name: "2+1", rooms: 2, bathrooms: 1, kitchens: 1, unitSizeSm: 85, serviceChargeRate: 20 },
        { name: "3+1", rooms: 3, bathrooms: 2, kitchens: 1, unitSizeSm: 120, serviceChargeRate: 30 },
        { name: "4+1", rooms: 4, bathrooms: 3, kitchens: 1, unitSizeSm: 165, serviceChargeRate: 40 },
        { name: "Shop", rooms: 1, bathrooms: 0, kitchens: 0, unitSizeSm: 40, serviceChargeRate: 15 },
      ]) {
        await prisma.unitType.create({ data: { companyId: C, ...t } });
      }
    } else {
      console.log(`  ${DAYAX_COMPANY.name} already exists (${company.id}); only the buyers are checked`);
    }
    const companyId: string = company.id;

    // ---------------------------------------------------------------- the four buyers, as recorded Persons
    for (const b of DAYAX_BUYERS) {
      const existing = await prisma.person.findFirst({ where: { companyId, nationalId: b.nationalId, isDeleted: false }, select: { id: true } });
      const personId: string =
        existing?.id ??
        (await createPerson(prisma, { companyId, origin: "RECORDED", identity: { name: b.name, phone: b.phone, idType: "NATIONAL_ID", nationalId: b.nationalId } }));
      buyers[b.key] = { personId, name: b.name };
      console.log(`  ${existing ? "already recorded" : "recorded"}: ${b.name} (${b.nationalId}) ${personId}`);
    }
    // A fresh seed starts the click-through from its first step.
    fs.mkdirSync(DEMO_DIR, { recursive: true });
    fs.writeFileSync(
      stateFile,
      JSON.stringify({ seededAt: new Date().toISOString(), companyId, companyName: DAYAX_COMPANY.name, booksStartDate: DAYAX_COMPANY.booksStartDate, logins: DAYAX_LOGINS, buyers }, null, 2) + "\n",
      "utf8",
    );
    console.log(`  saved ${stateFile}`);
    // Browser sessions kept by the click-through belong to the database that was just wiped.
    for (const f of fs.readdirSync(DEMO_DIR)) if (/^dayax-session-.*\.json$/.test(f)) fs.rmSync(path.join(DEMO_DIR, f), { force: true });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
