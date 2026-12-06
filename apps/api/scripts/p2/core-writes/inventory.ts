/*
 * P2-01 (issue #99) - THE PINNED WRITE INVENTORY OF buildings/core, AND THE GATE THAT HOLDS IT.
 *
 *   node apps/api/scripts/p2/core-writes/gate.mjs            check (default): exit 0 = the pinned file is what the walk makes
 *   node apps/api/scripts/p2/core-writes/gate.mjs --write    regenerate inventory.json
 *
 * inventory.json is the JOIN of three things, none of them typed into it by hand:
 *   1. the walk (module.ts): every write registration on the module's routers - method, full path,
 *      mount, router, handler, middleware - read off the application's own Express router;
 *   2. classes.json: the judgement - which plan id a registration is, its money class, the reason,
 *      the evidence rule its observation must satisfy, and the plan's first-reading model set;
 *   3. observations.json (observe.ts): the models each write was OBSERVED to change.
 * and is rendered deterministically (sorted, no clock), so a re-run is byte-identical.
 *
 * CHECK fails (exit 1) when the file on disk is not byte-identical to what the three make now, and
 * names why: a write registration added to or removed from the module (or its neighbourhood) without
 * the inventory being updated, a registration classes.json does not name, a registration with no
 * observation, a class whose evidence rule the observation does not satisfy, or an alias twin that is
 * no longer paired. --write refuses (exit 1) to write a file with any of those open, so a red cannot
 * be turned green by regenerating. Exit 2 = could not run.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { MONEY_MODELS } from "@/architecture/money-writers";
import { buildApp, walkModule, MOUNTS, type ModuleWrite } from "./module";

const HERE = __dirname;
const REPO = path.resolve(HERE, "..", "..", "..", "..", "..");
const FILES = {
  inventory: path.join(HERE, "inventory.json"),
  classes: path.join(HERE, "classes.json"),
  observations: path.join(HERE, "observations.json"),
  verdicts: path.join(REPO, "docs", "scripts", "money-verdicts", "verdicts.json"),
};
const WRITE = process.argv.includes("--write");

function cannot(why: string): never {
  process.stdout.write(JSON.stringify({ gate: "p2-01-core-write-inventory", verdict: "CANNOT ANSWER", why }) + "\n");
  process.stderr.write(`p2-01 core write inventory: CANNOT RUN - ${why}\n`);
  process.exit(2);
}
const readJson = (p: string) => {
  try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { cannot(`cannot read ${p}: ${(e as Error).message}`); }
};

type IdRow = { what: string; class: "NO" | "TERM" | "MONEY"; evidenceRule: string; reason: string; planModels: string[] };
type Obs = { status: number; outcome: string; whyNoSuccess?: string; refusal?: unknown; changed: Array<{ model: string; fieldsWritten: string[] }> };

function build(): { text: string; problems: string[]; keys: string[] } {
  const classes = readJson(FILES.classes) as { ids: Record<string, IdRow>; routes: Record<string, string> };
  const obsFile = readJson(FILES.observations) as { observations: Record<string, Obs>; stepsWhoseOutcomeWasNotTheOneStated: string[] };
  const verdicts = (readJson(FILES.verdicts) as { verdicts: Record<string, { verdict: string }> }).verdicts;
  const moneyModels = new Set<string>(MONEY_MODELS.map((m) => m.toLowerCase()));

  const walk = walkModule(buildApp());
  const problems: string[] = [];
  if (walk.staleCarveOuts.length) problems.push(`carve-out(s) that match no registration: ${walk.staleCarveOuts.join("; ")}`);
  const byKey = new Map(walk.writes.map((w) => [w.key, w]));

  const twinKey = (w: ModuleWrite): string | null => {
    const a = `${MOUNTS.admin}/branches`, b = `${MOUNTS.admin}/buildings`;
    if (w.path.startsWith(`${a}/`) || w.path === a) return `${w.method} ${b}${w.path.slice(a.length).replace(":branchId", ":buildingId")}`;
    if (w.path.startsWith(`${b}/`) || w.path === b) return `${w.method} ${a}${w.path.slice(b.length).replace(":buildingId", ":branchId")}`;
    return null;
  };
  const counterpartKey = (w: ModuleWrite) =>
    w.mount === "admin" ? `${w.method} ${MOUNTS.manager}${w.path.slice(MOUNTS.admin.length)}` : `${w.method} ${MOUNTS.admin}${w.path.slice(MOUNTS.manager.length)}`;

  const rows = walk.writes.map((w) => {
    const planId = classes.routes[w.key];
    if (!planId) problems.push(`UNLISTED write registration (classes.json names no plan id for it): ${w.key}`);
    const id = planId ? classes.ids[planId] : undefined;
    if (planId && !id) problems.push(`classes.json maps ${w.key} to ${planId}, which it does not define`);
    const o = obsFile.observations[w.key];
    if (!o) problems.push(`NO OBSERVATION for ${w.key} (re-run observe.sh)`);
    if (obsFile.stepsWhoseOutcomeWasNotTheOneStated.includes(w.key)) problems.push(`the observation of ${w.key} did not have the outcome its step stated`);

    const models = o ? [...new Set(o.changed.map((c) => c.model))].sort() : [];
    const moneyColumns = o
      ? [...new Set(o.changed.flatMap((c) => c.fieldsWritten.filter((f) => verdicts[`${c.model}.${f}`]?.verdict === "MONEY").map((f) => `${c.model}.${f}`)))].sort()
      : [];
    const moneyModelsWritten = models.filter((m) => moneyModels.has(m.toLowerCase()));

    let agrees = false;
    if (id && o) {
      switch (id.evidenceRule) {
        case "none": agrees = moneyColumns.length === 0 && moneyModelsWritten.length === 0; break;
        case "column": agrees = moneyColumns.length > 0 && moneyModelsWritten.length === 0; break;
        case "consequence": agrees = moneyModelsWritten.length === 0 && o.outcome === "succeeded"; break;
        case "money-model": agrees = moneyModelsWritten.length > 0; break;
        case "mandate-observer": agrees = models.includes("ManagementMandate"); break;
        case "unobserved": agrees = o.outcome !== "succeeded" && Boolean(o.whyNoSuccess); break;
        default: problems.push(`unknown evidence rule ${id.evidenceRule} for ${planId}`);
      }
      if (!agrees) problems.push(`CLASS ${id.class} (${planId}, rule ${id.evidenceRule}) is not borne out by the observation of ${w.key}: money columns [${moneyColumns.join(", ")}], money models [${moneyModelsWritten.join(", ")}]`);
    }

    const t = twinKey(w);
    const twin = t && byKey.has(t) && byKey.get(t)!.handler === w.handler ? t : null;
    const cp = counterpartKey(w);
    const planModels = id ? id.planModels : [];
    return {
      key: w.key,
      method: w.method,
      path: w.path,
      mount: w.mount,
      router: `src/${w.router}`,
      handler: w.handler,
      middleware: w.middleware,
      planId: planId ?? null,
      what: id?.what ?? null,
      aliasTwin: twin,
      mountCounterpart: byKey.has(cp) ? cp : null,
      class: id?.class ?? null,
      classReason: id?.reason ?? null,
      evidenceRule: id?.evidenceRule ?? null,
      classBorneOutByObservation: agrees,
      observed: o
        ? {
            status: o.status,
            outcome: o.outcome,
            ...(o.whyNoSuccess ? { whyNoSuccess: o.whyNoSuccess } : {}),
            models,
            moneyVerdictColumnsWritten: moneyColumns,
            moneyModelsWritten,
          }
        : null,
      planModels,
      observedNotInPlan: models.filter((m) => !planModels.includes(m)),
      inPlanNotObserved: planModels.filter((m) => !models.includes(m)),
    };
  });

  for (const k of Object.keys(classes.routes)) if (!byKey.has(k)) problems.push(`classes.json names ${k}, which is NOT REGISTERED (removed or renamed)`);
  const aliasPairs = rows.filter((r) => r.aliasTwin && r.path.startsWith(`${MOUNTS.admin}/branches`)).length;
  const branchRows = rows.filter((r) => r.path.startsWith(`${MOUNTS.admin}/branches`));
  for (const r of branchRows) if (!r.aliasTwin) problems.push(`the /branches registration ${r.key} has no /buildings twin with the same handler`);
  for (const r of rows) {
    if (r.aliasTwin) {
      const other = rows.find((x) => x.key === r.aliasTwin)!;
      if (other.planId !== r.planId) problems.push(`alias twins ${r.key} and ${other.key} carry different plan ids`);
    }
  }

  const count = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
  // Hashed with line endings normalised, so a CRLF checkout (core.autocrlf) pins the same inputs.
  const sha = (p: string) => crypto.createHash("sha256").update(fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n")).digest("hex");
  const inventory = {
    $comment:
      "P2-01 (issue #99). GENERATED by scripts/p2/core-writes/inventory.ts --write; do not edit by hand. " +
      "The buildings/core write registrations walked off the application's own Express router (module.ts), joined to their " +
      "class (classes.json) and to the models each was OBSERVED to change on Express-on-MongoDB (observations.json, observe.ts). " +
      "The gate (gate.mjs) fails when this file is not what the three make now.",
    inputs: {
      "classes.json": sha(FILES.classes),
      "observations.json": sha(FILES.observations),
      "docs/scripts/money-verdicts/verdicts.json": sha(FILES.verdicts),
    },
    totals: {
      registrations: rows.length,
      admin: count((r) => r.mount === "admin"),
      manager: count((r) => r.mount === "manager"),
      noMoney: count((r) => r.class === "NO" || r.class === "TERM"),
      ofWhichTerm: count((r) => r.class === "TERM"),
      money: count((r) => r.class === "MONEY"),
      aliasPairs,
      observedSucceeded: count((r) => r.observed?.outcome === "succeeded"),
      observedRefused: count((r) => r.observed?.outcome === "refused"),
      writingAuditLog: count((r) => Boolean(r.observed?.models.includes("AuditLog"))),
      classesBorneOut: count((r) => r.classBorneOutByObservation),
      observedSetDiffersFromPlan: count((r) => r.observedNotInPlan.length > 0 || r.inPlanNotObserved.length > 0),
    },
    routes: rows,
    carvedOut: walk.carvedOut,
    neighboursOutsideModule: {
      $comment: "write registrations under the module's mount prefixes that are NOT on a module router (pm, platform, users). Pinned so a write added beside the module changes this file.",
      routes: walk.neighbours,
    },
  };
  return { text: JSON.stringify(inventory, null, 2) + "\n", problems, keys: rows.map((r) => r.key) };
}

function main() {
  let made: ReturnType<typeof build>;
  try { made = build(); } catch (e) { cannot((e as Error).stack || String(e)); }
  const { text, problems } = made;
  if (WRITE) {
    if (problems.length) {
      process.stderr.write(`p2-01 core write inventory: REFUSING TO WRITE, ${problems.length} problem(s):\n  ${problems.join("\n  ")}\n`);
      process.stdout.write(JSON.stringify({ gate: "p2-01-core-write-inventory", verdict: "FAIL", problems }) + "\n");
      process.exit(1);
    }
    fs.writeFileSync(FILES.inventory, text, "utf8");
    process.stdout.write(JSON.stringify({ gate: "p2-01-core-write-inventory", verdict: "WRITTEN", file: FILES.inventory, registrations: made.keys.length }) + "\n");
    process.exit(0);
  }
  if (!fs.existsSync(FILES.inventory)) cannot(`${FILES.inventory} does not exist; run with --write`);
  // A CRLF checkout (core.autocrlf) is the same file; the bytes compared are the LF form --write makes.
  const pinned = fs.readFileSync(FILES.inventory, "utf8").replace(/\r\n/g, "\n");
  const pinnedKeys: string[] = (JSON.parse(pinned).routes as Array<{ key: string }>).map((r) => r.key);
  const pinnedNeighbours: string[] = JSON.parse(pinned).neighboursOutsideModule.routes;
  const nowNeighbours: string[] = JSON.parse(text).neighboursOutsideModule.routes;
  const added = made.keys.filter((k) => !pinnedKeys.includes(k));
  const removed = pinnedKeys.filter((k) => !made.keys.includes(k));
  const nAdded = nowNeighbours.filter((k) => !pinnedNeighbours.includes(k));
  const nRemoved = pinnedNeighbours.filter((k) => !nowNeighbours.includes(k));
  const identical = pinned === text;
  const verdict = identical && problems.length === 0 ? "PASS" : "FAIL";
  process.stdout.write(
    JSON.stringify({
      gate: "p2-01-core-write-inventory",
      verdict,
      registrations: made.keys.length,
      pinnedRegistrations: pinnedKeys.length,
      byteIdentical: identical,
      addedSincePinned: added,
      removedSincePinned: removed,
      neighboursAdded: nAdded,
      neighboursRemoved: nRemoved,
      problems,
    }, null, 2) + "\n",
  );
  process.exit(verdict === "PASS" ? 0 : 1);
}
main();
