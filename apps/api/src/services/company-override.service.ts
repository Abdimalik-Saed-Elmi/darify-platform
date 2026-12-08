import prisma from "@/lib/prisma";
// Billing may not read core (ADR-009), and a building is core's. Platform holds the question; core
// answers it at the composition root. The architecture check caught the direct read this file
// started with, which is what it is for.
import { countBuildingsFor } from "@/areas/platform/ports/building-count";
// The one place SUKAAN_DB is read (kernel). Only the WRITE needs it: see `kindForClient`.
import { usePostgres } from "@/lib/db-provider";

/**
 * OVERRIDES, AND THE ONE PLACE THAT WORKS OUT WHAT A COMPANY PAYS (item 3 of the platform build;
 * the owner, PLATFORM.md section 2, 16 November 2026).
 *
 *   "An Override is what we give this one company on top of their plan: a discount, extra buildings,
 *    a module they did not buy, a trial end date. It is a record with a reason and a date, never an
 *    edited plan."
 *
 * Two things live here, and the second is what items 4 and 5 both read:
 *
 *   1. granting and revoking an override - each a record, each with its own reason;
 *   2. `companyBillingPicture`, the ONE function that says what a company pays and what it is
 *      entitled to: its plan's pinned version, plus its live overrides, against the buildings it
 *      actually has.
 *
 * WHAT THIS FILE MUST NEVER DO (his section 1, rule 1, and he asked to be told if it ever looked
 * like happening):
 *
 *   "The platform's billing is not the companies' accounting. Do not post it through the company
 *    ledger, the chart of accounts or anything a company can see... If you find yourself reusing the
 *    books engine for this, stop and tell me."
 *
 * So everything below is arithmetic over platform records. Nothing is posted, no journal entry is
 * written, no account is touched, and the books engine is not imported.
 */

export const OVERRIDE_KINDS = ["discount_amount", "discount_percent", "extra_buildings"] as const;
export type OverrideKind = (typeof OVERRIDE_KINDS)[number];

/*
 * ONE SPELLING OF AN OVERRIDE'S KIND, DECIDED HERE AND NOWHERE ELSE (#153, the first money write on PostgreSQL).
 *
 * `CompanyOverride.kind` is a String on MongoDB, written by `grantOverride` below in the lower-case spelling. On
 * PostgreSQL it is the enum CompanyOverrideKind (prisma/schema.postgres.prisma), whose rows are STORED in that same
 * lower-case spelling (@map) but which the PostgreSQL client hands back - and only accepts - by the enum's NAMES:
 * DISCOUNT_AMOUNT, DISCOUNT_PERCENT, EXTRA_BUILDINGS. The ADR-018 shim translates field names, not enum values.
 *
 * Before this, every comparison below was by the lower-case spelling, so on PostgreSQL every discount and every
 * extra-buildings grant was IGNORED - a discounted company was charged full price - and a grant could not be
 * written at all. MongoDB's answer is the reference, so:
 *
 *   - every reader compares `overrideKindOf(stored)`: the enum's three NAMES read as the lower-case kind they are
 *     stored as; any other value is read exactly as stored, as it always was. On MongoDB nothing the app writes
 *     changes meaning. (A row hand-written on MongoDB as exactly "DISCOUNT_AMOUNT" now counts, as it would after the
 *     PostgreSQL load; a mixed spelling such as "Discount_Amount" still matches no kind. Production count 4 counts
 *     both before this merges.)
 *   - every row this file hands back carries the lower-case spelling, so a response is the same on both databases;
 *   - the write sends the client the value it accepts (`kindForClient`).
 */
const CLIENT_NAME_OF_KIND: Readonly<Record<OverrideKind, string>> = {
  discount_amount: "DISCOUNT_AMOUNT",
  discount_percent: "DISCOUNT_PERCENT",
  extra_buildings: "EXTRA_BUILDINGS",
};
const KIND_OF_CLIENT_NAME: ReadonlyMap<string, OverrideKind> = new Map(
  OVERRIDE_KINDS.map((k) => [CLIENT_NAME_OF_KIND[k], k] as const),
);

/** A stored kind, as either client hands it back, in the one spelling every reader compares (MongoDB's). */
export function overrideKindOf(stored: unknown): string {
  const s = String(stored);
  return KIND_OF_CLIENT_NAME.get(s) ?? s;
}

/** The value THIS process's client accepts for a kind: the enum name on PostgreSQL, the stored spelling on MongoDB. */
export function kindForClient(kind: OverrideKind, postgres: boolean = usePostgres): string {
  return postgres ? CLIENT_NAME_OF_KIND[kind] : kind;
}

/** A row as this file hands it back: the same fields in the same order, the kind in its one spelling. */
function withKindSpelled<T extends { kind: unknown }>(row: T): Omit<T, "kind"> & { kind: string } {
  return { ...row, kind: overrideKindOf(row.kind) };
}

export class OverrideRuleError extends Error {
  constructor(
    readonly code:
      | "UNKNOWN_KIND"
      | "REASON_REQUIRED"
      | "COMPANY_NOT_FOUND"
      | "OVERRIDE_NOT_FOUND"
      | "ALREADY_REVOKED"
      | "BAD_VALUE"
      | "BAD_DATES",
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "OverrideRuleError";
  }
}

/**
 * "NOT REVOKED" IS NOT A QUESTION FOR THE DATABASE (the Mongo trap, hit for the third time here).
 *
 * An optional field that was never written is **missing**, not null, and `{ revokedAt: null }` does
 * not match a missing field. The documented workaround - `OR: [{ x: null }, { x: { isSet: false } }]`
 * - works on mongod and is not understood by the in-memory client the unit tests use, so a filter
 * written that way is a filter that behaves differently in the two places it runs. That is worse
 * than either behaviour.
 *
 * So the overrides of ONE COMPANY are read whole - there are a handful at most - and whether each is
 * in force is decided in TypeScript by `overrideIsLive`, which is also the function the dashboard
 * uses. One rule, one place, the same answer everywhere.
 */

const reasonOf = (reason: unknown) => {
  const r = typeof reason === "string" ? reason.trim() : "";
  if (!r) throw new OverrideRuleError("REASON_REQUIRED", "Give a reason for this override");
  return r;
};

export type GrantOverrideInput = {
  companyId: string;
  kind: unknown;
  amount?: number | null;
  percent?: number | null;
  buildings?: number | null;
  startsOn?: Date | null;
  endsOn?: Date | null;
  reason?: unknown;
  actorUserId?: string | null;
};

/** Granting one. The value must match the kind, so a "discount" cannot quietly carry no discount. */
export async function grantOverride(input: GrantOverrideInput) {
  if (!OVERRIDE_KINDS.includes(input.kind as OverrideKind)) {
    throw new OverrideRuleError("UNKNOWN_KIND", `Unknown override: ${String(input.kind)}`);
  }
  const kind = input.kind as OverrideKind;
  const reason = reasonOf(input.reason);

  const company = await prisma.company.findFirst({ where: { id: input.companyId, isDeleted: false }, select: { id: true } });
  if (!company) throw new OverrideRuleError("COMPANY_NOT_FOUND", "Company not found", 404);

  const amount = kind === "discount_amount" ? Number(input.amount ?? 0) : null;
  const percent = kind === "discount_percent" ? Number(input.percent ?? 0) : null;
  const buildings = kind === "extra_buildings" ? Number(input.buildings ?? 0) : null;

  if (kind === "discount_amount" && !(amount! > 0)) throw new OverrideRuleError("BAD_VALUE", "A discount must be more than nothing");
  if (kind === "discount_percent" && !(percent! > 0 && percent! <= 100)) throw new OverrideRuleError("BAD_VALUE", "A percentage discount is between 0 and 100");
  if (kind === "extra_buildings" && !Number.isInteger(buildings) ) throw new OverrideRuleError("BAD_VALUE", "Extra buildings must be a whole number");
  if (kind === "extra_buildings" && buildings === 0) throw new OverrideRuleError("BAD_VALUE", "Zero extra buildings is not an override");
  // A NEGATIVE GRANT IS NOT A SMALLER ALLOWANCE, IT IS A BIGGER BILL (the sixth ledger verdict on the
  // charge path, 17 November 2026). `buildings: -6` used to be accepted here and reduced the
  // allowance below zero, so a company holding three buildings was charged for four over it: 180 a
  // month against a 100 plan. The schema refuses it too; this is the one writer, and a caller that
  // does not come through zod must not be able to do it either.
  if (kind === "extra_buildings" && buildings! < 0) throw new OverrideRuleError("BAD_VALUE", "Extra buildings is a grant, not a reduction: it cannot be negative");

  const startsOn = input.startsOn ?? new Date();
  if (input.endsOn && input.endsOn.getTime() <= startsOn.getTime()) {
    throw new OverrideRuleError("BAD_DATES", "An override cannot end before it starts");
  }

  const row = await prisma.companyOverride.create({
    data: {
      companyId: company.id,
      // The client's own value for the kind (the enum name on PostgreSQL); stored as `kind` on both.
      kind: kindForClient(kind) as never,
      amount,
      percent,
      buildings,
      startsOn,
      endsOn: input.endsOn ?? null,
      reason,
      createdById: input.actorUserId ?? null,
      // Written explicitly: see NOT_REVOKED above.
      revokedAt: null,
      revokedById: null,
      revokedReason: null,
    },
  });
  return withKindSpelled(row);
}

/** Revoking one is its own record: taking a discount away is a decision too. */
export async function revokeOverride(input: { overrideId: string; reason?: unknown; actorUserId?: string | null }) {
  const reason = reasonOf(input.reason);
  const row = await prisma.companyOverride.findFirst({ where: { id: input.overrideId }, select: { id: true, revokedAt: true } });
  if (!row) throw new OverrideRuleError("OVERRIDE_NOT_FOUND", "Override not found", 404);
  if (row.revokedAt) throw new OverrideRuleError("ALREADY_REVOKED", "That override was already revoked", 409);
  const revoked = await prisma.companyOverride.update({
    where: { id: row.id },
    data: { revokedAt: new Date(), revokedById: input.actorUserId ?? null, revokedReason: reason },
  });
  return withKindSpelled(revoked);
}

/*
 * READING A STORED NUMBER THAT THE CHARGE WILL USE (the seventh ledger verdict, 17 November 2026).
 *
 * Every override value the bill is computed from comes back through one of these two. The writer and
 * the schema both refuse a bad value, and the reviewer confirmed from git history that neither a
 * negative discount nor a negative percent was ever writable through any app path - so this is not
 * patching a live hole. It is the same reasoning the grant clamp rests on, applied evenly: a row may
 * have been written before a rule existed, or by a migration, or by hand, and THIS is the function
 * the charge consults.
 *
 * `NaN` is handled because `Math.max(0, NaN)` is `NaN`, and a `NaN` reaching a payment gateway is a
 * worse outcome than any wrong number. A fraction is truncated for a count of buildings, because
 * two and a half buildings is not a quantity anybody granted.
 */
/** A non-negative whole count, for a grant of buildings. Anything else reads as none. */
const safeCount = (v: number | null | undefined): number => (Number.isFinite(v) ? Math.max(0, Math.trunc(v as number)) : 0);
/** A non-negative amount, for a discount in money or percent. Anything else reads as none. */
const safeAmount = (v: number | null | undefined): number => (Number.isFinite(v) ? Math.max(0, v as number) : 0);

/**
 * THE GRANTER COMES BACK WITH THE GRANT (the owner, 18 November 2026, 20:15 §3).
 *
 * His own example of what the company form should show is *"5 included by Growth - +3 granted 12 Nov
 * by Ahmed - reason: ..."*, and the screen could not say "by Ahmed": the row has carried
 * `createdById` since it was first written, and the API simply never returned a name. His words:
 * **"an override that records when and why but not by whom is the same fault as the module switch
 * recording 'no reason'."**
 *
 * `grantedBy` is `{ id, name }` or **null**, and null is the honest answer rather than a blank
 * pretending to be a person: a row granted before the actor was recorded, or by an account since
 * deleted, has no name to give. Nothing is invented - *"I would rather a line said less than said
 * something I would have to retract to an owner."*
 *
 * Reading `User` is within this area's rule: billing may read kernel and platform (ADR-009), and
 * `User` is platform. No core model is touched.
 */
export async function listOverrides(companyId: string, opts: { includeRevoked?: boolean } = {}) {
  const all = await prisma.companyOverride.findMany({
    where: { companyId },
    orderBy: [{ createdAt: "desc" }],
  });
  const rows = opts.includeRevoked ? all : all.filter((r) => !r.revokedAt);

  const granterIds = [...new Set(rows.map((r) => r.createdById).filter((id): id is string => !!id))];
  const granters = granterIds.length
    ? await prisma.user.findMany({ where: { id: { in: granterIds } }, select: { id: true, name: true } })
    : [];
  const nameById = new Map(granters.map((u) => [u.id, u.name]));

  return rows.map((row) => ({
    ...withKindSpelled(row),
    grantedBy:
      row.createdById && nameById.has(row.createdById)
        ? { id: row.createdById, name: nameById.get(row.createdById) ?? null }
        : null,
  }));
}

/** Is this override in force at `at`: granted, not revoked, started, not ended. */
export function overrideIsLive(o: { startsOn: Date; endsOn?: Date | null; revokedAt?: Date | null }, at: Date): boolean {
  if (o.revokedAt && o.revokedAt.getTime() <= at.getTime()) return false;
  if (o.startsOn.getTime() > at.getTime()) return false;
  if (o.endsOn && o.endsOn.getTime() <= at.getTime()) return false;
  return true;
}

export type BillingPicture = {
  companyId: string;
  companyName: string;
  plan: { id: string; name: string; version: number | null; retired: boolean } | null;
  /** What the company's own pinned version says, not what the plan says today. */
  pinned: { monthlyPrice: number; setupPrice: number; pricePerExtraBuilding: number; maxBuildings: number; maxStaffUsers: number } | null;
  /** What the plan would cost a NEW company today, for the one conversation that needs it. */
  listPrice: { monthlyPrice: number; maxBuildings: number } | null;
  buildingsUsed: number;
  buildingAllowance: number;
  extraBuildingsGranted: number;
  buildingsOverAllowance: number;
  extraBuildingCharge: number;
  discountAmount: number;
  discountPercent: number;
  /** The number a person reads out to a client: plan + extra buildings − discounts, never below zero. */
  effectiveMonthly: number;
  overrides: Array<{ id: string; kind: string; amount: number | null; percent: number | null; buildings: number | null; startsOn: Date; endsOn: Date | null; reason: string }>;
  /** True when the allowance is "unlimited" (-1), in which case nothing is ever over it. */
  unlimitedBuildings: boolean;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export type PinnedPricing = { monthlyPrice: number; setupPrice: number; pricePerExtraBuilding: number; maxBuildings: number; maxStaffUsers: number };
export type LiveOverride = { kind: string; amount: number | null; percent: number | null; buildings: number | null };

/**
 * THE ARITHMETIC, ON ITS OWN, SO THERE IS ONE OF IT.
 *
 * `companyBillingPicture` below reads one company; the platform dashboard (item 4) reads every
 * company in a handful of batched queries. Both call THIS, because the owner's section 5 asks the
 * Review step to show "what this company will pay and what they will get... because that is the
 * sentence that will be repeated to the client, and it should come from the system rather than from
 * memory" - and a sentence that comes from two calculations comes from neither.
 *
 * The order is his: the pinned price, plus the buildings over the allowance at the pinned rate,
 * minus the percentage, minus the money off. Never below zero.
 */
/**
 * THE GRANTED EXTRA BUILDINGS, SUMMED AND CLAMPED, IN ONE PLACE (18 November 2026, item 2).
 *
 * This was inline in `computeBilling` and so the BILL was the only thing that knew about a grant.
 * `resolvePlanLimits` - what a company is ALLOWED - read the plan's count alone and never an
 * override, so a grant of three with its reason and its date moved the bill and not the limit: the
 * company was charged as though it had eight included and refused the sixth building. The door that
 * asks for a reason was the door that did nothing.
 *
 * Both readers now call this, so the number has one source and one clamp. Clamped PER ROW, which is
 * the stricter half of the 17 November finding: a stored `-6` is not a smaller allowance, it is not
 * a grant at all, and on the limit side a negative sum would refuse a building a company already
 * holds.
 */
export function grantedExtraBuildings(live: readonly LiveOverride[]): number {
  return live.filter((o) => overrideKindOf(o.kind) === "extra_buildings").reduce((n, o) => n + safeCount(o.buildings), 0);
}

export function computeBilling(pinned: PinnedPricing | null, live: LiveOverride[], buildingsUsed: number) {
  /*
   * A NEGATIVE GRANT CONTRIBUTES NOTHING, and this is the clamp that actually closes finding 1.
   *
   * The first fix clamped the ALLOWANCE at zero, and the test written for it caught that that is not
   * enough: with five buildings included and a stored grant of -6, the allowance clamped to 0 and a
   * company holding three buildings was still charged for three "over" it. The grant is what must be
   * clamped, because a negative grant is not a smaller allowance - it is not a grant at all.
   *
   * Clamped per ROW rather than on the sum, so one bad row cannot cancel out a real one either.
   */
  const extraBuildingsGranted = grantedExtraBuildings(live);
  const discountAmount = live.filter((o) => overrideKindOf(o.kind) === "discount_amount").reduce((n, o) => n + safeAmount(o.amount), 0);
  const discountPercent = live.filter((o) => overrideKindOf(o.kind) === "discount_percent").reduce((n, o) => n + safeAmount(o.percent), 0);

  const included = pinned?.maxBuildings ?? 0;
  const unlimitedBuildings = included < 0;
  /*
   * THE CLAMP, AND IT IS THE ONE THAT MATTERS (the sixth ledger verdict, 17 November 2026).
   *
   * The schema and the writer now both refuse a negative grant, but a row written before they did
   * may already be in a database, and THIS is the function the charge reads. Without the clamp, a
   * stored `-6` makes the allowance negative, a company holding three buildings is four "over", and
   * a 100/month plan asks a client's phone for 180.
   *
   * There is a second hazard in the same line: -1 is the sentinel every other reader in this codebase
   * takes to mean "unlimited", while `unlimitedBuildings` is derived from the PINNED value above and
   * would still say false. So an unclamped sum could hand out -1 meaning "nothing allowed" to a
   * reader that reads it as "everything allowed". Clamping at zero closes both.
   */
  const buildingAllowance = unlimitedBuildings ? -1 : Math.max(0, included + extraBuildingsGranted);
  const buildingsOverAllowance = unlimitedBuildings ? 0 : Math.max(0, buildingsUsed - buildingAllowance);
  const extraBuildingCharge = round2(buildingsOverAllowance * (pinned?.pricePerExtraBuilding ?? 0));

  const beforeDiscount = round2((pinned?.monthlyPrice ?? 0) + extraBuildingCharge);
  const afterPercent = round2(beforeDiscount * (1 - Math.min(discountPercent, 100) / 100));
  const effectiveMonthly = Math.max(0, round2(afterPercent - discountAmount));

  return {
    extraBuildingsGranted,
    discountAmount,
    discountPercent,
    buildingAllowance,
    buildingsOverAllowance,
    extraBuildingCharge,
    effectiveMonthly,
    unlimitedBuildings,
  };
}

/**
 * THE ONE PLACE THAT SAYS WHAT A COMPANY PAYS. The platform dashboard's upsell list (item 4) and the
 * registration wizard's review paragraph (item 5) both read this, so the sentence a client is told
 * comes from one calculation rather than from two screens that drifted.
 *
 * The order is his: the plan's pinned price, plus the buildings over the allowance at the pinned
 * per-building rate, minus the discounts. A discount never takes a bill below zero.
 */
export async function companyBillingPicture(companyId: string, at: Date = new Date()): Promise<BillingPicture> {
  const company = await prisma.company.findFirst({
    where: { id: companyId, isDeleted: false },
    select: {
      id: true,
      name: true,
      currentPlanId: true,
      currentMembershipId: true,
    },
  });
  if (!company) throw new OverrideRuleError("COMPANY_NOT_FOUND", "Company not found", 404);

  const [plan, membership, buildingsUsed, overrides] = await Promise.all([
    company.currentPlanId
      ? prisma.subscriptionPlan.findFirst({
          where: { id: company.currentPlanId },
          select: { id: true, name: true, monthlyPrice: true, setupPrice: true, pricePerExtraBuilding: true, maxBuildings: true, maxStaffUsers: true, currentVersion: true, retiredAt: true },
        })
      : null,
    prisma.companyMembership.findFirst({
      where: { companyId, ...(company.currentMembershipId ? { id: company.currentMembershipId } : {}) },
      orderBy: { startDate: "desc" },
      select: { id: true, planVersionId: true },
    }),
    countBuildingsFor(companyId),
    /*
     * #153: IN MONGODB'S ORDER ON BOTH DATABASES. This read has no order, and the picture answers its rows in the order
     * read: MongoDB hands a collection back in its natural (insertion) order, PostgreSQL in whatever order its heap holds
     * them - a row updated since moves. The write comparator found the bill's list of overrides in a different order on
     * the two. MongoDB is the reference, so its read is left exactly as it was; on PostgreSQL the same order is asked
     * for: the imported rows by their MongoDB _id (legacy_id - an ObjectId sorts in the order it was made, which is the
     * order MongoDB inserted it), then the rows written since, which MongoDB would have appended, by the instant each
     * was granted. Not createdAt alone: a row's createdAt need not be its insertion order (an import sets it).
     */
    prisma.companyOverride.findMany(
      usePostgres
        ? ({ where: { companyId }, orderBy: [{ legacyId: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }, { id: "asc" }] } as never)
        : { where: { companyId } },
    ),
  ]);

  const pinnedVersion = membership?.planVersionId
    ? await prisma.subscriptionPlanVersion.findFirst({
        where: { id: membership.planVersionId },
        select: { version: true, monthlyPrice: true, setupPrice: true, pricePerExtraBuilding: true, maxBuildings: true, maxStaffUsers: true },
      })
    : null;

  // No pinned version (a plan seeded before item 2): the plan's own prices are the honest fallback,
  // and the version reads as null rather than pretending to be 1.
  const pinned = pinnedVersion
    ? {
        monthlyPrice: pinnedVersion.monthlyPrice,
        setupPrice: pinnedVersion.setupPrice,
        pricePerExtraBuilding: pinnedVersion.pricePerExtraBuilding,
        maxBuildings: pinnedVersion.maxBuildings,
        maxStaffUsers: pinnedVersion.maxStaffUsers,
      }
    : plan
      ? {
          monthlyPrice: plan.monthlyPrice,
          setupPrice: plan.setupPrice,
          pricePerExtraBuilding: plan.pricePerExtraBuilding,
          maxBuildings: plan.maxBuildings,
          maxStaffUsers: plan.maxStaffUsers,
        }
      : null;

  const live = overrides.filter((o) => overrideIsLive(o, at));
  const sums = computeBilling(pinned, live, buildingsUsed);
  const { extraBuildingsGranted, discountAmount, discountPercent, buildingAllowance, buildingsOverAllowance, extraBuildingCharge, effectiveMonthly, unlimitedBuildings } = sums;

  return {
    companyId: company.id,
    companyName: company.name,
    plan: plan ? { id: plan.id, name: plan.name, version: pinnedVersion?.version ?? null, retired: !!plan.retiredAt } : null,
    pinned,
    listPrice: plan ? { monthlyPrice: plan.monthlyPrice, maxBuildings: plan.maxBuildings } : null,
    buildingsUsed,
    buildingAllowance,
    extraBuildingsGranted,
    buildingsOverAllowance,
    extraBuildingCharge,
    discountAmount: round2(discountAmount),
    discountPercent: round2(discountPercent),
    effectiveMonthly,
    overrides: live.map((o) => ({ id: o.id, kind: overrideKindOf(o.kind), amount: o.amount, percent: o.percent, buildings: o.buildings, startsOn: o.startsOn, endsOn: o.endsOn, reason: o.reason })),
    unlimitedBuildings,
  };
}
