import type { Prisma, PrismaClient } from "@prisma/client";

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
    // Matched by NAME only. A `2[67]` code alternative used to sit here between two literal BACKSPACE
    // characters (0x08, where `\b` was meant), so it could never match; removed rather than "fixed",
    // because a bare 26/27 would match unrelated text and the names already decide (F20, ticket 81).
    if (/IndexNotFound|index not found|NamespaceNotFound|ns does not exist/.test(m)) return "ABSENT";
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

type DuplicateGroup = { unitId: string; billingPeriodStart: string; billingPeriodEnd: string; count: number };

/** The three key fields must be present and typed - outside that, a bill is not what the index constrains. */
const KEYED = {
  unitId: { $type: "objectId" },
  billingPeriodStart: { $type: "date" },
  billingPeriodEnd: { $type: "date" },
} as const;

/*
 * ── TWO QUESTIONS, NOT ONE (ticket 81, F19) ──────────────────────────────────────────────────────
 *
 * "Are there duplicate live bills?" and "would the index accept this collection?" have the same answer
 * only once every bill carries an `isVoided` that agrees with its status. Before the backfill they do
 * not: a bill written before `isVoided` existed has NO such key, and the index's `isVoided: false`
 * (an equality - a partial filter accepts no `$ne`) does not match it. Asking the first question
 * through the index's filter counted two legacy live bills for one unit and period as 0.
 *
 *   countLiveBillDuplicates - the PRODUCTION question, asked before anything is written. Liveness is
 *     read from `status`, which is what `isVoided` mirrors ("it carries no new meaning"), so a bill
 *     with no `isVoided` key is judged by its status. This is exactly the set the index will cover
 *     once `backfillIsVoided` has run, because the backfill sets `isVoided := status === CANCELLED`.
 *     (`isVoided: { $ne: true }` alone was measured and rejected: it counts a legacy CANCELLED bill
 *     as live - a false duplicate the owner would be asked to rule on - and misses a SENT bill whose
 *     flag drifted to true, which the backfill will make live.)
 *
 *   countIndexFilterDuplicates - "would `createIndexes` succeed?", asked through the index's OWN
 *     filter so the two cannot drift. Meaningful only after the backfill.
 */
/**
 * The TOTAL and a SAMPLE, never one standing in for the other.
 *
 * This read `cursor.firstBatch` of a plain `aggregate`, and a first batch holds at most 101 documents -
 * with no `getMore`, 150 duplicate groups were reported as 101, and the refusal said "... and 51 more"
 * where 99 were left (ticket 81 review; `scripts/m2/measure-duplicate-total-past-first-batch.ts`). A
 * `$facet` returns ONE document holding both the `$count` and the first 50 rows, so the total cannot
 * be cut short by a batch, and the sample is only ever used to name rows.
 */
export type DuplicateCount = { total: number; sample: DuplicateGroup[] };
export const DUPLICATE_SAMPLE_LIMIT = 50;

async function duplicateGroups(db: RawDb, match: Prisma.InputJsonObject): Promise<DuplicateCount> {
  const out = (await db.$runCommandRaw({
    aggregate: UTILITY_BILL_COLLECTION,
    pipeline: [
      { $match: match },
      { $group: { _id: { unitId: "$unitId", billingPeriodStart: "$billingPeriodStart", billingPeriodEnd: "$billingPeriodEnd" }, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $sort: { count: -1, _id: 1 } },
      { $facet: { total: [{ $count: "n" }], sample: [{ $limit: DUPLICATE_SAMPLE_LIMIT }] } },
    ],
    cursor: {},
  })) as {
    cursor?: {
      firstBatch?: Array<{ total?: Array<{ n: number }>; sample?: Array<{ _id: Record<string, unknown>; count: number }> }>;
    };
  };

  const facet = out.cursor?.firstBatch?.[0];
  return {
    total: Number(facet?.total?.[0]?.n ?? 0),
    sample: (facet?.sample ?? []).map((r) => ({
      unitId: plain(r._id.unitId),
      billingPeriodStart: plain(r._id.billingPeriodStart),
      billingPeriodEnd: plain(r._id.billingPeriodEnd),
      count: r.count,
    })),
  };
}

/**
 * THE COUNT THAT MUST COME FIRST, ON REAL DATA - and it is a PURE READ.
 *
 * `createIndexes` fails if duplicates already exist, and his words are that the first time we meet one
 * it will be somebody's live system. So this counts them and names them, and it is what the
 * first-real-data gate runs before anything tries to create the index. It sees legacy bills with no
 * `isVoided` key (see "TWO QUESTIONS" above).
 */
export async function countLiveBillDuplicates(db: RawDb): Promise<DuplicateCount> {
  return duplicateGroups(db, { ...KEYED, status: { $ne: "CANCELLED" } });
}

/**
 * Would the index accept this collection as it stands? The index's OWN filter, not a copy of it: a
 * hand-copied `$match` once repeated the absent-field `isDeleted: false` clause and answered 0 whatever
 * the collection held (ticket 81). Every operator in the filter means the same in `$match`.
 */
export async function countIndexFilterDuplicates(db: RawDb): Promise<DuplicateCount> {
  return duplicateGroups(db, { ...ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.partialFilterExpression });
}

const countWhere = async (db: RawDb, query: Prisma.InputJsonObject) =>
  Number(((await db.$runCommandRaw({ count: UTILITY_BILL_COLLECTION, query })) as { n?: number }).n ?? 0);

/**
 * Read-only: how many bills have an `isVoided` that is not the BOOLEAN true or false - absent (written
 * before the field existed), an explicit null, or any non-boolean value such as "false" or 0. All of
 * them are outside the index's `isVoided: false` equality, and the backfill rewrites all of them.
 */
export async function countBillsWithoutIsVoided(db: RawDb): Promise<number> {
  return countWhere(db, { isVoided: { $nin: [true, false] } });
}

/**
 * Read-only: what the backfill WILL correct, counted before it writes, so the owner sees the number
 * first. A CANCELLED bill whose flag is not `true`; a bill that is not CANCELLED whose flag is not
 * `false` (each including bills with no boolean flag at all). The second kind with a flag of `true`
 * is a genuine oddity: only the cancel route sets the flag. The two queries are the backfill's own
 * selections, so `cancelledNotVoided + liveNotUnvoided` equals the number of bills it rewrites.
 */
export async function countFlagsDisagreeingWithStatus(db: RawDb): Promise<{ cancelledNotVoided: number; liveNotUnvoided: number }> {
  return {
    cancelledNotVoided: await countWhere(db, { status: "CANCELLED", isVoided: { $ne: true } }),
    liveNotUnvoided: await countWhere(db, { status: { $ne: "CANCELLED" }, isVoided: { $ne: false } }),
  };
}

/**
 * Read-only: is an index of this NAME already there, and is it this definition?
 *
 *   ABSENT   no index of this name (or no collection yet)
 *   CURRENT  this name with exactly this key, uniqueness and partial filter
 *   OTHER    this name with ANOTHER definition - in practice the pre-81 one filtering on `isDeleted`.
 *            `createIndexes` would refuse it with 86 IndexKeySpecsConflict.
 *
 * Asked BEFORE anything is written: the up script used to discover the conflict only at
 * `createIndexes`, after its backfill had already rewritten bills that the down script cannot restore
 * (ticket 81 review; `scripts/m2/measure-conflict-stops-before-writing.ts`). `$indexStats` carries the
 * spec, and Prisma cannot deserialise a reply holding a `$type` partial filter (see above), so the
 * comparison is done IN the pipeline and only the booleans come back. `$literal` keeps the `$type`
 * keys of the expected filter from being read as an operator.
 */
export async function inspectOneLiveBillIndex(db: RawDb): Promise<"ABSENT" | "CURRENT" | "OTHER"> {
  let rows: Array<{ sameKey?: boolean; sameFilter?: boolean; unique?: boolean }>;
  try {
    const out = (await db.$runCommandRaw({
      aggregate: UTILITY_BILL_COLLECTION,
      pipeline: [
        { $indexStats: {} },
        { $match: { name: ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.name } },
        {
          $project: {
            _id: 0,
            sameKey: { $eq: ["$spec.key", { $literal: ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.key }] },
            sameFilter: { $eq: ["$spec.partialFilterExpression", { $literal: ONE_LIVE_BILL_PER_UNIT_PERIOD_INDEX.partialFilterExpression }] },
            unique: { $eq: ["$spec.unique", true] },
          },
        },
      ],
      cursor: {},
    })) as { cursor?: { firstBatch?: Array<{ sameKey?: boolean; sameFilter?: boolean; unique?: boolean }> } };
    rows = out.cursor?.firstBatch ?? [];
  } catch (e) {
    if (/NamespaceNotFound|ns does not exist/.test(String((e as Error).message))) return "ABSENT";
    throw e;
  }
  if (!rows.length) return "ABSENT";
  const r = rows[0];
  return r.sameKey && r.sameFilter && r.unique ? "CURRENT" : "OTHER";
}

/**
 * THE BACKFILL - the only writer here, and never on the count path.
 *
 * Makes `isVoided` agree with `status` on every bill: `CANCELLED` -> true, anything else -> false. The
 * LEGACY arm is the one F19 found missing: the previous two Prisma `updateMany`s filtered on
 * `isVoided: false` and `isVoided: true`, which are equalities, so a bill with no `isVoided` key (or an
 * explicit null) was touched by neither and stayed outside the index for good. Raw, because
 * `isVoided` is required in the schema and Prisma will not filter a required field on absence.
 */
export async function backfillIsVoided(db: RawDb): Promise<{ voided: number; unvoided: number; legacy: number }> {
  const run = async (q: Prisma.InputJsonObject, value: boolean) => {
    const out = (await db.$runCommandRaw({
      update: UTILITY_BILL_COLLECTION,
      updates: [{ q, u: { $set: { isVoided: value } }, multi: true }],
    })) as { nModified?: number };
    return Number(out.nModified ?? 0);
  };
  const ABSENT = { isVoided: { $nin: [true, false] } };
  // Legacy first, so the counts below describe only bills that HAD a flag and had it wrong.
  const legacy =
    (await run({ ...ABSENT, status: "CANCELLED" }, true)) + (await run({ ...ABSENT, status: { $ne: "CANCELLED" } }, false));
  const voided = await run({ status: "CANCELLED", isVoided: false }, true);
  const unvoided = await run({ status: { $ne: "CANCELLED" }, isVoided: true }, false);
  return { voided, unvoided, legacy };
}
