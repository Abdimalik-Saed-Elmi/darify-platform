/*
 * Data import, step 2: counts, before any import, the rows of the source database that PostgreSQL or
 * the import's own rules would refuse. It only reads (counts/read-only.ts).
 *
 *   From apps/api, with the address in IMPORT_COUNTS_MONGO_URI (a read-only login, and the database
 *   name in the address):
 *
 *   npx ts-node --transpile-only scripts/import/count-source.ts
 *
 *   --ids                    also write the ids of the rows found to a local file
 *   --known-field=Model.name a source field already handled; repeat it for more than one
 *   --time-limit=SECONDS     for one query; 300 unless given
 *   --out=FOLDER             where the report goes; a new folder in the home folder unless given
 *
 * Exit code: 0 nothing found, 1 something needs a decision, 2 something could not run.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { sourcePlan } from "./counts/input";
import { CannotStart, errorName } from "./counts/read-only";
import { readable } from "./counts/report";
import { runCounts } from "./counts/run";

interface Arguments {
  ids: boolean;
  knownFields: string[];
  timeLimitMs: number;
  out: string;
}

function readArguments(argv: readonly string[]): Arguments {
  const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
  const read: Arguments = {
    ids: false,
    knownFields: [],
    timeLimitMs: 300_000,
    out: path.join(os.homedir(), "darify-import-counts", stamp),
  };
  for (const argument of argv) {
    const [, name, value] = /^--([a-z-]+)(?:=(.+))?$/.exec(argument) ?? [];
    if (name === "ids" && !value) read.ids = true;
    else if (name === "known-field" && /^\w+\.\w+$/.test(value ?? "")) read.knownFields.push(value);
    else if (name === "time-limit" && /^[1-9]\d{0,4}$/.test(value ?? ""))
      read.timeLimitMs = Number(value) * 1000;
    else if (name === "out" && value) read.out = path.resolve(value);
    // Not repeated back: someone may have pasted the address here.
    else throw new CannotStart("an option is not known; see the top of count-source.ts");
  }
  return read;
}

export async function main(
  argv: readonly string[],
  uri: string | undefined,
  more: { serverSelectionMs?: number } = {},
): Promise<number> {
  const print = (text: string) => process.stdout.write(`${text}\n`);
  try {
    const { ids, knownFields, timeLimitMs, out } = readArguments(argv);
    if (!uri) throw new CannotStart("IMPORT_COUNTS_MONGO_URI is not set");
    const { plan, schemaSha } = sourcePlan(knownFields);
    fs.mkdirSync(out, { recursive: true });
    // "wx": an earlier report is never written over.
    const write = (name: string, text: string) =>
      fs.writeFileSync(path.join(out, name), text, { flag: "wx" });
    const idsFile = ids ? fs.openSync(path.join(out, "ids.ndjson"), "wx") : undefined;
    const report = await runCounts(plan, {
      ...more,
      uri,
      schemaSha,
      timeLimitMs,
      progress: (line) => process.stderr.write(`${line}\n`),
      onId:
        idsFile === undefined
          ? undefined
          : (count, id) => fs.writeSync(idsFile, `${JSON.stringify({ count: count.id, id })}\n`),
    });
    if (idsFile !== undefined) fs.closeSync(idsFile);
    const text = readable(report);
    write("report.txt", text);
    write("report.json", `${JSON.stringify(report, null, 2)}\n`);
    print(text);
    print(`The report is in ${out}`);
    return report.exitCode;
  } catch (error) {
    const why =
      error instanceof CannotStart ? error.message : `a fault in the check (${errorName(error)})`;
    print(`RESULT: COULD NOT RUN (exit code 2)\nWhy: ${why}\nNothing was counted.`);
    return 2;
  }
}

if (require.main === module)
  void main(process.argv.slice(2), process.env.IMPORT_COUNTS_MONGO_URI).then((code) => {
    process.exitCode = code;
  });
