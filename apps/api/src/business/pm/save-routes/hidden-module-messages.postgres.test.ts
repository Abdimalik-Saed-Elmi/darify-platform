/**
 * THE MESSAGES OF A MODULE THAT IS SWITCHED OFF ARE LEFT OUT, ON A REAL POSTGRESQL, through the real gateway, of these reads: the
 * administrator's communication monitor and alerts, and the SMS block of his dashboard; the SMS messages, batches and analytics
 * of the administrator and of a manager; a manager's communication summary; and four SMS reports (delivery, failed, by Building,
 * export) of both. Switched on again, they are all there.
 *
 * The rows are src/test-support/reports-and-portals-seed.ts and, of the association Module, a levy reminder that failed, a batch of
 * two reminders to Hodan, and a batch of Hodan that holds one reminder and one message of property management.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import { afterEach, expect } from "vitest";
import { hexId } from "@/test-support/pg-race";
import { day, proveSaveRoutes, type Actor, type SaveRouteApp } from "@/test-support/pg-save-routes";
import { ADMIN, BATCH, C, HODAN, MANAGER, seed } from "@/test-support/reports-and-portals-seed";

const OF_LEVIES = hexId(0x8906);
const MIXED = hexId(0x8907);
const EMPTY = hexId(0x8908); // asked for, and no message in it yet
const LEVY = { alone: hexId(0x9431), first: hexId(0x9432), second: hexId(0x9433), mixed: hexId(0x9434) };
const RENT = hexId(0x9435);
const LEVIES = Object.values(LEVY);

async function withLevyReminders(app: SaveRouteApp): Promise<void> {
  await seed(app);
  const by = { company_id: C, building_id: HODAN, created_by_id: ADMIN.id };
  for (const [id, date] of [[OF_LEVIES, "2026-12-06"], [MIXED, "2026-12-07"], [EMPTY, "2026-12-08"]] as const) {
    await app.insert("sms_batch", { ...by, id, message_body: "Your levy is due", sender_id_snapshot: "HAMAR", recipient_scope: "BUILDING_TENANTS", recipient_count: 2, created_at: day(date) });
  }
  for (const [id, batch_id, related_entity_type, status, date] of [
    [LEVY.alone, null, "ASSOC_ASSOCIATION", "FAILED", "2026-12-09"], [LEVY.first, OF_LEVIES, "ASSOC_ASSOCIATION", "DELIVERED", "2026-12-06"],
    [LEVY.second, OF_LEVIES, "ASSOC_ASSOCIATION", "FAILED", "2026-12-06"], [LEVY.mixed, MIXED, "ASSOC_ASSOCIATION", "DELIVERED", "2026-12-07"], [RENT, MIXED, "INVOICE", "DELIVERED", "2026-12-07"],
  ] as const) {
    await app.insert("sms_message", { ...by, id, batch_id, related_entity_type, status, to_phone: "252615550100", body: "Your levy is due", sender_id: "HAMAR", source: "AUTOMATION", created_at: day(date) });
  }
}

/** The reads that are compared whole, over the last quarter where they take days. */
const QUARTER = "from=2026-10-01&to=2026-12-31";
const REPORTS = ["sms-delivery", "sms-failed", "sms-by-building", "sms-export"];
const READS: Array<[string, Actor]> = [
  ["/admin/sms/analytics?days=40", ADMIN],
  ["/manager/sms/analytics?days=40", MANAGER],
  ["/manager/communication", MANAGER],
  ["/admin/communication/alerts", ADMIN],
  ["/admin/dashboard", ADMIN],
  ...REPORTS.map((report): [string, Actor] => [`/admin/reports/communication/${report}?${QUARTER}`, ADMIN]),
  ...REPORTS.map((report): [string, Actor] => [`/manager/reports/communication/${report}?${QUARTER}`, MANAGER]),
];

const read = async (app: SaveRouteApp, actor: Actor, path: string) => {
  const answer = await app.request(actor, "GET", path);
  expect(answer.status, answer.text).toBe(200);
  return answer.body;
};
const idsOf = (rows: Array<{ id: string }>) => rows.map((r) => r.id);
const levies = (rows: Array<{ id: string }>) => idsOf(rows).filter((id) => LEVIES.includes(id)).sort();

// This one variable only: the harness holds others for the whole file.
const released = process.env.ENABLED_MODULES;
afterEach(() => {
  if (released === undefined) delete process.env.ENABLED_MODULES;
  else process.env.ENABLED_MODULES = released;
});

async function switchOn(app: SaveRouteApp): Promise<void> {
  process.env.ENABLED_MODULES = "assoc";
  await app.insert("platform_entitlements", { id: hexId(0x8909), company_id: C, capability: "assoc", source: "plan", status: "active", starts_on: day("2026-01-01"), updated_at: day("2026-11-20") });
}

proveSaveRoutes({
  name: "hidden_module_messages",
  group: /^POST \/api\/v1\/admin\/sms\/bulk$/,
  mounts: { admin: { actor: ADMIN, strangers: [] } },
  seed: withLevyReminders,
  cases: [],
  named: { "POST /api/v1/admin/sms/bulk": "Asked in auth-users-save-routes.postgres.test.ts; this file asks reads only." },
  also: [
    {
      title: "the communication monitor leaves out the messages of a Module that is switched off, and counts a batch without them",
      async run(app) {
        const { recent, recentFailures, recentBatches } = (await read(app, ADMIN, "/admin/communication/monitor")).data;
        expect(levies(recent)).toEqual([]);
        expect(idsOf(recent)).toContain(RENT);
        expect(levies(recentFailures)).toEqual([]);
        expect(recentBatches.map((b: { id: string; messageRows: number }) => [b.id, b.messageRows])).toEqual([[EMPTY, 0], [MIXED, 1], [BATCH.rent, 2]]);
      },
    },
    {
      title: "the list of batches leaves out a batch that holds only messages of a Module that is switched off, for the administrator and for a manager",
      async run(app) {
        for (const [actor, mount] of [[ADMIN, "admin"], [MANAGER, "manager"]] as const) {
          const listed = await read(app, actor, `/${mount}/sms/batches`);
          expect([idsOf(listed.data), listed.pagination.total]).toEqual([[EMPTY, MIXED, BATCH.rent], 3]);
          expect(levies((await read(app, actor, `/${mount}/sms/messages`)).data)).toEqual([]);
        }
      },
    },
    {
      title: "with the Module switched on, both hold every message and every batch",
      async run(app) {
        await switchOn(app);
        const { recent, recentFailures, recentBatches } = (await read(app, ADMIN, "/admin/communication/monitor")).data;
        expect(levies(recent)).toEqual([...LEVIES].sort());
        expect(levies(recentFailures)).toEqual([LEVY.alone, LEVY.second]);
        expect(recentBatches.map((b: { id: string; messageRows: number }) => [b.id, b.messageRows])).toEqual([[EMPTY, 0], [MIXED, 2], [OF_LEVIES, 2], [BATCH.rent, 2]]);
        expect(idsOf((await read(app, ADMIN, "/admin/sms/batches")).data)).toEqual([EMPTY, MIXED, OF_LEVIES, BATCH.rent]);
      },
    },
    ...READS.map(([path, actor]) => ({
      title: `GET ${path}: with the Module off, the answer is that of a Company that never sent its messages`,
      async run(app: SaveRouteApp) {
        // Five more reminders that failed this week: enough for the alert on failures.
        for (let n = 0; n < 5; n++) {
          await app.insert("sms_message", { id: hexId(0x9440 + n), company_id: C, building_id: HODAN, created_by_id: ADMIN.id, related_entity_type: "ASSOC_ASSOCIATION", status: "FAILED", to_phone: "252615550100", body: "Your levy is due", sender_id: "HAMAR", source: "AUTOMATION", created_at: day("2026-12-08") });
        }
        const answer = async () => {
          const { status, text } = await app.request(actor, "GET", path);
          expect(status, text).toBe(200);
          return text;
        };
        const off = await answer();
        await switchOn(app);
        const on = await answer();
        await app.raw.$executeRawUnsafe(`DELETE FROM sms_message WHERE related_entity_type = 'ASSOC_ASSOCIATION'`);
        await app.raw.$executeRawUnsafe(`DELETE FROM sms_batch WHERE id = '${OF_LEVIES}'`);
        const never = await answer();
        expect(on).not.toBe(never);
        expect(off).toBe(never);
      },
    })),
  ],
});
