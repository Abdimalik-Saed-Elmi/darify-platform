/*
 * Data import, step 3: the command. Three stages, run in this order, each safe to run again.
 *
 *   From apps/api. The addresses are read from the environment and are never printed or written:
 *
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/import/import-data.ts stage
 *     IMPORT_SOURCE_MONGO_URI  -> IMPORT_STAGE_MONGO_URI   a private copy; the source is only read
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/import/import-data.ts prepare
 *     IMPORT_STAGE_MONGO_URI                               the fill scripts, on that copy
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/import/import-data.ts load --target=DATABASE
 *     IMPORT_STAGE_MONGO_URI   -> IMPORT_TARGET_POSTGRES_URL
 *
 *   The staging copy must be on this computer, in a database named import_stage_<something>, on a
 *   replica set. The target must have every migration and no row. Run `load` again to go on after it
 *   was stopped; to start from nothing, drop the target, apply the migrations and load again.
 *
 *   --target=NAME            the target database, by name; it must be the one the address names
 *   --rules=FILE             the written rules (load/rules.ts)
 *   --known-field=Model.name a source field already handled; repeat it for more than one
 *   --known-missing=NAME     a copied collection that is rightly not there; repeat it for more
 *   --batch=ROWS             rows in one transaction; 1000 unless given
 *   --out=FOLDER             where the report goes; a new folder in the home folder unless given.
 *                            Not inside a code repository, and not one that holds a report
 *
 * Written there: report.json, refused.ndjson and kept.ndjson hold ids, names of columns and counts,
 * never a value. A folder `private` there (the prepare stage, or an unexpected error) may hold personal
 * data: do not send it, and delete it with the staging copy.
 *
 * Exit code: 0 done. 1 needs a decision: rows were refused that no rule covers, or the checks before
 * the load found something and nothing was loaded. 2 it stopped, or a check could not run.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { CannotStart, errorName } from "./counts/read-only";
import { openReport } from "./counts/report-folder";
import { NeedsADecision } from "./load/before";
import { DoesNotAddUp, load, type LoadReport } from "./load/load";
import { prepare } from "./load/prepare";
import { NotCovered } from "./load/rows";
import { copySource } from "./load/stage";
import { DatabaseStopped } from "./load/target";

const STAGES = ["stage", "prepare", "load"] as const;
const COPY_LIMIT_MS = 6 * 60 * 60 * 1000;

function readArguments(argv: readonly string[]) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
  const read = {
    stage: argv[0] as (typeof STAGES)[number],
    target: undefined as string | undefined,
    rules: undefined as string | undefined,
    knownFields: [] as string[],
    knownMissing: [] as string[],
    batch: 1000,
    out: path.join(os.homedir(), "darify-import", `${stamp}-${argv[0]}`),
  };
  if (!STAGES.includes(read.stage)) throw new CannotStart("say stage, prepare or load first");
  for (const argument of argv.slice(1)) {
    const [, name, value = ""] = /^--([a-z-]+)=(.+)$/.exec(argument) ?? [];
    if (name === "target" && /^\w+$/.test(value)) read.target = value;
    else if (name === "rules") read.rules = path.resolve(value);
    else if (name === "known-field" && /^\w+\.\w+$/.test(value)) read.knownFields.push(value);
    else if (name === "known-missing" && /^\w+$/.test(value)) read.knownMissing.push(value);
    else if (name === "batch" && /^[1-9]\d{0,4}$/.test(value)) read.batch = Number(value);
    else if (name === "out") read.out = path.resolve(value);
    // Not repeated back: someone may have pasted an address here.
    else throw new CannotStart("an option is not known; see the top of import-data.ts");
  }
  return read;
}

function countBy(list: readonly string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const key of list) counts.set(key, (counts.get(key) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => (a < b ? -1 : 1));
}

function readable(report: LoadReport): string {
  const sum = (key: "read" | "landed" | "refused") =>
    report.models.reduce((total, m) => total + m[key], 0);
  const refused = countBy(
    report.refusals.map((r) => `${r.model}.${r.column ?? "(row)"}: ${r.reason}`),
  );
  const kept = countBy(report.kept.map((k) => `${k.model}.${k.column}: ${k.kind}`));
  const known = Object.entries(report.knownFields).map(
    ([field, values]) =>
      `  ${field}: ${Object.entries(values)
        .map(([value, n]) => `${value} ${n}`)
        .join(", ")}`,
  );
  return [
    report.wroteNothing ? "The import was finished already; nothing was written." : "",
    `${sum("read")} read, ${sum("landed")} landed, ${sum("refused")} refused, in ${Math.round(report.seconds)} seconds`,
    "REFUSED, by column and reason",
    ...(refused.length ? refused.map(([what, n]) => `  ${what}: ${n}`) : ["  none"]),
    `  under a written rule: ${report.refusals.length - report.uncovered}`,
    "LOADED, AND LISTED",
    ...(kept.length ? kept.map(([what, n]) => `  ${what}: ${n}`) : ["  none"]),
    ...(known.length ? ["FIELDS NAMED AS KNOWN, not loaded", ...known] : []),
  ]
    .filter(Boolean)
    .join("\n");
}

export async function main(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<number> {
  const print = (text: string) => process.stdout.write(`${text}\n`);
  const progress = (text: string) => process.stderr.write(`${text}\n`);
  let files: ReturnType<typeof openReport> | undefined;
  let folder = "";
  const finish = (verdict: string, exitCode: number, more: object) => {
    if (files)
      fs.writeSync(files[0], `${JSON.stringify({ verdict, exitCode, ...more }, null, 2)}\n`);
    print(`RESULT: ${verdict} (exit code ${exitCode})`);
    return exitCode;
  };
  try {
    const { stage, out, ...read } = readArguments(argv);
    const names = ["report.json", "refused.ndjson", "kept.ndjson"];
    files = openReport(out, stage === "load" ? names : names.slice(0, 1));
    folder = out;
    print(`The report is in ${out}`);
    if (stage === "stage") {
      const { source } = await copySource(
        env.IMPORT_SOURCE_MONGO_URI,
        env.IMPORT_STAGE_MONGO_URI,
        progress,
        COPY_LIMIT_MS,
      );
      return finish("COPIED", 0, { source });
    }
    if (stage === "prepare") {
      await prepare(env.IMPORT_STAGE_MONGO_URI, path.join(out, "private"), progress);
      return finish("PREPARED", 0, {});
    }
    const report = await load({
      stageUri: env.IMPORT_STAGE_MONGO_URI,
      targetUrl: env.IMPORT_TARGET_POSTGRES_URL,
      targetName: read.target,
      rulesFile: read.rules,
      knownFields: read.knownFields,
      knownMissing: read.knownMissing,
      batch: read.batch,
      progress,
    });
    const { refusals, kept, ...rest } = report;
    for (const [i, list] of [refusals, kept].entries())
      for (const line of list) fs.writeSync(files[i + 1], `${JSON.stringify(line)}\n`);
    print(readable(report));
    const { uncovered } = report;
    return finish(uncovered ? "NEEDS A DECISION" : "LOADED", uncovered ? 1 : 0, rest);
  } catch (error) {
    const isOurs = [CannotStart, NeedsADecision, DoesNotAddUp, NotCovered, DatabaseStopped].some(
      (kind) => error instanceof kind,
    );
    // Any other message may hold an address or a value of a row.
    const why = isOurs ? (error as Error).message : `a fault in the import (${errorName(error)})`;
    print(`Why: ${why}`);
    if (!isOurs && folder) {
      fs.mkdirSync(path.join(folder, "private"), { recursive: true });
      const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
      fs.writeFileSync(path.join(folder, "private", "fault.txt"), `${text}\n`);
      print("The full error is in private/fault.txt beside the report; it may hold personal data");
    }
    if (error instanceof NeedsADecision) return finish("NEEDS A DECISION", 1, { why });
    return finish("STOPPED", 2, { why });
  } finally {
    for (const file of files ?? []) fs.closeSync(file);
  }
}

if (require.main === module)
  void main(process.argv.slice(2), process.env).then((code) => {
    process.exitCode = code;
  });
