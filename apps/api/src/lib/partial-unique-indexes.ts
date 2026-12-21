/**
 * Tier 2's partial unique indexes (ADR-001 raw index script; ADR-037; the
 * BASELINE-CUTOVER-plan.md §7 index step). They are NOT declared in
 * schema.prisma: Prisma cannot declare a partial index for MongoDB, `db push`
 * leaves partial indexes alone, and an `@@unique` on the same fields would
 * make every later push fail. Never add an `@@unique` on these fields.
 *
 * Every index covers only documents created at or after the cutoff T
 * (src/config/uniqueness-cutoff.ts), so historical duplicates are tolerated.
 *
 * `applyPartialUniqueIndexes` is idempotent and all-or-nothing:
 *  1. it checks every index first: an index of the same name must match
 *     exactly, and no duplicate may exist among the covered documents;
 *  2. only if every check passes does it create the missing indexes; if a
 *     create still fails, the indexes it created in this run are dropped again.
 * It talks to the database through `run(command)`, with commands in MongoDB
 * extended JSON (dates as { $date }), so the same code runs through Prisma's
 * $runCommandRaw (golden-master hook) and the mongodb driver (the script).
 */

export type RunCommand = (command: Record<string, unknown>) => Promise<unknown>;

export type PartialUniqueIndex = {
  collection: string;
  /** Prisma's own name for the unique on these fields, so P2002 handling keeps working. */
  name: string;
  key: Record<string, 1>;
  /** Which fix needs it, for the report. */
  reason: string;
  /** The filter besides createdAt >= T (e.g. the field must be a string). */
  extraFilter?: Record<string, unknown>;
};

export const PARTIAL_UNIQUE_INDEXES: PartialUniqueIndex[] = [
  {
    collection: "FinancialPayment",
    name: "FinancialPayment_companyId_gatewayReference_key",
    key: { companyId: 1, gatewayReference: 1 },
    reason: "M1: one WaafiPay transaction gives at most one payment",
    extraFilter: { gatewayReference: { $type: "string" } },
  },
  {
    // BASELINE-CUTOVER-plan.md §7.2: the name Prisma would give @@unique([companyId, receiptNumber]).
    collection: "FinancialPayment",
    name: "FinancialPayment_companyId_receiptNumber_key",
    key: { companyId: 1, receiptNumber: 1 },
    reason: "M2: no two receipts of a Company share a number (from the cutoff)",
  },
  {
    // M14 (Brief 14 H ledger review 2, G4): two bulk rent runs at once, or a run re-entered after a
    // stop, must not leave a second charge for the same Unit, utility type and period. It covers the
    // charges the overlap refusal counts (prepareUtilityCharge: isDeleted false). A Utility Charge
    // has no cancelled state: its soft delete is its cancellation. A duplicate key is answered as
    // that refusal (isUtilityChargePeriodTaken in utility-charge.service.ts).
    collection: "UtilityCharge",
    name: "UtilityCharge_companyId_unitId_type_periodStart_key",
    key: { companyId: 1, unitId: 1, type: 1, periodStart: 1 },
    reason: "M14: one Utility Charge per Unit, utility type and period start (not deleted)",
    extraFilter: { isDeleted: false },
  },
  // ----- brief 14 D -----
  // Ledger review F2: "one held reservation per Unit" made race-safe natively. A partial filter can
  // say "state is HELD" but not "and holdUntil has not passed" (that is a comparison with today),
  // so the index covers every HELD record, lapsed or live. The service agrees: a Unit with a HELD
  // reservation whose hold has lapsed takes no new reservation until that deposit is refunded
  // (reservation.service.ts). Leases are not affected: a lapsed hold frees the Unit for them.
  {
    collection: "pm_reservations",
    name: "Reservation_companyId_unitId_key",
    key: { companyId: 1, unitId: 1 },
    reason: "brief 14 D (R10-D2; ledger review F2): one HELD reservation per Unit",
    extraFilter: { state: "HELD" },
  },
  // ----- end brief 14 D -----
  {
    // PostgreSQL's is in prisma/migrations-postgres/0008. The second of two requests that both found no attempt in
    // flight is answered 409 PAYMENT_IN_PROGRESS (initiateInvoiceWaafiPayment).
    collection: "waafipay_transactions",
    name: "one_waafi_attempt_per_invoice",
    // companyId adds nothing to the rule (an Invoice has one Company); { invoiceId: 1 } is already a plain index's key.
    key: { companyId: 1, invoiceId: 1 },
    reason: "one WaafiPay attempt in flight per Invoice, claimed before WaafiPay is called",
    extraFilter: { status: { $in: ["PENDING", "PROCESSING"] } },
  },
  {
    // The same rule for the platform's subscription payments, per Company (PlatformWaafiPayController). PostgreSQL's is
    // in prisma/migrations-postgres/0008.
    collection: "platform_waafipay_transactions",
    name: "one_platform_waafi_attempt_per_company",
    key: { companyId: 1 },
    reason: "one WaafiPay subscription payment in flight per Company, claimed before WaafiPay is called",
    extraFilter: { status: { $in: ["PENDING", "PROCESSING"] } },
  },
];

/** The M14 index's name: the target of the P2002 that answers a concurrent second charge. */
export const UTILITY_CHARGE_PERIOD_INDEX = "UtilityCharge_companyId_unitId_type_periodStart_key";

/** Brief 14 D: the reservation index on its own, for the pm tests that build it. */
export const RESERVATION_HELD_INDEX: PartialUniqueIndex = PARTIAL_UNIQUE_INDEXES.find((i) => i.collection === "pm_reservations")!;

export const partialFilterFor = (index: PartialUniqueIndex, cutoff: Date): Record<string, unknown> => ({
  ...(index.extraFilter ?? {}),
  createdAt: { $gte: { $date: cutoff.toISOString() } },
});

export type IndexState = "EXISTS" | "CREATED" | "WOULD_CREATE" | "CONFLICT" | "DUPLICATES" | "FAILED" | "DROPPED" | "ABSENT";
export type IndexReport = { name: string; collection: string; state: IndexState; detail: string };

type IndexSpec = { name: string; key: Record<string, unknown>; unique?: boolean; partialFilterExpression?: Record<string, unknown> };

const firstBatch = (res: unknown): Array<Record<string, unknown>> =>
  ((res as { cursor?: { firstBatch?: Array<Record<string, unknown>> } })?.cursor?.firstBatch ?? []);

/** Dates come back as Date (driver) or { $date: string | { $numberLong } } (Prisma); compare as ISO. */
export function normalizeDates(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(normalizeDates);
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    // Canonical extended JSON wraps numbers: { $numberInt: "1" }, { $numberLong }, { $numberDouble }.
    for (const k of ["$numberInt", "$numberLong", "$numberDouble"]) {
      if (k in o && Object.keys(o).length === 1) return Number(o[k]);
    }
    if ("$date" in o && Object.keys(o).length === 1) {
      const d = o.$date as unknown;
      if (typeof d === "string") return new Date(d).toISOString();
      if (d && typeof d === "object" && "$numberLong" in (d as object)) return new Date(Number((d as { $numberLong: string }).$numberLong)).toISOString();
      if (typeof d === "number") return new Date(d).toISOString();
    }
    return Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, normalizeDates(v)]));
  }
  return value;
}

const same = (a: unknown, b: unknown) => JSON.stringify(normalizeDates(a)) === JSON.stringify(normalizeDates(b));

async function listIndexes(run: RunCommand, collection: string): Promise<IndexSpec[]> {
  try {
    return firstBatch(await run({ listIndexes: collection })) as unknown as IndexSpec[];
  } catch (err) {
    // NamespaceNotFound (26): the collection does not exist yet, so it has no indexes.
    const text = err instanceof Error ? err.message : String(err);
    if (/NamespaceNotFound|ns does not exist|\b26\b/.test(text)) return [];
    throw err;
  }
}

/** Duplicate groups among the documents the index would cover. */
async function duplicatesCovered(run: RunCommand, index: PartialUniqueIndex, cutoff: Date) {
  const group: Record<string, string> = {};
  for (const field of Object.keys(index.key)) group[field] = `$${field}`;
  const res = await run({
    aggregate: index.collection,
    pipeline: [
      { $match: partialFilterFor(index, cutoff) },
      { $group: { _id: group, n: { $sum: 1 }, firstAt: { $min: "$createdAt" }, lastAt: { $max: "$createdAt" } } },
      { $match: { n: { $gt: 1 } } },
      { $sort: { lastAt: -1 } },
    ],
    cursor: {},
  });
  const groups = firstBatch(res).map((g) => normalizeDates(g) as Record<string, unknown>);
  return {
    groups: groups.length,
    rows: groups.reduce((s, g) => s + Number(g.n ?? 0), 0),
    latest: groups.length ? (groups[0].lastAt as string) : null,
  };
}

export async function applyPartialUniqueIndexes(
  run: RunCommand,
  cutoff: Date,
  options: { dryRun?: boolean; indexes?: PartialUniqueIndex[] } = {},
): Promise<{ ok: boolean; reports: IndexReport[] }> {
  const indexes = options.indexes ?? PARTIAL_UNIQUE_INDEXES;
  const reports: IndexReport[] = [];
  const toCreate: PartialUniqueIndex[] = [];

  // 1. Check everything before changing anything.
  for (const index of indexes) {
    const filter = partialFilterFor(index, cutoff);
    const existing = await listIndexes(run, index.collection);
    const byName = existing.find((i) => i.name === index.name);
    // A plain, non-unique index on the same key (Prisma's @@index, e.g. platform_waafipay_transactions.companyId) may
    // stand beside the partial unique one: MongoDB keeps both, as their options differ (measured on 8.2). A unique one may not.
    const byKey = existing.find((i) => i.name !== index.name && same(i.key, index.key) && (i.unique === true || i.partialFilterExpression !== undefined));
    if (byName) {
      const matches = same(byName.key, index.key) && byName.unique === true && same(byName.partialFilterExpression ?? null, filter);
      reports.push(
        matches
          ? { name: index.name, collection: index.collection, state: "EXISTS", detail: `already in place (createdAt >= ${cutoff.toISOString()})` }
          : {
              name: index.name,
              collection: index.collection,
              state: "CONFLICT",
              detail: `an index of this name exists with a different definition: ${JSON.stringify(normalizeDates(byName))}. Not changed; resolve by hand (indexes-up never drops an index it did not just create).`,
            },
      );
      continue;
    }
    if (byKey) {
      reports.push({
        name: index.name,
        collection: index.collection,
        state: "CONFLICT",
        detail: `index ${byKey.name} already covers the same key ${JSON.stringify(index.key)}. A non-partial unique (e.g. an @@unique pushed by prisma db push) must not coexist with the partial one.`,
      });
      continue;
    }
    const dup = await duplicatesCovered(run, index, cutoff);
    if (dup.groups > 0) {
      reports.push({
        name: index.name,
        collection: index.collection,
        state: "DUPLICATES",
        detail:
          `REFUSED: ${dup.groups} duplicate group(s) (${dup.rows} documents) were created at or after the cutoff ${cutoff.toISOString()}; ` +
          `the latest duplicate was created ${dup.latest}. The cutoff is set too early: it must be later than the last historical duplicate (D1).`,
      });
      continue;
    }
    toCreate.push(index);
    reports.push({ name: index.name, collection: index.collection, state: "WOULD_CREATE", detail: `${index.reason}; covers createdAt >= ${cutoff.toISOString()}` });
  }

  if (reports.some((r) => r.state === "CONFLICT" || r.state === "DUPLICATES")) {
    for (const r of reports) if (r.state === "WOULD_CREATE") r.detail = `not created (another index failed its check; nothing was changed). ${r.detail}`;
    return { ok: false, reports };
  }
  if (options.dryRun) return { ok: true, reports };

  // 2. Create; on any failure, drop what this run created (no half state).
  const created: PartialUniqueIndex[] = [];
  for (const index of toCreate) {
    const report = reports.find((r) => r.name === index.name)!;
    try {
      await run({
        createIndexes: index.collection,
        indexes: [{ key: index.key, name: index.name, unique: true, partialFilterExpression: partialFilterFor(index, cutoff) }],
      });
      created.push(index);
      report.state = "CREATED";
    } catch (err) {
      report.state = "FAILED";
      report.detail = `create failed: ${err instanceof Error ? err.message : String(err)}`;
      for (const done of created) {
        await run({ dropIndexes: done.collection, index: done.name });
        const r = reports.find((x) => x.name === done.name)!;
        r.state = "DROPPED";
        r.detail = "created in this run, then dropped again because a later index failed (no half state)";
      }
      return { ok: false, reports };
    }
  }
  return { ok: true, reports };
}

/** The reverse step (BASELINE-CUTOVER-plan.md §7.7): drops only the indexes named above. */
export async function dropPartialUniqueIndexes(run: RunCommand, options: { dryRun?: boolean; indexes?: PartialUniqueIndex[] } = {}) {
  const reports: IndexReport[] = [];
  for (const index of options.indexes ?? PARTIAL_UNIQUE_INDEXES) {
    const existing = await listIndexes(run, index.collection);
    if (!existing.some((i) => i.name === index.name)) {
      reports.push({ name: index.name, collection: index.collection, state: "ABSENT", detail: "not present" });
      continue;
    }
    if (!options.dryRun) await run({ dropIndexes: index.collection, index: index.name });
    reports.push({ name: index.name, collection: index.collection, state: "DROPPED", detail: options.dryRun ? "would drop" : "dropped" });
  }
  return reports;
}
