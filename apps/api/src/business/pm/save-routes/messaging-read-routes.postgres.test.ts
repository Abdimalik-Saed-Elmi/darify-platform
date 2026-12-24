/**
 * THE MESSAGES A COMPANY SENT, ON A REAL POSTGRESQL: the SMS section, the message log, the communication monitor and the
 * platform's inbox. Each route answers on NestJS what Express answered on the same rows (ADR-060, lane 5).
 *
 * How it works is in src/test-support/pg-read-routes.ts; the rows are src/test-support/reports-and-portals-seed.ts, and one
 * more batch, to the other Building. The admin's routes are asked as the admin, another Company's admin, a manager, a Tenant
 * and nobody; the manager's own snapshot and SMS section as each of three managers. The saves of the same routers are proved in auth-users-save-routes.postgres.test.ts.
 *
 * Runs only when LEDGER_TOTALS_PG_URL names a scratch database (CI's gate job sets it; scripts/suite-shards.js registers
 * this file in POSTGRES_SUITES, so a skip fails the gate). It makes and drops its own schema in it.
 */
import path from "node:path";
import { hexId } from "@/test-support/pg-race";
import type { ReadAsk, ReadRouteCase } from "@/test-support/pg-read-routes";
import { day, proveReadRoutes, type SaveRouteApp } from "@/test-support/pg-save-routes";
import { ADMIN, AMINA, BAKARA, BATCH, C, D, D_ADMIN, D_BUILDING, D_MANAGER, HODAN, MANAGER, OTHER_MANAGER, PLATFORM, seed } from "@/test-support/reports-and-portals-seed";

const BAKARA_BATCH = hexId(0x8903);
/** Outbound messages of the seed: 1 to h2, 2 to b1 and 3 to h1 are C's; 4 is D's. */
const MESSAGE = { h2: hexId(0x9501), foreign: hexId(0x9504) };

const NOBODY: ReadAsk = { why: "nobody signed in", actor: null };
const REFUSED: ReadAsk[] = [{ why: "a manager is refused", actor: MANAGER }, { why: "a Tenant is refused", actor: AMINA }, NOBODY];
const FOREIGN: ReadAsk = { why: "another Company's admin sees its own only", actor: D_ADMIN };
const ofAnother: ReadAsk = { why: "another Company named in the query changes nothing", query: `companyId=${D}` };
const PAGES: ReadAsk[] = [
  { why: "one a page, the second page", query: "page=2&limit=1" },
  { why: "bad input: a page that is none", query: "page=none" },
];
const admin = (route: string, more: ReadAsk[] = []): ReadRouteCase => ({ route: `GET ${route}`, mounts: ["admin"], asks: [{ why: "the Company's own" }, ofAnother, ...more, FOREIGN, ...REFUSED] });

/** The manager's SMS section: read-only, of the Buildings he manages. Asked as the manager of each Building and of another Company. */
const manager = (route: string, more: ReadAsk[] = []): ReadRouteCase => ({
  route: `GET ${route}`,
  mounts: ["manager"],
  asks: [
    { why: "of the manager's Buildings" }, ofAnother, ...more,
    { why: "a manager of another Building sees its own only", actor: OTHER_MANAGER }, { why: "another Company's manager sees its own only", actor: D_MANAGER },
    { why: "an admin is refused", actor: ADMIN }, { why: "a Tenant is refused", actor: AMINA }, NOBODY,
  ],
});

const cases: ReadRouteCase[] = [
  // ------------------------------------------------------------------ the SMS section
  admin("/sms/messages", [
    ...PAGES,
    { why: "one status", query: "status=FAILED" },
    { why: "one batch", query: `batchId=${BATCH.rent}` },
    { why: "another Company's batch", query: `batchId=${BATCH.foreign}` },
    { why: "bad input: a status that is none", query: "status=NONSENSE" },
    { why: "bad input: a page size over the most", query: "limit=101" },
  ]),
  admin("/sms/batches", [...PAGES, { why: "bad input: a page size over the most", query: "limit=1000" }]),
  admin("/sms/analytics", [
    { why: "forty days", query: "days=40" },
    { why: "bad input: no day", query: "days=0" },
    { why: "bad input: days that are none", query: "days=none" },
  ]),
  admin("/sms/recipients", [
    { why: "searched by name", query: "search=AMI" },
    { why: "searched by e-mail", query: "search=cali%40example" },
    { why: "another Company's person searched", query: "search=Deeqa" },
    { why: "the first two", query: "limit=2" },
    { why: "bad input: a page size over the most", query: "limit=201" },
  ]),
  manager("/sms/messages", [
    ...PAGES,
    { why: "one status", query: "status=FAILED" },
    { why: "one batch", query: `batchId=${BATCH.rent}` },
    { why: "the batch of a Building he does not have", query: `batchId=${BAKARA_BATCH}` },
    { why: "another Company's batch", query: `batchId=${BATCH.foreign}` },
    { why: "bad input: a status that is none", query: "status=NONSENSE" },
  ]),
  manager("/sms/batches", PAGES),
  manager("/sms/analytics", [{ why: "forty days", query: "days=40" }, { why: "forty days, a manager of another Building", actor: OTHER_MANAGER, query: "days=40" }, { why: "bad input: no day", query: "days=0" }]),
  manager("/sms/recipients", [
    { why: "searched by name", query: "search=AMI" },
    { why: "a Tenant of another Building searched", query: "search=b1" },
    { why: "another Company's person searched", query: "search=Deeqa" },
    { why: "bad input: a page size over the most", query: "limit=201" },
  ]),
  // ------------------------------------------------------------------ the message log
  admin("/messages", [
    ...PAGES,
    { why: "one channel", query: "channel=SMS" },
    { why: "one status", query: "status=FAILED" },
    { why: "between two days", query: "from=2026-12-01&to=2026-12-01" },
    { why: "days that are none are left out", query: "from=yesterday&to=tomorrow" },
    { why: "searched by number", query: "search=615550102" },
    { why: "another Company's number searched", query: "search=615550103" },
    { why: "bad input: a channel that is none", query: "channel=FAX" },
  ]),
  {
    route: "GET /messages/:id",
    mounts: ["admin"],
    asks: [
      { why: "one message", params: { id: MESSAGE.h2 } },
      { why: "another Company's message", params: { id: MESSAGE.foreign } },
      { why: "another Company's admin", actor: D_ADMIN, params: { id: MESSAGE.h2 } },
      { why: "an id nobody has", params: { id: hexId(0x95ff) } },
      { why: "bad input: an id that is not an id", params: { id: "not-an-id" } },
      { why: "bad input: a blank id", params: { id: "%20" } },
      { why: "bad input: an id that cannot be decoded", params: { id: "%E0%A4%A" } },
      { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { id: "%E0%A4%A" } },
      ...REFUSED.map((ask) => ({ ...ask, params: { id: MESSAGE.h2 } })),
    ],
  },
  // ------------------------------------------------------------------ the communication monitor
  admin("/communication/alerts"),
  admin("/communication/monitor", [
    { why: "a limit of five", query: "limit=5" },
    { why: "bad input: a limit that is none", query: "limit=none" },
  ]),
  {
    route: "GET /communication",
    mounts: ["manager"],
    asks: [
      { why: "the manager's Buildings" },
      { why: "one of his Buildings", query: `buildingId=${HODAN}` },
      { why: "a Building he does not have", query: `buildingId=${BAKARA}` },
      { why: "another Company's Building", query: `buildingId=${D_BUILDING}` },
      { why: "a manager of another Building sees its own only", actor: OTHER_MANAGER },
      { why: "another Company's manager sees its own only", actor: D_MANAGER },
      { why: "an admin is refused", actor: ADMIN },
      { why: "a Tenant is refused", actor: AMINA },
      NOBODY,
    ],
  },
  // ------------------------------------------------------------------ the platform's inbox, which holds nothing yet
  ...["/notifications/messages", "/notifications/messages/:threadId"].map((route): ReadRouteCase => {
    const params = route.includes(":") ? { threadId: hexId(0x6341) } : undefined;
    return {
      route: `GET ${route}`,
      mounts: ["global"],
      asks: [
        { why: "the platform", params },
        ...(params ? [{ why: "bad input: an id that cannot be decoded", params: { threadId: "%E0%A4%A" } }, { why: "an id that cannot be decoded, nobody signed in", actor: null, params: { threadId: "%E0%A4%A" } }] : [{ why: "bad input: a page that is none", query: "page=none" }]),
        { why: "a Company's admin is refused", actor: ADMIN, params },
        ...REFUSED.map((ask) => ({ ...ask, params })),
      ],
    };
  }),
];

/** A batch to Bakara's Tenants beside the seed's own to Hodan's, its one message, and SMS settings last tried in June (an alert). */
async function withBakara(app: SaveRouteApp): Promise<void> {
  await seed(app);
  const at = day("2026-12-08");
  await app.insert("company_sms_settings", { id: C, company_id: C, username: "hamar", api_password_encrypted: "not-read-here", sender_id: "HAMAR", last_verified_at: day("2026-06-01"), updated_at: at });
  await app.insert("sms_batch", { id: BAKARA_BATCH, company_id: C, building_id: BAKARA, message_body: "Water is off", sender_id_snapshot: "HAMAR", recipient_scope: "BUILDING_TENANTS", recipient_count: 7, created_by_id: ADMIN.id, created_at: at });
  await app.insert("sms_message", { id: hexId(0x9411), company_id: C, building_id: BAKARA, batch_id: BAKARA_BATCH, to_phone: "252615550102", body: "Water is off", sender_id: "HAMAR", status: "DELIVERED", source: "BULK", sent_at: at, delivered_at: at, created_by_id: ADMIN.id, created_at: at });
}

proveReadRoutes({
  name: "messaging",
  group: /^GET \/api\/v1\/(admin\/(sms|messages|communication)|manager\/(sms|communication)|global\/notifications\/messages)(\/|$)/,
  mounts: { admin: { actor: ADMIN }, manager: { actor: MANAGER }, global: { actor: PLATFORM } },
  seed: withBakara,
  reads: { recording: path.join(__dirname, "__recordings__", "messaging-reads.json"), cases },
});
