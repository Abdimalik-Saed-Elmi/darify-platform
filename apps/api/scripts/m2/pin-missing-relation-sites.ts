/*
 * Ticket 68 - THE MONGO-ARM PIN for the four missing-relation sort sites. The ticket's fix edits
 * the four sites themselves (not a seam), so "the MongoDB arm is untouched" is proven by BYTES:
 * this script calls each site's own handler/service on the lane copy and writes the serialized
 * responses; it runs BEFORE the fix and AFTER it, and `cmp` of the two trees is the pin.
 *
 * Arm selection is the application's own (SUKAAN_DB; src/lib/prisma.ts). On the MongoDB arm run
 * it with SUKAAN_DB unset and DATABASE_URL=$AB_MONGO_URL; the same script serves as the
 * PostgreSQL-arm witness with SUKAAN_DB=postgres and DATABASE_URL_POSTGRES=$AB_POSTGRES_URL.
 * Freeze the clock (NODE_OPTIONS --require scripts/m2/freeze-clock.cjs, HARNESS_FROZEN_NOW set)
 * so a date the code derives cannot differ between the before and the after capture.
 *
 * The four sites, called as the application calls them:
 *   1. OwnerProfileController.listOwnerUnits    (owners/:ownerId/units; ownership orderBy
 *      { unit: { building: { name } } }) - the first PROPERTY_OWNER of the company by id.
 *   2. UnitAssignmentController.listUnitAssignments (unit-assignments; unit orderBy
 *      { building: { name } }) - default mode, ?page=2&limit=5, and ?unassignedOnly=true.
 *   3. getBulkInvoicePreview (invoices/bulk-generate/preview; lease orderBy through unit),
 *      December 2026 as the period.
 *   4. getOccupancyVacancyReport (reports/occupancy-vacancy; unit orderBy).
 *
 * Usage: npx ts-node -r tsconfig-paths/register --transpile-only \
 *          scripts/m2/pin-missing-relation-sites.ts <outdir>
 * Exit 0 = every capture written; 2 = could not answer. (The verdict is the LATER `cmp`.)
 */
import fs from "fs";
import path from "path";

const outDir = process.argv[2];
if (!outDir) {
  console.error("usage: pin-missing-relation-sites.ts <outdir>");
  process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });

type Captured = { status: number; body: unknown };
const stubRes = () => {
  const cap: Captured = { status: 200, body: undefined };
  const res = {
    status(code: number) {
      cap.status = code;
      return res;
    },
    json(body: unknown) {
      cap.body = body;
      return res;
    },
  };
  return { cap, res };
};
const write = (name: string, value: unknown) =>
  fs.writeFileSync(path.join(outDir, name), JSON.stringify(value, null, 2) + "\n");

async function main() {
  const { default: prisma } = await import("../../src/lib/prisma");
  const { listOwnerUnits } = await import("../../src/controller/admin/owner/OwnerProfileController");
  const { listUnitAssignments } = await import("../../src/controller/admin/owner/UnitAssignmentController");
  const { getBulkInvoicePreview } = await import("../../src/services/financial/bulk-invoice-generate.service");
  const { getOccupancyVacancyReport } = await import("../../src/services/report/occupancy-vacancy.service");

  const company = await (prisma as any).company.findFirst({ orderBy: { id: "asc" }, select: { id: true } });
  if (!company) throw new Error("no Company row on this arm");
  const owner = await (prisma as any).user.findFirst({
    where: { companyId: company.id, role: "PROPERTY_OWNER", isDeleted: false },
    orderBy: { id: "asc" },
    select: { id: true },
  });
  if (!owner) throw new Error("no PROPERTY_OWNER on this arm");
  const user = { companyId: company.id };

  // 1. owners/:ownerId/units
  {
    const { cap, res } = stubRes();
    await listOwnerUnits({ user, params: { ownerId: owner.id }, query: { page: "1", limit: "10" } } as never, res as never);
    write("site1-owner-units.json", cap);
  }
  // 2. unit-assignments: default, page 2 at limit 5, unassigned-only
  for (const [name, query] of [
    ["site2-unit-assignments-default.json", {}],
    ["site2-unit-assignments-page2-limit5.json", { page: "2", limit: "5" }],
    ["site2-unit-assignments-unassigned.json", { unassignedOnly: "true" }],
  ] as const) {
    const { cap, res } = stubRes();
    await listUnitAssignments({ user, params: {}, query } as never, res as never);
    write(name, cap);
  }
  // 3. invoices/bulk-generate/preview, December 2026
  write(
    "site3-bulk-invoice-preview.json",
    await getBulkInvoicePreview(company.id, new Date("2026-12-01T00:00:00.000Z"), new Date("2026-12-31T00:00:00.000Z")),
  );
  // 4. reports/occupancy-vacancy
  write("site4-occupancy-vacancy.json", await getOccupancyVacancyReport({ companyId: company.id } as never));

  write("pin-context.json", { companyId: company.id, ownerId: owner.id, arm: process.env.SUKAAN_DB || "mongo" });
  await (prisma as any).$disconnect();
  console.log(`pinned 6 captures + context into ${outDir}`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(String((e as Error)?.stack ?? e));
    process.exit(2);
  },
);
