import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";

/*
 * THE ABSENCE-ARM SWEEP AS A GATE (M2 ticket 78, cause F16), built on ticket 59's precedent in
 * inline-isset-sweep.test.ts: a sweep that nothing spawns is not a gate, and `test` is in
 * scripts/gate-tasks.json, so a vitest file is how a sweep is carried into CI (ADR-053).
 *
 * WHAT IT GUARDS. `notTrue` offered MongoDB the arms `{ f: false }` and `{ f: { isSet: false } }`.
 * Both are correct while a field is either false or NEVER WRITTEN. Ticket 78's backfill writes an
 * explicit null into every absent optional scalar, and an explicit null matches NEITHER - so all
 * 90 FinancialPayment rows left four money filters on MongoDB while PostgreSQL kept them: 157
 * undeclared differences, MongoDB 0 against PostgreSQL 60882.3. THE CODE DID NOT CHANGE. The data
 * did, so there is nothing to grep for in the broken form, and a review of the diff cannot see it.
 *
 * So the gate is SYNTACTIC: every `{ isSet: false }` arm in an array of arms must have a sibling
 * arm selecting the same field as null. It knows nothing about which field is ragged today,
 * because "ragged today" is exactly the property the backfill changes and so cannot be a gate's
 * premise.
 *
 * EXPECTED_ARMS is the number of absence arms in apps/api/src and apps/api/scripts. All of them
 * currently carry a null sibling, which is why the sweep exits 0.
 * HOW TO CHANGE IT LEGITIMATELY:
 *   - you WROTE a new "null or missing" filter: the number goes UP by one, and the sweep still
 *     exits 0 because you gave it a null arm. Raise this number and say so in the PR.
 *   - you DELETED an isSet arm after the backfill landed where that column's data lives: the
 *     number goes DOWN. Lower it.
 *   - the sweep EXITS 1: do not raise anything. An absence arm with no null sibling is cause F16
 *     again, and it is REPLACED (add the null arm), never deleted.
 */
// 29: an invitation's "not accepted yet" reads through nullOrUnset (mongo-filters.ts), which carries the null arm.
// 30: the last four inline sites read through nullOrUnsetArms (-4), and mongo-filters.test.ts holds the five filters they had (+5).
const EXPECTED_ARMS = 30;

const sweep = (api: string, extra: string[], out: string) =>
  spawnSync(process.execPath, [path.join(api, "scripts", "m2", "sweep-isset-without-null-arm.mjs"), ...extra, `--report=${out}`], {
    cwd: api,
    encoding: "utf8",
    timeout: 170_000,
  });

type Report = {
  verdict: string;
  roots: string[];
  filesSwept: number;
  absenceArmsFound: number;
  withoutANullSibling: number;
  offenders: Array<{ file: string; line: number; field: string }>;
  sites: Array<{ file: string; field: string; hasNullSibling: boolean }>;
};

describe("absence arms without a null sibling (cause F16)", () => {
  it(`exactly ${EXPECTED_ARMS} absence arms, every one with a null sibling`, () => {
    const api = path.resolve(__dirname, "..", "..");
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "isset-null-arm-")), "sweep.json");
    const run = sweep(api, [], out);
    expect(run.error, String(run.error)).toBeUndefined();
    const report = JSON.parse(fs.readFileSync(out, "utf8")) as Report;
    const why =
      `sweep exit ${run.status}: ${report.absenceArmsFound} absence arms over ${report.filesSwept} files in ` +
      `${report.roots.join(" + ")}, ${report.withoutANullSibling} with NO null sibling` +
      (report.offenders.length ? `: ${report.offenders.map((o) => `${o.file}:${o.line} ${o.field}`).join(", ")}` : "") +
      ". An absence arm with no null sibling is cause F16: ADD the null arm, do not delete the isSet one.";
    expect(report.withoutANullSibling, why).toBe(0);
    expect(report.absenceArmsFound, why).toBe(EXPECTED_ARMS);
    // The reporter and the exit code must agree - a verdict is never read from one alone.
    expect(run.status, why).toBe(0);
    expect(report.verdict).toBe("EVERY ABSENCE ARM HAS A NULL SIBLING");
    // Both roots were actually swept: a sweep of src alone is how 8 arms in scripts/ went unseen.
    expect(report.roots).toEqual(["src", "scripts"]);
  }, 180_000);

  /*
   * THE PLANTED FAILURE, and it is not ceremony: the first version of this sweep DID exit 0 while
   * blind to the arm form written ten lines above the site it was built to protect.
   * `node.elements.filter(ts.isObjectLiteralExpression)` discards an element that is an `as`-cast,
   * and `nullOrUnsetArms` (mongo-filters.ts:141) returns exactly that - so F16's own shape, in the
   * file's own house style, was absent from the census of 21 arms and would have re-entered past a
   * green gate. Both forms are planted here, and the sweep has to name BOTH.
   */
  it("reddens on a planted offender in BOTH arm forms - plain literal AND `as`-cast", () => {
    const api = path.resolve(__dirname, "..", "..");
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "isset-plant-"));
    fs.writeFileSync(
      path.join(root, "planted.ts"),
      [
        'export const plainLiteral = { OR: [{ plainField: false }, { plainField: { isSet: false } }] };',
        'export const asCast = { OR: [{ castField: false } as Record<"castField", boolean>, { castField: { isSet: false } } as Record<"castField", { isSet: false }>] };',
        'export const safeControl = { OR: [{ okField: null }, { okField: { isSet: false } }] };',
        "",
      ].join("\n"),
    );
    const out = path.join(root, "sweep.json");
    const run = sweep(api, [`--root=${root}`], out);
    expect(run.error, String(run.error)).toBeUndefined();
    const report = JSON.parse(fs.readFileSync(out, "utf8")) as Report;
    const fields = report.offenders.map((o) => o.field).sort();
    const why = `planted sweep exit ${run.status}, offenders ${JSON.stringify(report.offenders)}`;
    // The `as`-cast form is the one the first version could not see.
    expect(fields, why).toEqual(["castField", "plainField"]);
    // The safe control is NOT reported: the gate distinguishes, it does not just count `isSet`.
    expect(report.absenceArmsFound, why).toBe(3);
    expect(report.withoutANullSibling, why).toBe(2);
    expect(run.status, why).toBe(1);
    expect(report.verdict).toBe("AN ABSENCE ARM HAS NO NULL SIBLING");
  }, 180_000);
});
