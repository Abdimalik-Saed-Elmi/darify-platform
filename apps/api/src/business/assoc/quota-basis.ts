/**
 * The quota tool, stage one (the owner, 18 November 2026, section 4 of 14:00 and of 15:25). Pure.
 *
 *   "Never ask a person for a percentage. Ask for the thing the percentage is computed from."
 *
 * Three bases, and this file does the arithmetic:
 *   - AREA:  each Unit's size over the total size;
 *   - EQUAL: every Unit the same;
 *   - VALUE: each Unit's typed value over the total value.
 *
 * It returns a whole schedule in integer basis points summing to exactly QUOTA_WHOLE (10000), and
 * WHICH Units took a leftover point, so the screen can name every one of them before anybody saves.
 *
 * THE REMAINDER RULE (the owner, 18 November 2026, 20:15 section 1, ruling against his own earlier
 * wording): LARGEST REMAINDER.
 *
 *     Every Unit gets floor(10000 x its number / the total). Whatever is left over - the points the
 *     flooring dropped, always fewer than the number of Units - is handed out ONE POINT AT A TIME to
 *     the Units with THE LARGEST FRACTIONAL PARTS. Units whose fractional parts are EQUAL take it in
 *     the order the Units were given, which `association.service.ts` makes UNIT NUMBER, ASCENDING.
 *
 *   So three equal Units are 3333 x 3 = 9999 and the first of them takes the one point: 3334, 3333,
 *   3333. Seventy equal Units are 142 x 70 = 9940 and the first sixty by unit number take a point
 *   each: sixty at 143 and ten at 142. The worst gap between two identical Units is ONE basis point.
 *
 *   WHAT THIS REPLACED, and why it is on the record: until that ruling the whole leftover went to one
 *   Unit, the largest. On seventy equal Units that one Unit held 202 beside neighbours at 142 - "a man
 *   paying 42% more levy than his neighbour because he was first in a list is not a rounding detail,
 *   it is a bill he would be right to refuse." "The screen says which" survives, and now says which
 *   UNITS: `ParticipationQuota.tookRemainder` means "took one of the leftover points" and several rows
 *   carry it - exactly as many rows as there were points.
 *
 *   EQUAL FRACTIONAL PARTS ARE THE NORMAL CASE, not the edge: on an EQUAL schedule every Unit ties, so
 *   the tie-break decides every point. It is therefore deterministic and NAMED (`QUOTA_REMAINDER_RULE`
 *   is returned by the preview beside the Units): "a figure that moves between two identical saves is
 *   a figure nobody can defend in front of an owner." The pure function below knows only "the order
 *   given"; the service sorts by unit number (read as a number: 2 before 10), then by id, before it
 *   calls, so the order a screen sent the Units in changes nothing.
 *
 *   THE ARITHMETIC IS CORE'S, not a second copy: `standingSharesWithDesignatedHolder`
 *   (src/business/core/ownership-shares.ts) apportions a STANDING share by largest remainder with a
 *   recorded tie-break, and its header says why such a share never rotates - "a rotating share would
 *   be an ownership percentage that changes with no transaction behind it". A Participation Quota is a
 *   standing fact in the same sense, so it uses the standing rule and never the levy run's rotating
 *   one (src/utils/apportion.ts). That function breaks ties by its designated holder and then by key,
 *   ascending; here each Unit's key is its POSITION in the order given (zero-padded, so text order is
 *   position order) and the designated holder is the first position, which makes "holder first, then
 *   key ascending" one rule: the order given.
 *
 * A REFUSAL IS BY NAME. An AREA schedule with a Unit that has no size is refused, naming the Unit: a
 * silent zero would hand that owner a free ride paid for by his neighbours. A VALUE that is missing,
 * zero or negative is refused the same way.
 *
 * THIS IS A CONVENIENCE, NEVER A BYPASS. What it returns is still put through `quotaScheduleFailures`
 * (quota-rules.ts) and the post-write re-proof in `changeMembership`, exactly as a hand-typed schedule
 * is. In particular a Unit so small that it ends on 0 basis points comes out of here as 0 and is
 * refused THERE: zero share stays refused (the owner, 20:15 section 4 - a Unit that owes nothing is
 * left out of the basis, never given a zero share), and it is not settled in this file by quietly
 * bumping the figure to 1.
 *
 * Integers only once the inputs are scaled (thousandths; BigInt for the products), for ADR-010's reason.
 *
 * WHAT IS KEPT IS THE INTEGER (`basisInputThousandths`), never the float a person typed or a Unit
 * recorded. On the VALUE basis the input is a Unit's worth, which is money, and ADR-010 holds no new
 * money as a float; and the integer is EXACTLY the number the apportionment divided, so an audit can
 * re-derive every figure of a schedule from its stored rows alone: floor(10000 x thousandths / sum of
 * thousandths), plus ONE point on each row marked `tookRemainder`. An equal share is 1.000, stored as 1000.
 */

import { type UnitLabel } from "@/business/assoc/quota-rules";
import { standingSharesWithDesignatedHolder } from "@/business/core/ownership-shares";

export const QUOTA_BASES = ["AREA", "EQUAL", "VALUE"] as const;
export type QuotaBasis = (typeof QUOTA_BASES)[number];

/**
 * The rule above, as a code the API returns beside the Units that took a point, so a screen can word
 * it. It names the tie-break as well as the method, because on an equal-share building the tie-break
 * is what decides every point.
 */
export const QUOTA_REMAINDER_RULE = "LARGEST_REMAINDER_TIES_BY_UNIT_NUMBER_ASCENDING" as const;

/**
 * One Unit and the number its share is computed from: its area (AREA), its typed value (VALUE).
 * Ignored for EQUAL. Null or undefined means "there is none", which AREA and VALUE refuse by name.
 */
export type QuotaBasisUnit = { unitId: string; input?: number | null };

export type ComputedQuota = {
  unitId: string;
  basisPoints: number;
  /**
   * The number this Unit's share was computed from, in THOUSANDTHS, as a whole number: 85.5 square
   * metres is 85500, a value of 250000 is 250000000, an equal share is 1000. It is the weight the
   * apportionment used, to the digit. Stored on the row.
   */
  basisInputThousandths: number;
  /** True on every Unit that took ONE of the leftover points; false everywhere when the split was exact. */
  tookRemainder: boolean;
};

export type ComputedQuotaSchedule = {
  basis: QuotaBasis;
  /** In the order the Units were given. */
  quotas: ComputedQuota[];
  /**
   * How many points the flooring left over, and the Units that took one each, in the order given
   * (`unitIds.length === points`, always). Null when the split was exact.
   */
  remainder: { unitIds: string[]; points: number } | null;
};

/** The inputs cannot be turned into a schedule. One sentence per reason, each naming its Unit. */
export class QuotaBasisError extends Error {
  constructor(public readonly failures: string[]) {
    super(failures.join(" "));
    this.name = "QuotaBasisError";
  }
}

/** Inputs are held to three decimals (a thousandth of a square metre, a tenth of a cent). */
const SCALE = 1000;
/**
 * The largest input the arithmetic is EXACT for: its thousandths must be a whole number a JavaScript
 * number holds exactly (below 2^53), and the read side hands the kept figure back as a plain number.
 * 1e12 leaves room to spare: a million million of the typed currency for one Unit. This is about the
 * figure being representable at all, not about the column (`basisInputThousandths` is a BigInt; the
 * 32-bit ceiling it had for an afternoon, which refused a 57,000,000-shilling flat, is gone).
 */
const MAX_INPUT = 1e12;

const byId: UnitLabel = (id) => id;
const WORD: Record<Exclude<QuotaBasis, "EQUAL">, string> = { AREA: "size", VALUE: "value" };

/** The whole-number weight of each Unit, or the reasons there is none. */
function weights(basis: QuotaBasis, units: readonly QuotaBasisUnit[], unitLabel: UnitLabel): { parts: number[]; failures: string[] } {
  const failures: string[] = [];
  const parts: number[] = [];
  const seen = new Set<string>();
  if (!units.length) failures.push("An Association's quota schedule needs at least one Unit.");
  for (const u of units) {
    const name = `Unit ${unitLabel(u.unitId)}`;
    if (seen.has(u.unitId)) failures.push(`${name} is on the schedule twice. Give it one line.`);
    seen.add(u.unitId);
    if (basis === "EQUAL") {
      parts.push(SCALE); // one equal share, 1.000
      continue;
    }
    const word = WORD[basis];
    const n = u.input;
    let part = 0;
    if (n === null || n === undefined) {
      failures.push(
        basis === "AREA"
          ? `${name} has no size recorded, so its share by area cannot be worked out. Record its size, or choose another basis.`
          : `${name} has no value. Type a value for every Unit, or choose another basis.`,
      );
    } else if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) {
      failures.push(`${name}'s ${word} must be more than zero.`);
    } else if (n > MAX_INPUT) {
      failures.push(`${name}'s ${word} is too large to work with.`);
    } else {
      part = Math.round(n * SCALE);
      if (part < 1) failures.push(`${name}'s ${word} is too small to work with: the smallest is ${1 / SCALE}.`);
    }
    parts.push(part);
  }
  return { parts, failures };
}

/** Why these inputs cannot be turned into a schedule; empty when they can. */
export function quotaBasisFailures(basis: QuotaBasis, units: readonly QuotaBasisUnit[], unitLabel: UnitLabel = byId): string[] {
  return weights(basis, units, unitLabel).failures;
}

/**
 * The schedule for a basis: integer basis points summing to exactly 10000, and which Units took a
 * leftover point. Throws `QuotaBasisError` (naming each Unit) when a Unit has no usable number.
 *
 * THE ORDER GIVEN IS THE TIE-BREAK: among Units with equal fractional parts, an earlier Unit takes a
 * point before a later one.
 */
export function computeQuotaSchedule(basis: QuotaBasis, units: readonly QuotaBasisUnit[], unitLabel: UnitLabel = byId): ComputedQuotaSchedule {
  const { parts, failures } = weights(basis, units, unitLabel);
  if (failures.length) throw new QuotaBasisError(failures);

  // THE REMAINDER RULE, by core's standing-share function. A Unit's key is its position in the order
  // given, zero-padded so that the function's last tie-break (key, ascending, as text) is that order;
  // the designated holder is the first position, which the same order already puts first.
  const width = String(units.length).length;
  const key = (i: number) => String(i).padStart(width, "0");
  const shares = standingSharesWithDesignatedHolder(parts.map((p, i) => ({ key: key(i), parts: p })), key(0));

  const quotas = units.map((u, i) => ({ unitId: u.unitId, basisPoints: shares[i].basisPoints, basisInputThousandths: parts[i], tookRemainder: shares[i].residual }));
  const took = quotas.filter((q) => q.tookRemainder).map((q) => q.unitId);
  return { basis, quotas, remainder: took.length ? { unitIds: took, points: took.length } : null };
}
