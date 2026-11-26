/*
 * THE m2-admin-reports LANE'S NORMALISATION RULES AND MONEY POINTERS.
 *
 * Its own module, as every lane's is, so adding this lane cannot edit another lane's declarations.
 * Governed by normalisation.ts's hardest rule: A RULE THAT MATCHED NOTHING IN A WHOLE RUN FAILS THE
 * RUN. So the rule list is EMPTY on the first run by construction and is filled only with pointers
 * this lane's own run produced.
 *
 * Both exports are GENERATED FILES' CONTENTS, re-exported: the rules live in
 * scripts/m2/rules-admin-reports.json and the money map in
 * scripts/m2/money-pointers-admin-reports.json, each written by a script from a run and each
 * carrying its own provenance. A rule or a money pointer typed by hand into this file would be a
 * guess with a reason attached.
 */
import fs from "fs";
import path from "path";
import type { NormalisationRule } from "./normalisation";

const M2 = path.resolve(__dirname, "..", "m2");
const readJson = <T>(name: string, fallback: T): T => {
  const p = path.join(M2, name);
  return fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, "utf8")) as T) : fallback;
};

export const ADMIN_REPORTS_RULES: NormalisationRule[] = readJson<{ rules: NormalisationRule[] }>("rules-admin-reports.json", { rules: [] }).rules;

/** pointer -> why it is money. A key may be `<route> <pointer>`; run.ts looks that up before the bare pointer. */
export const ADMIN_REPORTS_MONEY_POINTERS: Record<string, string> = readJson<{ pointers: Record<string, string> }>("money-pointers-admin-reports.json", { pointers: {} }).pointers;
