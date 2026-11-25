/*
 * PROVE THE NARROWED `#` DOES NOT ORPHAN EITHER LANE'S DECLARATION.
 *
 * m2-core-admin narrowed (and m2-financial-admin TOOK) `#` in keyMatches from "one path segment" to "one ARRAY INDEX" (digits).
 * `#` is a token in a SHARED function and both M2 workers' expected-differences files are written
 * in it, so the obvious risk of a tightening is the opposite of the bug it fixes: a class whose
 * keyPattern now matches NOTHING is a stale declaration, and a stale declaration fails a run just
 * as loudly as an undeclared difference.
 *
 * So, for every class in every declaration file given, this builds the WEAKEST KEY THAT CLASS MUST
 * STILL CLAIM - its own name, which `--record` writes as `<METHOD> <route> <normalised pointer>`,
 * with each `[]` turned back into the index `0` and a request name put in the middle - and asserts
 * keyMatches still returns true for it. A class that cannot claim its own name is orphaned.
 *
 *   npx ts-node --transpile-only scripts/m2/prove-key-matches-claims-both-lanes.ts <file> [file ...]
 *
 * It is run here against m2-core-manager's committed file and against this lane's own, so the
 * tightening is checked against a declaration this worker did not write as well as the one it did.
 *
 *   0 = every class in every file still claims its own name
 *   1 = at least one is orphaned, and it is named
 *   2 = it cannot answer (no file, unreadable, or a file with no classes)
 */
import fs from "fs";
import { keyMatches, type ExpectedDifferencesFile } from "../ab-comparator/expected-differences-judge";

const files = process.argv.slice(2);
if (!files.length) {
  console.error("usage: prove-key-matches-claims-both-lanes.ts <expected-differences.json> [more...]");
  process.exit(2);
}

let checked = 0;
const orphaned: string[] = [];

for (const file of files) {
  if (!fs.existsSync(file)) {
    console.error(`CANNOT ANSWER: no such file ${file}`);
    process.exit(2);
  }
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as ExpectedDifferencesFile;
  const classes = parsed.classes ?? {};
  const names = Object.keys(classes);
  if (!names.length) {
    console.error(`CANNOT ANSWER: ${file} declares no classes, so this proof would pass having checked nothing`);
    process.exit(2);
  }
  console.log(`# ${file}: ${names.length} class(es)`);
  for (const name of names) {
    /*
     * The class name is `<METHOD> <route> <pointer>`; a difference key is
     * `<METHOD> <route> | <request name> | <pointer>`. The pointer may contain spaces (the
     * comparator's own `/(http status)`), so the split is on the FIRST two spaces, never the last.
     */
    const parts = name.split(" ");
    const method = parts[0];
    const route = parts[1];
    const pointer = parts.slice(2).join(" ");
    const key = `${method} ${route} | a request name with spaces | ${pointer.split("[]").join("0")}`;
    checked += 1;
    if (!keyMatches(classes[name].keyPattern, key)) {
      orphaned.push(`${file}\n      class   ${name}\n      pattern ${classes[name].keyPattern}\n      key     ${key}`);
    }
  }
}

console.log(`\n# ${checked} class(es) checked across ${files.length} file(s)`);
if (orphaned.length) {
  console.log(`\n# ORPHANED - these classes no longer claim even their own name:`);
  for (const o of orphaned) console.log(`  ${o}`);
  console.error(`PROVE-CLAIMS: ${orphaned.length} orphaned class(es)`);
  process.exit(1);
}
console.log(`# every class still claims its own name: the narrowing orphaned nothing in either lane.`);
