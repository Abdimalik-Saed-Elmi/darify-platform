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
import { ADMIN, AMINA, BAKARA, BATCH, C, CALI, HODAN, MANAGER, OTHER_MANAGER, seed, TENANT } from "@/test-support/reports-and-portals-seed";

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
        const messages = async (actor: Actor, batchId: string) => idsOf((await read(app, actor, `/manager/sms/messages?batchId=${batchId}`)).body?.data).sort();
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
  ],
});
