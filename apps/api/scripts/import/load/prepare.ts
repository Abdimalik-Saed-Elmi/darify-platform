/*
 * Data import, step 3, second stage: the named scripts that build, on the staging copy, the rows and
 * fields the source never had. The order is fixed, every script must end with exit code 0, and one
 * that fails stops the import.
 *
 * The scripts print and log names and e-mail addresses. All of that goes to a private folder, never to
 * the screen. They get the staging address and no other address or secret.
 */
import { spawn } from "child_process";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import { planInput } from "../counts/input";
import { CannotStart } from "../counts/read-only";
import { MARKER, Stage } from "./stage";

const API = path.join(__dirname, "..", "..", "..");
const TS = ["-r", "ts-node/register/transpile-only", "-r", "tsconfig-paths/register"];

/** `{stage}`, `{database}` and `{private}` are filled in when the script starts. */
export const STEPS: readonly { name: string; args: readonly string[] }[] = [
  { name: "phase0-through-step9-with-8", args: [...TS, "scripts/import/load/run-phase0.ts"] },
  { name: "backfill-plan-versions", args: [...TS, "scripts/backfill-plan-versions.ts", "--write"] },
  {
    name: "backfill-pm-entitlements",
    args: [...TS, "scripts/backfill-pm-entitlements.ts", "--write"],
  },
  { name: "utility-bill-index-up", args: [...TS, "scripts/utility-bill-index-up.ts"] },
  // Last: it makes "missing" and "empty" the same for every field, the new ones included.
  {
    name: "backfill-optional-nulls",
    args: [
      "scripts/m2/backfill-optional-nulls.mjs",
      "{stage}",
      "{database}",
      "{private}/optional-nulls-audit.json",
      "--apply",
      "{private}/optional-nulls-journal.json",
    ],
  },
];

/**
 * This process's environment without any address or secret, then what the scripts need. The scripts
 * load the application, which fills in from a local .env every name that is absent; so each name in
 * that file is given here, empty, and is then left alone.
 */
export function environment(
  stage: { uri: string },
  folder: string,
  envFile = path.join(API, ".env"),
): NodeJS.ProcessEnv {
  const safe = Object.entries(process.env).filter(
    ([name]) => !/URL|URI|SECRET|TOKEN|PASS|KEY|^IMPORT_|^SUKAAN_|^GM_/i.test(name),
  );
  const inFile = fs.existsSync(envFile) ? Object.keys(dotenv.parse(fs.readFileSync(envFile))) : [];
  return {
    ...Object.fromEntries(inFile.map((name) => [name, ""])),
    ...Object.fromEntries(safe),
    DATABASE_URL: stage.uri,
    // Set, so that a local .env file cannot choose another database.
    SUKAAN_DB: "mongo",
    PHASE0_LOG_DIR: folder,
    // Its own guard refuses a shared server by port. stage.ts has already proved what this one is.
    SUKAAN_BACKFILL_ALLOW_SHARED: "yes",
    TS_NODE_PROJECT: path.join(API, "tsconfig.json"),
  };
}

async function run(args: readonly string[], env: NodeJS.ProcessEnv, log: string): Promise<number> {
  const out = fs.openSync(log, "w");
  try {
    return await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, args, {
        cwd: API,
        env,
        stdio: ["ignore", out, out],
        windowsHide: true,
      });
      child.on("error", reject);
      child.on("exit", (code) => resolve(code ?? 1));
    });
  } finally {
    fs.closeSync(out);
  }
}

/** The collections the scripts fill, with the look-up indexes the application gives them. */
async function makeNewCollections(stage: Stage): Promise<void> {
  const { declaration, prepared } = planInput();
  const schema = fs.readFileSync(path.join(API, "prisma", "schema.prisma"), "utf8");
  const there = await stage.collections();
  for (const model of Object.keys(declaration.tables.prepared)) {
    const { collection } = prepared.models.get(model)!;
    if (there.includes(collection)) continue;
    await stage.db.createCollection(collection);
    const block = new RegExp(`^model ${model} \\{([\\s\\S]*?)^\\}`, "m").exec(schema)![1];
    for (const [, kind, list] of block.matchAll(/^\s*@@(index|unique)\(\[([\w, ]+)\]/gm))
      await stage.db.collection(collection).createIndex(
        list.split(",").map((f) => [f.trim(), 1] as [string, 1]),
        { unique: kind === "unique" },
      );
  }
}

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** One prepare at a time. A lock whose process is gone was left by a run that was cut off. */
async function lock(stage: Stage): Promise<() => Promise<void>> {
  const markers = stage.db.collection(MARKER);
  const held = (await markers.findOne({}))?.lockedBy as number | undefined;
  if (held !== undefined && isRunning(held))
    throw new CannotStart(`another prepare is running on this copy (process ${held})`);
  // It matches only while nobody else took the lock since it was read.
  const { matchedCount } = await markers.updateOne(
    { lockedBy: held ?? { $exists: false } },
    { $set: { status: "preparing", lockedBy: process.pid } },
  );
  if (!matchedCount) throw new CannotStart("another prepare has just started on this copy");
  return async () => {
    await markers.updateOne({ lockedBy: process.pid }, { $unset: { lockedBy: "" } });
  };
}

export async function prepare(
  stageUri: string | undefined,
  privateFolder: string,
  progress: (line: string) => void,
): Promise<void> {
  const stage = await Stage.open(stageUri);
  let unlock: (() => Promise<void>) | undefined;
  try {
    const marker = await stage.marker();
    if (!marker) throw new CannotStart("this database is not a copy that the stage command made");
    if (marker.status === "staging")
      throw new CannotStart("the staging copy is not complete; run the stage command again");
    if (marker.status === "prepared") {
      progress("the staging copy is prepared already");
      return;
    }
    unlock = await lock(stage);
    await makeNewCollections(stage);
    fs.mkdirSync(privateFolder, { recursive: true });
    const env = environment(stage, privateFolder);
    const fill = (text: string) =>
      text
        .replace("{stage}", stage.uri)
        .replace("{database}", stage.db.databaseName)
        .replace("{private}", privateFolder);
    const done = [...marker.steps];
    for (const { name, args } of STEPS) {
      // Each is safe to run again, so one that was cut off simply runs again.
      if (done.includes(name)) continue;
      progress(`running ${name}`);
      const code = await run(args.map(fill), env, path.join(privateFolder, `${name}.log`));
      if (code !== 0)
        throw new CannotStart(
          `${name} ended with exit code ${code}. Its own words are in the private folder, ${name}.log`,
        );
      done.push(name);
      await stage.mark({ steps: done });
    }
    await stage.mark({ status: "prepared", prepared: await stage.hashes() });
  } finally {
    await unlock?.().catch(() => undefined);
    await stage.close();
  }
}
