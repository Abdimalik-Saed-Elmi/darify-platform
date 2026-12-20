/*
 * Data import, step 2: counts, before any import, the rows of the source database that PostgreSQL or
 * the import's own rules would refuse. It only reads (counts/read-only.ts).
 *
 *   From apps/api, with the address in IMPORT_COUNTS_MONGO_URI (a read-only login, and the database
 *   name in the address):
 *
 *   npx ts-node --transpile-only scripts/import/count-source.ts
 *
 *   --ids                    also write, to a local file only, the ids of the rows found and the
 *                            unknown names the report does not show; those may be personal data
 *   --known-field=Model.name a source field already handled; repeat it for more than one
 *   --known-missing=NAME     a copied collection that is rightly not there; repeat it for more
 *   --time-limit=SECONDS     for one query; 300 unless given
 *   --out=FOLDER             where the report goes; a new folder in the home folder unless given.
 *                            Not inside a code repository, and not one that holds a report
 *
 * Exit code: 0 nothing found, 1 something needs a decision, 2 something could not run.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { sourcePlan } from "./counts/input";
import { CannotStart, errorName, type ReadOptions } from "./counts/read-only";
import { readable } from "./counts/report";
import { runCounts } from "./counts/run";

interface Arguments {
  ids: boolean;
  knownFields: string[];
  knownMissing: string[];
  timeLimitMs: number;
  out: string;
}

function readArguments(argv: readonly string[]): Arguments {
  const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
  const read: Arguments = {
    ids: false,
    knownFields: [],
    knownMissing: [],
    timeLimitMs: 300_000,
    out: path.join(os.homedir(), "darify-import-counts", stamp),
  };
  for (const argument of argv) {
    const [, name, value] = /^--([a-z-]+)(?:=(.+))?$/.exec(argument) ?? [];
    if (name === "ids" && !value) read.ids = true;
    else if (name === "known-field" && /^\w+\.\w+$/.test(value ?? "")) read.knownFields.push(value);
    else if (name === "known-missing" && /^\w+$/.test(value ?? "")) read.knownMissing.push(value);
    else if (name === "time-limit" && /^[1-9]\d{0,4}$/.test(value ?? ""))
      read.timeLimitMs = Number(value) * 1000;
    else if (name === "out" && value) read.out = path.resolve(value);
    // Not repeated back: someone may have pasted the address here.
    else throw new CannotStart("an option is not known; see the top of count-source.ts");
  }
  return read;
}

/** The part of the path that exists, with every link followed. */
function existingPart(folder: string): string {
  let at = folder;
  while (!fs.existsSync(at) && path.dirname(at) !== at) at = path.dirname(at);
  return fs.realpathSync(at);
}

/**
 * The report files, made before the first query: a folder that cannot be used, or that holds an
 * earlier report, must stop the run at its start and not at its end.
 */
function openReport(out: string, ids: boolean) {
  for (let at = existingPart(out); ; at = path.dirname(at)) {
    // The code is public; the report is not.
    if (fs.existsSync(path.join(at, ".git")))
      throw new CannotStart("the report folder is inside a code repository; choose another --out");
    if (path.dirname(at) === at) break;
  }
  const names = ["report.txt", "report.json", "ids.ndjson"];
  try {
    fs.mkdirSync(out, { recursive: true });
    if (names.some((name) => fs.existsSync(path.join(out, name))))
      throw new CannotStart("the report folder already holds a report; choose another --out");
    const [text, json, idsFile] = names
      .slice(0, ids ? 3 : 2)
      .map((name) => fs.openSync(path.join(out, name), "wx"));
    return { text, json, idsFile: idsFile as number | undefined };
  } catch (error) {
    if (error instanceof CannotStart) throw error;
    const { code } = error as NodeJS.ErrnoException;
    throw new CannotStart(`the report folder cannot be used (${code ?? errorName(error)})`);
  }
}

export async function main(
  argv: readonly string[],
  uri: string | undefined,
  more: Pick<ReadOptions, "serverSelectionMs" | "graceMs"> = {},
): Promise<number> {
  const print = (text: string) => process.stdout.write(`${text}\n`);
  let files: ReturnType<typeof openReport> | undefined;
  /** On the screen first, so that a full disk cannot lose it. */
  const finish = (text: string, json: object) => {
    print(text);
    if (!files) return;
    fs.writeSync(files.text, text);
    fs.writeSync(files.json, `${JSON.stringify(json, null, 2)}\n`);
  };
  try {
    const { ids, knownFields, knownMissing, timeLimitMs, out } = readArguments(argv);
    if (!uri) throw new CannotStart("IMPORT_COUNTS_MONGO_URI is not set");
    const { plan, schemaSha } = sourcePlan(knownFields, knownMissing);
    files = openReport(out, ids);
    const { idsFile } = files;
    const line = (row: object) => fs.writeSync(idsFile!, `${JSON.stringify(row)}\n`);
    const report = await runCounts(plan, {
      ...more,
      uri,
      schemaSha,
      timeLimitMs,
      progress: (text) => process.stderr.write(`${text}\n`),
      ...(idsFile === undefined
        ? {}
        : {
            onId: (count, id) => line({ count: count.id, id }),
            onHiddenName: (count, name, rows) => line({ count: count.id, name, rows }),
          }),
    });
    try {
      finish(readable(report), report);
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      print(`The report could not be saved (${code ?? errorName(error)}). Copy the text above.`);
      return 2;
    }
    print(`The report is in ${out}`);
    return report.exitCode;
  } catch (error) {
    const why =
      error instanceof CannotStart ? error.message : `a fault in the check (${errorName(error)})`;
    const text = `RESULT: COULD NOT RUN (exit code 2)\nWhy: ${why}\nNothing was counted.`;
    finish(text, { verdict: "COULD NOT RUN", exitCode: 2, why });
    return 2;
  } finally {
    for (const file of Object.values(files ?? {})) if (file !== undefined) fs.closeSync(file);
  }
}

if (require.main === module)
  void main(process.argv.slice(2), process.env.IMPORT_COUNTS_MONGO_URI).then((code) => {
    process.exitCode = code;
    // A dead connection must not keep the command open.
    setTimeout(() => process.exit(), 5000).unref();
  });
