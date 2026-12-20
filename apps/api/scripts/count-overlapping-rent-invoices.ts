/**
 * Count the live rent Invoices of one lease that bill the same days, before a MongoDB database is imported into
 * PostgreSQL: migration 0006 (prisma/migrations-postgres/0006_one_invoice_per_rent_period.sql) holds one live
 * Invoice per lease and rent period, so the import stops on a pair that overlaps.
 *
 * READ-ONLY: it sends one `find` on Invoice and nothing else. It writes no file.
 *
 * HOW TO RUN IT (from apps/api, with the dependencies installed):
 *
 *   DATABASE_URL="<the MongoDB address, with the database name in it>" \
 *     npx ts-node -r tsconfig-paths/register --transpile-only scripts/count-overlapping-rent-invoices.ts \
 *     --confirm-database <that database name>
 *
 * A read-only database user is enough, and is the better choice. `.env` is not read.
 *
 * WHAT THE ANSWER MEANS. The last line is the count. 0: nothing to do. Otherwise each line above it is one pair of
 * Invoices on one lease: cancel the one that should not stand (an Invoice with a Payment: cancel its Payment
 * first), then run this again until it says 0. The output names no tenant and no amount.
 *
 * Exit codes: 0 no overlap; 1 at least one; 2 could not run, so there is no answer. Reading no live Invoice at all
 * (an empty database, or a name that does not exist) is 2: nothing was compared.
 *
 * THE RULE IS THE APPLICATION'S OWN (src/services/financial/rent-periods.ts: invoiceRentPeriods, rentPeriodsClash),
 * called, not copied: cancelled, deleted, utility-only and no-rent Invoices bill no period, every rent line of a
 * multi-period Invoice counts, and periods that share only a boundary day do not overlap. An Invoice with no lease is
 * counted apart: the database rule is per lease, so it does not stop an import.
 */
import { MongoClient, type Db } from "mongodb";
import { invoiceRentPeriods, rentPeriodsClash, type RentCoverageInvoice } from "../src/services/financial/rent-periods";

export type OverlapPair = { companyId: string; leaseId: string; first: string; second: string; firstPeriod: string; secondPeriod: string };
export type OverlapCount = { invoicesRead: number; withoutLease: number; leases: number; pairs: OverlapPair[] };

const asDay = (d: Date) => d.toISOString().slice(0, 10);
const shown = (p: { periodStart: Date; periodEnd: Date }) => `${asDay(p.periodStart)}..${asDay(p.periodEnd)}`;

export async function countOverlappingRentInvoices(db: Db): Promise<OverlapCount> {
  const rows = db.collection("Invoice").find(
    { status: { $ne: "CANCELLED" }, isDeleted: { $ne: true }, isUtilityOnly: { $ne: true } },
    { projection: { companyId: 1, leaseId: 1, invoiceNumber: 1, periodStartDate: 1, periodEndDate: 1, rentAmount: 1, rentPeriods: 1 } },
  );
  const byLease = new Map<string, Array<{ companyId: string; leaseId: string; invoice: RentCoverageInvoice }>>();
  const out: OverlapCount = { invoicesRead: 0, withoutLease: 0, leases: 0, pairs: [] };
  for await (const row of rows) {
    out.invoicesRead++;
    if (!row.leaseId) {
      out.withoutLease++;
      continue;
    }
    const leaseId = String(row.leaseId);
    const invoice: RentCoverageInvoice = {
      id: String(row._id),
      invoiceNumber: String(row.invoiceNumber),
      periodStartDate: row.periodStartDate,
      periodEndDate: row.periodEndDate,
      // A field the document does not have is null to the application.
      rentAmount: row.rentAmount ?? null,
      rentPeriods: row.rentPeriods,
    };
    byLease.set(leaseId, [...(byLease.get(leaseId) ?? []), { companyId: String(row.companyId), leaseId, invoice }]);
  }
  for (const held of byLease.values()) {
    const before = out.pairs.length;
    for (let i = 0; i < held.length; i++) {
      for (let j = i + 1; j < held.length; j++) {
        const hit = invoiceRentPeriods(held[i].invoice)
          .flatMap((a) => invoiceRentPeriods(held[j].invoice).map((b) => [a, b] as const))
          .find(([a, b]) => rentPeriodsClash(a, b));
        if (!hit) continue;
        out.pairs.push({
          companyId: held[i].companyId,
          leaseId: held[i].leaseId,
          first: held[i].invoice.invoiceNumber,
          second: held[j].invoice.invoiceNumber,
          firstPeriod: shown(hit[0]),
          secondPeriod: shown(hit[1]),
        });
      }
    }
    if (out.pairs.length > before) out.leases++;
  }
  return out;
}

const redact = (url: string) => url.replace(/\/\/[^@/]*@/, "//***@");

/** The run: prints the answer and returns the exit code. */
export async function run(url: string | undefined, confirmed: string | undefined): Promise<number> {
  const refuse = (why: string): number => {
    console.error(`count-overlapping-rent-invoices: REFUSED: ${why}`);
    return 2;
  };
  if (!url) return refuse("DATABASE_URL is not set. Set it for this command; .env is not read.");
  const name = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/.exec(url)?.[1];
  if (!name) return refuse(`DATABASE_URL is not a MongoDB address with a database name in it: ${redact(url)}`);
  if (confirmed !== name) return refuse(`add --confirm-database ${name} if that is the database you mean.`);

  const client = new MongoClient(url, { readPreference: "secondaryPreferred" });
  try {
    await client.connect();
    const found = await countOverlappingRentInvoices(client.db(name));
    if (found.invoicesRead === 0) {
      console.error(`count-overlapping-rent-invoices: COULD NOT RUN: ${name} holds no live invoice (empty, or no such database), so nothing was compared.`);
      return 2;
    }
    for (const p of found.pairs) console.log(`company ${p.companyId}  lease ${p.leaseId}  ${p.first} (${p.firstPeriod})  ${p.second} (${p.secondPeriod})`);
    console.log(`Read ${found.invoicesRead} live invoices in ${name} (${found.withoutLease} have no lease and are not compared).`);
    console.log(`Overlapping pairs: ${found.pairs.length}, on ${found.leases} lease(s).`);
    return found.pairs.length ? 1 : 0;
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  const flag = process.argv.indexOf("--confirm-database");
  run(process.env.DATABASE_URL, flag > 0 ? process.argv[flag + 1] : undefined).then(
    (code) => (process.exitCode = code),
    (err) => {
      console.error("count-overlapping-rent-invoices: FAILED, no answer:", err instanceof Error ? redact(err.message) : err);
      process.exitCode = 2;
    },
  );
}
