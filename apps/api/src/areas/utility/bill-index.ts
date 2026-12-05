import type { PrismaClient } from "@prisma/client";

/**
 * ONE LIVE BILL PER UNIT AND BILLING PERIOD, as a partial unique index.
 *
 * The owner, 17 November 2026, 05:30: *"Seed it. But be clear with yourself about what that proves: it
 * proves the index works and the planted failure bites. **It tells us nothing about a real client's
 * data.**"* The count against real data is a first-real-data gate, not a task.
 *
 * Measured the night before: `UtilityBill`'s indexes are company, customer, parent, tenant, status and
 * bill number. **Nothing on unit and period**, so two bills charging one tenant twice for one month of
 * one unit are possible today. It cannot be a plain `@@unique`, because `unitId`,
 * `billingPeriodStart` and `billingPeriodEnd` are all nullable and Mongo treats repeated nulls as
 * duplicates — so it is a partial unique index, created raw, exactly as `ONE_ACTIVE_MANDATE_INDEX`
 * is, under ADR-001's raw-index provision and ADR-049 D2.
 *
 * ── WHY THERE IS AN `isVoided` FLAG, which is the one real design decision here ──────────────────
 *
 * A cancelled bill must not block re-issuing that period: the guide promises the record stays
 * (*"Diiwaanka way ku hadhaysaa"*) and that a new bill can be made. So the constraint wanted is "one
 * **live** bill", and `status != CANCELLED` is how that reads.
 *
 * **MongoDB will not accept that.** A `partialFilterExpression` allows only `$eq` (or a bare value),
 * `$exists: true`, `$gt/$gte/$lt/$lte`, `$type` and `$and`. No `$ne`, and no `$in`. So the liveness of
 * a bill has to be a field the filter can compare for equality, and `status` is not one.
 *
 * Two designs were available and the other one is wrong:
 *
 *   putting `status` in the KEY (`unitId, start, end, status`) refuses two bills in the same state and
 *   lets a cancelled bill be replaced — but then CANCELLING THE SECOND BILL COLLIDES WITH THE FIRST
 *   CANCELLED ONE, so a cancel fails because of an index. A cancel must always be allowed to succeed.
 *
 *   so: `isVoided`, set beside `status: CANCELLED` by the one route that cancels. It carries no new
 *   meaning and changes nothing any screen shows — nothing filters on it — it exists because a partial
 *   filter can read a boolean and cannot read "not cancelled".
 *
 * The duplication between `isVoided` and `status === CANCELLED` is the cost, and it is guarded: the
 * invariant is asserted in the mongo proof, so the two cannot drift silently.
 */
export const UTILITY_BILL_COLLECTION = "UtilityBill";

export const ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX = {
  name: "one_live_bill_per_unit_period",
  key: { unitId: 1, billingPeriodStart: 1, billingPeriodEnd: 1 },
  unique: true,
  partialFilterExpression: {
    // All three must be present: a bill with no unit, or no period, is not what this constrains, and
    // repeated nulls would otherwise collide with each other.
    unitId: { $type: "objectId" },
    billingPeriodStart: { $type: "date" },
    billingPeriodEnd: { $type: "date" },
    // Liveness is `isVoided` and ONLY `isVoided`. This filter used to say `isDeleted: false` as well,
    // and `UtilityBill` HAS NO `isDeleted` field in either schema: Prisma never writes one, an absent
    // field does not equal false, so the filter matched no document and the unique index guarded
    // NOTHING (ticket 81, F14). `isVoided` is required with `@default(false)` in both schemas, so every
    // Prisma-written bill carries it, and the up script backfills it on legacy rows.
    isVoided: false,
  },
} as const;

type RawDb = Pick<PrismaClient, "$runCommandRaw">;

/*
 * ── WHY NEITHER OF THESE READS THE INDEX LIST, AND THE PRECEDENT DOES ────────────────────────────
 *
 * `ONE_ACTIVE_MANDATE_INDEX` has a `listIndexNames` helper and asks it first. That cannot be copied
 * here, and it took a probe to find out why rather than a guess: **Prisma cannot deserialise a
 * `listIndexes` reply that describes an index with a `$type` partial filter.** It fails with
 * `Unknown tagged value`, and so does `$indexStats`, which has the same spec in its reply. The mandate
 * helper works only because its filter is `{ isActive: true, isDeleted: false }` - plain equality,
 * which Prisma can map. The same probe showed the mongo driver reads both replies happily, so this is
 * Prisma's raw deserialiser and not the server.
 *
 * So these two ask the database to ACT and read the answer, which needs no spec to come back:
 *
 *   `createIndexes` is idempotent, and its reply says which happened - `numIndexesAfter` greater than
 *   `numIndexesBefore` means it was made, equal (with `note: "all indexes already exist"`) means it
 *   was already there. Measured, both ways.
 *
 *   `dropIndexes` throws IndexNotFound when there is nothing to drop, which is the ABSENT answer.
 *
 * That is better than the precedent even where the precedent works: a listing can be stale between
 * the read and the write, and these cannot.
 */

export async function ensureOneLiveBillPerUnitPeriodIndex(db: RawDb): Promise<"CREATED" | "EXISTS"> {
  const out = (await db.$runCommandRaw({
    createIndexes: UTILITY_BILL_COLLECTION,
    indexes: [{ ...ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX }],
  })) as { numIndexesBefore?: number; numIndexesAfter?: number };
  const before = Number(out.numIndexesBefore ?? 0);
  const after = Number(out.numIndexesAfter ?? 0);
  return after > before ? "CREATED" : "EXISTS";
}

export async function dropOneLiveBillPerUnitPeriodIndex(db: RawDb): Promise<"DROPPED" | "ABSENT"> {
  try {
    await db.$runCommandRaw({
      dropIndexes: UTILITY_BILL_COLLECTION,
      index: ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.name,
    });
    return "DROPPED";
  } catch (e) {
    const m = String((e as Error).message);
    // IndexNotFound (27) and NamespaceNotFound (26): there is nothing there, which is the answer.
    if (/IndexNotFound|index not found|NamespaceNotFound|ns does not exist|2[67]/.test(m)) return "ABSENT";
    throw e;
  }
}

/**
 * One value out of MongoDB EXTENDED JSON, which is what `$runCommandRaw` hands back: an ObjectId
 * arrives as `{ "$oid": "665f…" }` and a date as `{ "$date": "2026-10-01T00:00:00Z" }`.
 *
 * Without this, `String(…)` gives **"[object Object]"**, and nothing fails: the count is still right
 * and the refusal still fires, so first-real-data gate G8 would have printed
 * `unit [object Object]  [object Object] .. [object Object]  2 live bills` - a gate that says there is
 * a problem and refuses to say where. Caught by the gate's own runner, because the proof uses the id
 * it is handed to cancel the duplicate rather than merely counting the rows.
 */
function plain(v: unknown): string {
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (typeof o.$oid === "string") return o.$oid;
    if (typeof o.$date === "string") return o.$date;
    if (o.$date && typeof o.$date === "object") {
      const n = (o.$date as { $numberLong?: string }).$numberLong;
      if (n) return new Date(Number(n)).toISOString();
    }
  }
  return String(v);
}

/**
 * THE COUNT THAT MUST COME FIRST, ON REAL DATA.
 *
 * `createIndexes` fails if duplicates already exist, and his words are that the first time we meet one
 * it will be somebody's live system. So this counts them and names them, and it is what the
 * first-real-data gate runs before anything tries to create the index.
 */
export async function countLiveBillDuplicates(db: RawDb): Promise<
  Array<{ unitId: string; billingPeriodStart: string; billingPeriodEnd: string; count: number }>
> {
  const out = (await db.$runCommandRaw({
    aggregate: UTILITY_BILL_COLLECTION,
    pipeline: [
      // The index's OWN filter, not a copy of it. A hand-copied `$match` repeated the absent-field
      // `isDeleted: false` clause and so answered 0 whatever the collection held - the up script's
      // refusal could never fire (ticket 81). Every operator in the filter means the same in `$match`.
      { $match: { ...ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.partialFilterExpression } },
      { $group: { _id: { unitId: "$unitId", billingPeriodStart: "$billingPeriodStart", billingPeriodEnd: "$billingPeriodEnd" }, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $sort: { count: -1 } },
    ],
    cursor: {},
  })) as { cursor?: { firstBatch?: Array<{ _id: Record<string, unknown>; count: number }> } };

  return (out.cursor?.firstBatch ?? []).map((r) => ({
    unitId: plain(r._id.unitId),
    billingPeriodStart: plain(r._id.billingPeriodStart),
    billingPeriodEnd: plain(r._id.billingPeriodEnd),
    count: r.count,
  }));
}
