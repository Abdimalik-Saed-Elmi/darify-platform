/**
 * WHAT A MANAGER READS IS OF THE BUILDINGS HE MANAGES, ON A REAL POSTGRESQL, through the real gateway. Hassan manages Hodan and
 * Yusuf manages Bakara, of one Company; the same read is asked as each of them and as the administrator, who reads the whole
 * Company.
 *
 * The rows are src/test-support/reports-and-portals-seed.ts, a login for the Tenant of Bakara, and three batches of SMS: one to
 * Bakara, which reached two Tenants of Hodan; one to every Tenant, with a message in each Building; and one to
 * a Tenant of Hodan alone. The last two name no Building.
 *
 * Two of the administrator's reads are a manager's too since 25 December 2026, and Express never had his: the look of the documents he
 * prints (recorded below) and the business of a Building (recorded in lease-save-routes.postgres.test.ts, its trimming proved here).
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import path from "node:path";
import { afterEach, expect } from "vitest";
import { hexId } from "@/test-support/pg-race";
import type { ReadRouteCase } from "@/test-support/pg-read-routes";
import { day, proveSaveRoutes, type Actor, type SaveRouteApp } from "@/test-support/pg-save-routes";
import { ADMIN, AMINA, BAKARA, BATCH, C, CALI, CASH, D, D_BUILDING, D_MANAGER, HODAN, MANAGER, NIMCO, OTHER_MANAGER, seed, TENANT, UNIT } from "@/test-support/reports-and-portals-seed";

const TO_BAKARA = hexId(0x8903);
const TO_EVERYONE = hexId(0x8904);
const TO_AMINA = hexId(0x8905);
const SAMIRA = hexId(0xa131); // Bakara's Tenant, given a login
/** The messages of the three batches, by who got them. */
const SMS = { bakaraToAmina: hexId(0x9421), bakaraToCali: hexId(0x9422), everyoneToAmina: hexId(0x9423), everyoneToSamira: hexId(0x9424), toAmina: hexId(0x9425) };

async function withBatches(app: SaveRouteApp): Promise<void> {
  await seed(app);
  await app.insert("user", { id: SAMIRA, company_id: C, email: "samira@example.test", name: "Samira", role: "TENANT", is_active: true, updated_at: day("2026-11-20") });
  await app.raw.$executeRawUnsafe(`UPDATE tenant SET user_id = '${SAMIRA}' WHERE id = '${TENANT.b1}'`);
  const by = { company_id: C, created_by_id: ADMIN.id };
  for (const [id, building_id, recipient_scope, recipient_count, date] of [
    [TO_BAKARA, BAKARA, "BUILDING_TENANTS", 2, "2026-12-08"], [TO_EVERYONE, null, "ALL_TENANTS", 2, "2026-12-09"], [TO_AMINA, null, "SELECTED_USERS", 1, "2026-12-07"],
  ] as const) {
    await app.insert("sms_batch", { ...by, id, building_id, message_body: "Water is off", sender_id_snapshot: "HAMAR", recipient_scope, recipient_count, created_at: day(date) });
  }
  // A message takes its batch's Building, and none when the batch has none. The older row to Cali has none, though its batch names Bakara.
  for (const [id, batch_id, building_id, user_id, date] of [
    [SMS.bakaraToAmina, TO_BAKARA, BAKARA, AMINA.id, "2026-12-08"], [SMS.bakaraToCali, TO_BAKARA, null, CALI.id, "2026-12-08"],
    [SMS.everyoneToAmina, TO_EVERYONE, null, AMINA.id, "2026-12-09"], [SMS.everyoneToSamira, TO_EVERYONE, null, SAMIRA, "2026-12-09"], [SMS.toAmina, TO_AMINA, null, AMINA.id, "2026-12-07"],
  ] as const) {
    await app.insert("sms_message", { ...by, id, batch_id, building_id, user_id, to_phone: "252615550100", body: "Water is off", sender_id: "HAMAR", status: "DELIVERED", source: "BULK", created_at: day(date) });
  }
}

const read = async (app: SaveRouteApp, actor: Actor, path: string) => {
  const answer = await app.request(actor, "GET", path);
  expect(answer.status, answer.text).toBe(200);
  return answer;
};

const idsOf = (rows: Array<{ id: string }>) => rows.map((r) => r.id);
const batches = async (app: SaveRouteApp, actor: Actor, path: string) => {
  const { body } = await read(app, actor, path);
  return idsOf(body?.data.recentBatches ?? body?.data);
};

// This one variable only: the harness holds others for the whole file.
const released = process.env.ENABLED_MODULES;
afterEach(() => {
  if (released === undefined) delete process.env.ENABLED_MODULES;
  else process.env.ENABLED_MODULES = released;
});

/** Each Company's look of its documents: C prints its bank details and tax number, D prints neither. */
async function withDocumentLook(app: SaveRouteApp): Promise<void> {
  await withBatches(app);
  const at = { updated_at: day("2026-11-20") };
  await app.raw.$executeRawUnsafe(`UPDATE company SET registration_number = 'REG-HAMAR' WHERE id = '${C}'`);
  await app.raw.$executeRawUnsafe(`UPDATE company SET registration_number = 'REG-BANADIR' WHERE id = '${D}'`);
  await app.insert("company_pdf_settings", { id: C, company_id: C, pdf_tax_id: "TAX-HAMAR", pdf_bank_details: "Hamar Bank 0001", pdf_show_tax_id: true, pdf_show_bank_details: true, ...at });
  await app.insert("company_pdf_settings", { id: D, company_id: D, pdf_tax_id: "TAX-BANADIR", pdf_bank_details: "Banadir Bank 0002", pdf_show_tax_id: false, pdf_show_bank_details: false, ...at });
}
const DOCUMENT_LOOK: ReadRouteCase = {
  route: "GET /settings/pdf/context",
  mounts: ["manager"],
  asks: [
    { why: "the look of his Company's documents" },
    { why: "a manager of another Building of the Company is given the same", actor: OTHER_MANAGER },
    { why: "another Company's manager is given his own Company's, without what it does not print", actor: D_MANAGER },
    { why: "another Company named in the query changes nothing", query: `companyId=${D}` },
    { why: "an admin is refused", actor: ADMIN },
    { why: "a Tenant is refused", actor: AMINA },
    { why: "an Owner is refused", actor: NIMCO },
    { why: "nobody signed in", actor: null },
  ],
};

/** The reports whose rows belong to a Building, over the last quarter where the report takes days. */
const QUARTER = "from=2026-10-01&to=2026-12-31";
const REPORTS: Record<string, string> = {
  "utility-profit": "fromMonth=2026-10&toMonth=2026-12",
  ...Object.fromEntries([
    "communication/sms-delivery", "communication/sms-failed", "communication/sms-by-building", "communication/rent-reminder-effectiveness", "communication/sms-export",
    "dashboard-financials", "maintenance-summary", "rent-collection", "expenses", "occupancy-vacancy", "maintenance-costs", "monthly-income", "overdue", "outstanding",
    "occupancy", "lease-analytics", "expense-analysis", "building-performance",
  ].map((report) => [report, QUARTER])),
};

/** Where a report has one figure that adds up over the Buildings: that figure. */
const AMOUNT: Record<string, (data: any) => number> = {
  "utility-profit": (d) => d.rows.length,
  "communication/sms-delivery": (d) => d.counts.total,
  "communication/sms-failed": (d) => d.pagination.total,
  "communication/sms-by-building": (d) => d.rows.length,
  "rent-collection": (d) => d.kpis.totalRent,
  expenses: (d) => d.grandTotal,
  overdue: (d) => d.totalOutstanding,
  "building-performance": (d) => d.length,
};

/** Hassan is made a manager of Bakara too. */
const manageBoth = (app: SaveRouteApp) =>
  app.insert("staff_assignment", { id: hexId(0x5f01), company_id: C, user_id: MANAGER.id, building_id: BAKARA, role: "MANAGER", is_active: true, updated_at: day("2026-11-20") });

proveSaveRoutes({
  name: "manager_buildings",
  group: /^POST \/api\/v1\/admin\/sms\/bulk$/,
  mounts: { admin: { actor: ADMIN, strangers: [] }, manager: { actor: MANAGER, strangers: [] } },
  seed: withDocumentLook,
  reads: { recording: path.join(__dirname, "__recordings__", "manager-buildings-reads.json"), cases: [DOCUMENT_LOOK] },
  cases: [],
  named: { "POST /api/v1/admin/sms/bulk": "Asked in auth-users-save-routes.postgres.test.ts; this file asks reads only." },
  also: [
    {
      title: "the look of the documents: a manager is given the bank details and the tax number only while the Company prints them; the administrator always is",
      async run(app) {
        const look = async (actor: Actor, mount: string) => (await read(app, actor, `/${mount}/settings/pdf/context`)).body?.data;
        const whole = await look(ADMIN, "admin");
        expect(whole).toMatchObject({ companyName: "Hamar Homes", bankDetails: "Hamar Bank 0001", taxId: "TAX-HAMAR", registrationNumber: "REG-HAMAR" });
        expect(await look(MANAGER, "manager")).toEqual(whole);
        for (const [column, field, show] of [["pdf_show_bank_details", "bankDetails", "bankDetails"], ["pdf_show_tax_id", "taxId", "taxId"]] as const) {
          await app.raw.$executeRawUnsafe(`UPDATE company_pdf_settings SET ${column} = false WHERE company_id = '${C}'`);
          const switchedOff = await look(ADMIN, "admin");
          expect(switchedOff[field]).toBe(whole[field]);
          expect(await look(MANAGER, "manager")).toEqual({ ...switchedOff, [field]: null, show: { ...switchedOff.show, [show]: false } });
          await app.raw.$executeRawUnsafe(`UPDATE company_pdf_settings SET ${column} = true WHERE company_id = '${C}'`);
        }
      },
    },
    {
      title: "the businesses of a Building: a manager is given Property Management's periods alone, without the landlord and the Units' ids, even where he was let into the other two Modules",
      async run(app) {
        process.env.ENABLED_MODULES = "assoc,sales";
        const at = { updated_at: day("2026-11-20") };
        const ofHodan = { company_id: C, building_id: HODAN, ...at };
        for (const [i, capability] of (["assoc", "sales"] as const).entries()) {
          await app.insert("platform_entitlements", { id: hexId(0x5f10 + i), company_id: C, capability, source: "plan", status: "active", starts_on: day("2026-01-01"), ...at });
          await app.insert("platform_user_module_access", { id: hexId(0x5f20 + i), company_id: C, user_id: MANAGER.id, capability, granted: true, changed_by_user_id: ADMIN.id, ...at });
        }
        const [ENDED, OPEN] = [hexId(0x5f31), hexId(0x5f32)];
        await app.insert("pm_building_attachments", { ...ofHodan, id: ENDED, effective_from: day("2025-01-01"), effective_to: day("2025-06-01"), open_slot: ENDED });
        await app.insert("pm_building_attachments", { ...ofHodan, id: OPEN, effective_from: day("2026-01-01"), open_slot: "OPEN", owner_origin: "RECORDED" });
        await app.insert("pm_building_owners", { ...ofHodan, id: hexId(0x5f33), owner_person_id: NIMCO.id, effective_from: day("2026-01-01"), open_slot: "OPEN" });
        await app.insert("pm_rental_units", { id: hexId(0x5f34), company_id: C, unit_id: UNIT.h1, effective_from: day("2026-01-01"), ...at });
        await app.insert("sales_building_attachments", { ...ofHodan, id: hexId(0x5f35), effective_from: day("2024-01-01"), effective_to: day("2024-06-01"), open_slot: hexId(0x5f35), sell_mode: "WHOLE", capacity: "PRINCIPAL", cost_minor: 9_000_000, currency: "USD" });
        await app.insert("assoc_associations", { id: hexId(0x5f36), company_id: C, name: "Hodan Association", ...at });
        await app.insert("assoc_building_attachments", { ...ofHodan, id: hexId(0x5f37), association_id: hexId(0x5f36), effective_from: day("2024-06-01"), effective_to: day("2024-12-01"), open_slot: hexId(0x5f37), voting_rule: "BY_QUOTA" });

        const admins = (await read(app, ADMIN, `/admin/buildings/${HODAN}/businesses`)).body?.data;
        expect(admins.businesses.map((b: { business: string; periods: unknown[] }) => [b.business, b.periods.length])).toEqual([["sales", 1], ["assoc", 1], ["pm", 2]]);
        expect(admins.businesses[2].periods[1]).toMatchObject({ ownerPersonId: NIMCO.id, ownerName: "Nimco", unitIds: [UNIT.h1] });

        const his = await read(app, MANAGER, `/manager/buildings/${HODAN}/businesses`);
        expect(his.body?.data).toEqual({
          building: { id: HODAN, name: "Hodan Towers" },
          businesses: [{
            business: "pm", name: "Property Management", use: "full",
            periods: [
              { id: ENDED, effectiveFrom: "2025-01-01T00:00:00.000Z", effectiveTo: "2025-06-01T00:00:00.000Z", unitCount: 0 },
              { id: OPEN, effectiveFrom: "2026-01-01T00:00:00.000Z", effectiveTo: null, unitCount: 1 },
            ],
          }],
        });
        for (const [actor, building] of [[OTHER_MANAGER, HODAN], [D_MANAGER, HODAN], [MANAGER, BAKARA], [MANAGER, D_BUILDING]] as const) {
          const refused = await app.request(actor, "GET", `/manager/buildings/${building}/businesses`);
          expect([refused.status, refused.body?.code, refused.body?.data]).toEqual([403, "BUILDING_ACCESS_DENIED", undefined]);
        }
      },
    },
    {
      title: "whom a request may be given to: the staff a manager reads with his Building are the people the administrator's list of its logins has",
      async run(app) {
        const at = { updated_at: day("2026-11-20") };
        const people = [["Active", {}, {}], ["Switched off", { is_active: false }, {}], ["Deleted", { is_deleted: true }, {}], ["No longer there", {}, { is_active: false }], ["Of another Company", { company_id: D }, {}]] as const;
        for (const [i, [name, login, assignment]] of people.entries()) {
          const id = hexId(0xa140 + i);
          await app.insert("user", { id, company_id: C, email: `staff${i}@example.test`, name, role: "MANAGER", is_active: true, ...at, ...login });
          await app.insert("staff_assignment", { id: hexId(0x5f40 + i), company_id: C, user_id: id, building_id: HODAN, role: "MANAGER", is_active: true, ...at, ...assignment });
        }
        const admins = (await read(app, ADMIN, `/admin/branches/${HODAN}/users`)).body?.data.users.map((u: { name: string }) => u.name).sort();
        expect(admins).toEqual(["Active", "Hassan", "Switched off"]);
        const his = (await read(app, MANAGER, `/manager/buildings/${HODAN}`)).body?.data.staffAssignments.map((a: { user: { name: string } }) => a.user.name).sort();
        expect(his).toEqual(admins);
      },
    },
    {
      title: "SMS analytics: the recent batches of a manager are those of his Buildings, as his list of batches has them; the administrator's are all",
      async run(app) {
        expect(await batches(app, ADMIN, "/admin/sms/analytics?days=40")).toEqual([TO_EVERYONE, TO_BAKARA, TO_AMINA, BATCH.rent]);
        // The batch to everyone holds a message to a Tenant of each Building, so both managers read it.
        for (const [manager, his] of [[MANAGER, [TO_EVERYONE, TO_AMINA, BATCH.rent]], [OTHER_MANAGER, [TO_EVERYONE, TO_BAKARA]]] as const) {
          expect(await batches(app, manager, "/manager/sms/analytics?days=40")).toEqual(his);
          expect(await batches(app, manager, "/manager/sms/batches")).toEqual(his);
          expect(await batches(app, manager, "/manager/communication")).toEqual(his);
        }
      },
    },
    {
      title: "SMS as a manager: a message or a batch that names a Building is that Building's alone, whoever received it; one that names none is his by its recipient",
      async run(app) {
        const messages = async (actor: Actor, batchId: string) => {
          const { body } = await read(app, actor, `/manager/sms/messages?batchId=${batchId}`);
          const ids = idsOf(body?.data).sort();
          expect(body?.pagination.total).toBe(ids.length);
          return ids;
        };
        expect(await messages(MANAGER, TO_BAKARA)).toEqual([]);
        expect(await messages(OTHER_MANAGER, TO_BAKARA)).toEqual([SMS.bakaraToAmina, SMS.bakaraToCali]);
        expect(await messages(MANAGER, TO_EVERYONE)).toEqual([SMS.everyoneToAmina]);
        expect(await messages(OTHER_MANAGER, TO_EVERYONE)).toEqual([SMS.everyoneToSamira]);
        // Beside the batches, the counts: the seed's three messages of Hodan and one of Bakara, and those above.
        const total = async (actor: Actor) => (await read(app, actor, "/manager/sms/analytics?days=40")).body?.data.total;
        expect([await total(MANAGER), await total(OTHER_MANAGER)]).toEqual([5, 4]);
        expect((await read(app, MANAGER, "/manager/sms/batches")).text).not.toContain("Bakara Plaza");
      },
    },
    {
      title: "SMS as a manager: the Building named by a message alone, and by a batch alone, is enough to keep it to that Building",
      async run(app) {
        const [named, inHodan] = [hexId(0x9426), hexId(0x9427)];
        const to = { company_id: C, created_by_id: ADMIN.id, user_id: AMINA.id, to_phone: "252615550100", body: "Water is off", sender_id: "HAMAR", status: "DELIVERED", source: "BULK", created_at: day("2026-12-08") };
        // A message to a Tenant of Hodan that names Bakara and has no batch; and one that names Hodan, in the batch of Bakara.
        await app.insert("sms_message", { ...to, id: named, building_id: BAKARA });
        await app.insert("sms_message", { ...to, id: inHodan, building_id: HODAN, batch_id: TO_BAKARA });
        const messages = async (actor: Actor) => idsOf((await read(app, actor, "/manager/sms/messages")).body?.data);
        expect(await messages(MANAGER)).not.toContain(named);
        expect(await messages(OTHER_MANAGER)).toContain(named);
        expect(await messages(MANAGER)).toContain(inHodan);
        expect(await batches(app, MANAGER, "/manager/sms/batches")).not.toContain(TO_BAKARA);
      },
    },
    // Each of the two manages one Building, so his whole report is the administrator's report of that Building.
    ...Object.entries(REPORTS).map(([report, dates]) => ({
      title: `the report ${report}: a manager's holds his Buildings only, and a Building he does not manage is refused`,
      async run(app: SaveRouteApp) {
        const ofOne = async (buildingId: string) => (await read(app, ADMIN, `/admin/reports/${report}?${dates}&buildingId=${buildingId}`)).text;
        const [whole, hodan, bakara] = [(await read(app, ADMIN, `/admin/reports/${report}?${dates}`)).text, await ofOne(HODAN), await ofOne(BAKARA)];
        expect(new Set([whole, hodan, bakara]).size).toBe(3);
        for (const [manager, his, own, other] of [[MANAGER, HODAN, hodan, BAKARA], [OTHER_MANAGER, BAKARA, bakara, HODAN]] as const) {
          expect((await read(app, manager, `/manager/reports/${report}?${dates}`)).text).toBe(own);
          expect((await read(app, manager, `/manager/reports/${report}?${dates}&buildingId=${his}`)).text).toBe(own);
          const refused = await app.request(manager, "GET", `/manager/reports/${report}?${dates}&buildingId=${other}`);
          expect([refused.status, refused.body?.code]).toEqual([403, "BUILDING_ACCESS_DENIED"]);
          const foreign = await app.request(manager, "GET", `/manager/reports/${report}?${dates}&buildingId=${D_BUILDING}`);
          expect(foreign.status).toBe(404);
        }
      },
    })),
    // Hassan manages both Buildings here: his report holds the two, and one of them when he names it.
    ...Object.entries(REPORTS).map(([report, dates]) => ({
      title: `the report ${report}: a manager of two Buildings reads both, or the one he names`,
      async run(app: SaveRouteApp) {
        await manageBoth(app);
        const ask = (actor: Actor, mount: string, more = "") => read(app, actor, `/${mount}/reports/${report}?${dates}${more}`);
        const [both, hodan, bakara] = [await ask(MANAGER, "manager"), await ask(ADMIN, "admin", `&buildingId=${HODAN}`), await ask(ADMIN, "admin", `&buildingId=${BAKARA}`)];
        expect((await ask(MANAGER, "manager", `&buildingId=${HODAN}`)).text).toBe(hodan.text);
        expect((await ask(MANAGER, "manager", `&buildingId=${BAKARA}`)).text).toBe(bakara.text);
        expect([hodan.text, bakara.text]).not.toContain(both.text);
        const amount = AMOUNT[report];
        if (amount) expect(amount(both.body?.data)).toBeCloseTo(amount(hodan.body?.data) + amount(bakara.body?.data), 2);
      },
    })),
    {
      title: "the report tenant-statement: another Company's Building is refused with 403, and a Building of his does not narrow it",
      async run(app) {
        const ask = (more: string) => app.request(MANAGER, "GET", `/manager/reports/tenant-statement?${QUARTER}&tenantId=${TENANT.h1}${more}`);
        const foreign = await ask(`&buildingId=${D_BUILDING}`);
        expect([foreign.status, foreign.body?.code]).toEqual([403, "BUILDING_ACCESS_DENIED"]);
        await manageBoth(app);
        const whole = await ask("");
        expect(whole.status, whole.text).toBe(200);
        // The Tenant is in Hodan and not in Bakara.
        for (const his of [HODAN, BAKARA]) expect((await ask(`&buildingId=${his}`)).text).toBe(whole.text);
      },
    },
    ...["tenant-history", "tenant-statement"].map((report) => ({
      title: `the report ${report}: a manager's is of a Tenant of his Buildings, and a Building he does not manage is refused`,
      async run(app: SaveRouteApp) {
        for (const [manager, his, tenant, other, stranger] of [[MANAGER, HODAN, TENANT.h1, BAKARA, TENANT.b1], [OTHER_MANAGER, BAKARA, TENANT.b1, HODAN, TENANT.h1]] as const) {
          const ask = (query: string) => app.request(manager, "GET", `/manager/reports/${report}?${QUARTER}&${query}`);
          expect((await ask(`tenantId=${tenant}`)).status).toBe(200);
          expect((await ask(`tenantId=${tenant}&buildingId=${his}`)).status).toBe(200);
          for (const query of [`tenantId=${stranger}`, `tenantId=${tenant}&buildingId=${other}`]) {
            const refused = await ask(query);
            expect([refused.status, refused.body?.code], query).toEqual([403, "BUILDING_ACCESS_DENIED"]);
          }
        }
      },
    })),
    {
      title: "the Account Statement and the stock valuation carry no Building: a manager gets the whole Company's, as the administrator does",
      async run(app) {
        for (const report of [`account-statement?accountId=${CASH.bank}&${QUARTER}`, "stock-valuation?asOf=2026-12-10"]) {
          const whole = (await read(app, ADMIN, `/admin/reports/${report}`)).text;
          for (const manager of [MANAGER, OTHER_MANAGER]) expect((await read(app, manager, `/manager/reports/${report}`)).text).toBe(whole);
        }
      },
    },
  ],
});
