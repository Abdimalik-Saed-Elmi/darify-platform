/**
 * WHAT A MANAGER READS IS OF THE BUILDINGS HE MANAGES, ON A REAL POSTGRESQL, through the real gateway. Hassan manages Hodan and
 * Yusuf manages Bakara, of one Company; the same read is asked as each of them and as the administrator, who reads the whole
 * Company.
 *
 * The rows are src/test-support/reports-and-portals-seed.ts, a login for the Tenant of Bakara, and three batches of SMS: one to
 * Bakara, which reached two Tenants of Hodan; one to every Tenant, with a message in each Building; and one to
 * a Tenant of Hodan alone. The last two name no Building.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import { expect } from "vitest";
import { hexId } from "@/test-support/pg-race";
import { day, proveSaveRoutes, type Actor, type SaveRouteApp } from "@/test-support/pg-save-routes";
import { ADMIN, AMINA, BAKARA, BATCH, C, CALI, CASH, D_BUILDING, HODAN, MANAGER, OTHER_MANAGER, seed, TENANT } from "@/test-support/reports-and-portals-seed";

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
  mounts: { admin: { actor: ADMIN, strangers: [] } },
  seed: withBatches,
  cases: [],
  named: { "POST /api/v1/admin/sms/bulk": "Asked in auth-users-save-routes.postgres.test.ts; this file asks reads only." },
  also: [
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
