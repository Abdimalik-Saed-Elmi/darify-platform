/*
 * PROVE THE `#` TOKEN BOTH WAYS - it must CLAIM its own segment and REFUSE a nested one.
 *
 * `#` was added to `keyMatches` (expected-differences-judge.ts) because `--record` wrote an array
 * index as the WIDE wildcard, the wide wildcard spans `/`, and the class for the six Building ids of
 * `GET /api/v1/manager/buildings` therefore also claimed `/data/0/units/5/id`. It recorded 6 and claimed 96,
 * and the judge then called 29 classes MOVED on the next run of the same unchanged data. A class
 * that claims another class's differences pins the wrong membersSha, which is the one thing
 * membersSha exists to prevent.
 *
 * A matcher is only proved when it is shown to say NO as well as YES, so half of these cases expect
 * false. The last two also pin `*`'s old behaviour, including that it still spans `/`: M1c's
 * committed expected-differences.json is written in `*`, and narrowing it would move a certified
 * file's meaning without anybody deciding to.
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/m2/prove-key-matches.ts
 *
 * The verdict is this script's EXIT CODE: 0 all cases hold, 1 one did not.
 */
import { keyMatches } from "../ab-comparator/expected-differences-judge";

const CASES: Array<{ pattern: string; key: string; want: boolean; why: string }> = [
  { pattern: "GET /r | * | /data/#/id", key: "GET /r | building A | /data/0/id", want: true, why: "# claims its own segment" },
  { pattern: "GET /r | * | /data/#/id", key: "GET /r | building A | /data/0/units/5/id", want: false, why: "# REFUSES a nested id - the defect it exists for" },
  { pattern: "GET /r | * | /data/#/id", key: "GET /r | b | /data/12/id", want: true, why: "# claims a two-digit index" },
  { pattern: "GET /r | * | /data/#/units/#/id", key: "GET /r | b | /data/0/units/5/id", want: true, why: "two # claim two segments" },
  { pattern: "GET /r | * | /data/#/units/#/id", key: "GET /r | b | /data/0/id", want: false, why: "two # do not claim a shorter pointer" },
  { pattern: "GET /r | * | /data/#/id", key: "GET /other | b | /data/0/id", want: false, why: "a different route is refused" },
  { pattern: "GET /r | * | /(http status)", key: "GET /r | b | /(http status)", want: true, why: "a literal pointer with no token" },
  { pattern: "GET /r | * | /data/#/id", key: "GET /r | a name with spaces | /data/3/id", want: true, why: "the request-name wildcard still spans anything" },
  { pattern: "GET /r | * | /data/*/legacyId", key: "GET /r | b | /data/0/legacyId", want: true, why: "* unchanged: claims its own segment" },
  { pattern: "GET /r | * | /data/*/legacyId", key: "GET /r | b | /data/0/units/5/legacyId", want: true, why: "* unchanged: STILL spans /, which M1c's file relies on" },

  /*
   * `#` NARROWED FROM "one segment" TO "one INDEX" (m2-core-admin 56cb9943, taken by m2-accounting:
   * the second half of the same defect). The comparator synthesises an array-length difference at
   * `<prefix>/length`, and a one-segment `#` matched the literal word `length` - so the class for
   * `/data/#/leases/#` swallowed the separate class for `/data/#/leases/length`, 20 members claiming
   * 40, and `/data/events/#` swallowed `/data/events/length`, 62 claiming 93. Two more classes
   * reported MOVED on unchanged data. `#` is only ever written in place of the `[]` that
   * normalisePointer puts where it replaced a run of digits, so digits is what it always meant.
   */
  { pattern: "GET /r | * | /data/#/leases/#", key: "GET /r | b | /data/0/leases/1", want: true, why: "# claims an index, which is all it ever stood for" },
  { pattern: "GET /r | * | /data/#/leases/#", key: "GET /r | b | /data/0/leases/length", want: false, why: "# REFUSES the literal segment `length` - the defect the narrowing exists for" },
  { pattern: "GET /r | * | /data/events/#", key: "GET /r | b | /data/events/length", want: false, why: "# REFUSES `length` at the top level too" },
  { pattern: "GET /r | * | /data/#/leases/length", key: "GET /r | b | /data/0/leases/length", want: true, why: "the length class still claims its own members" },
  { pattern: "GET /r | * | /data/#/id", key: "GET /r | b | /data/abc/id", want: false, why: "# REFUSES a non-numeric segment: an array index is digits" },

  /*
   * THE SAME DEFECT IN m2-accounting'S OWN SHAPE, so the narrowing is proved against this lane's
   * pointers and not only against the lane that found it. A trial balance is lines inside accounts
   * and a journal entry is lines inside an entry, so both the member class and the length class
   * exist on the same prefix in this lane's recorded file.
   */
  { pattern: "GET /r | * | /data/accounts/#/lines/#/debit", key: "GET /r | a | /data/accounts/2/lines/7/debit", want: true, why: "a money member of a nested array, two indexes deep" },
  { pattern: "GET /r | * | /data/accounts/#/lines/#/debit", key: "GET /r | a | /data/accounts/2/lines/length", want: false, why: "the length of the inner array is NOT a member of the member class" },
  { pattern: "GET /r | * | /data/accounts/#/lines/length", key: "GET /r | a | /data/accounts/2/lines/length", want: true, why: "and the length class claims it, exactly once" },
];

let bad = 0;
for (const c of CASES) {
  const got = keyMatches(c.pattern, c.key);
  const ok = got === c.want;
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"}  got=${String(got).padEnd(5)} want=${String(c.want).padEnd(5)} ${c.why}`);
}
console.log(bad === 0 ? `ALL ${CASES.length} CASES HOLD (${CASES.filter((c) => !c.want).length} of them say NO)` : `${bad} CASE(S) FAILED`);
process.exit(bad === 0 ? 0 : 1);
