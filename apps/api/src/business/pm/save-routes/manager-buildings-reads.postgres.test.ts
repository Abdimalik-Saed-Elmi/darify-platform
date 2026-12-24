/**
 * WHAT A MANAGER READS IS OF THE BUILDINGS HE MANAGES, ON A REAL POSTGRESQL, through the real gateway. Hassan manages Hodan and
 * Yusuf manages Bakara, of one Company; the same read is asked as each of them and as the administrator, who reads the whole
 * Company.
 *
 * The rows are src/test-support/reports-and-portals-seed.ts and two batches of SMS more: one to Bakara, and one to the whole
 * Company that reached a Tenant of each Building.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import { expect } from "vitest";
import { hexId } from "@/test-support/pg-race";
import { day, proveSaveRoutes, type Actor, type SaveRouteApp } from "@/test-support/pg-save-routes";
import { ADMIN, AMINA, BAKARA, BATCH, C, MANAGER, OTHER_MANAGER, seed } from "@/test-support/reports-and-portals-seed";

const TO_BAKARA = hexId(0x8903);
const TO_EVERYONE = hexId(0x8904);

async function withBatches(app: SaveRouteApp): Promise<void> {
  await seed(app);
  const batch = { company_id: C, message_body: "Water is off", sender_id_snapshot: "HAMAR", created_by_id: ADMIN.id };
  await app.insert("sms_batch", { ...batch, id: TO_BAKARA, building_id: BAKARA, recipient_scope: "BUILDING_TENANTS", recipient_count: 7, created_at: day("2026-12-08") });
  await app.insert("sms_batch", { ...batch, id: TO_EVERYONE, recipient_scope: "ALL_TENANTS", recipient_count: 9, created_at: day("2026-12-09") });
  // Its message to Amina, a Tenant of Hodan: it names no Building, as a batch to the whole Company does not.
  await app.insert("sms_message", { id: hexId(0x9421), company_id: C, batch_id: TO_EVERYONE, user_id: AMINA.id, to_phone: "252615550100", body: "Water is off", sender_id: "HAMAR", status: "DELIVERED", source: "BULK", created_by_id: ADMIN.id, created_at: day("2026-12-09") });
}

const read = async (app: SaveRouteApp, actor: Actor, path: string) => {
  const answer = await app.request(actor, "GET", path);
  expect(answer.status, answer.text).toBe(200);
  return answer;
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
        const batches = async (actor: Actor, path: string) => {
          const { body } = await read(app, actor, path);
          return (body?.data.recentBatches ?? body?.data).map((b: { id: string }) => b.id);
        };
        expect(await batches(ADMIN, "/admin/sms/analytics?days=40")).toEqual([TO_EVERYONE, TO_BAKARA, BATCH.rent]);
        // The batch to everyone holds a message to a Tenant of Hodan, and none to one of Bakara.
        expect(await batches(MANAGER, "/manager/sms/analytics?days=40")).toEqual([TO_EVERYONE, BATCH.rent]);
        expect(await batches(OTHER_MANAGER, "/manager/sms/analytics?days=40")).toEqual([TO_BAKARA]);
        for (const manager of [MANAGER, OTHER_MANAGER]) {
          expect(await batches(manager, "/manager/sms/analytics?days=40")).toEqual(await batches(manager, "/manager/sms/batches"));
        }
      },
    },
  ],
});
