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
 * no longer paired, a class its evidence rule does not allow, a NO row that writes money, or a walk
 * that disagrees with scripts/m2/route-inventory.json under the module's prefixes. --write refuses
 * (exit 1) to write a file with any of those open, so a red cannot be turned green by regenerating.
 * Exit 2 = could not run.
 *
 * KNOWN LIMITS, by design:
 *   - The classes are judged against the COMMITTED observations. A code change that makes a NO
 *     route write money does not redden this gate until observe.sh is re-run; the write comparator
 *     (slice #100) is the guard for behaviour. This gate guards the route table and the judgements.
 *   - A write on a router that is not the module's, at a path segment outside MODULE_MOUNT_SEGMENTS,
 *     is outside both nets: it is not the module's route by construction.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { MONEY_MODELS } from "@/architecture/money-writers";
import { buildApp, walkModule, MOUNTS, MODULE_PREFIX_RE, type ModuleWrite } from "./module";

const HERE = __dirname;
const REPO = path.resolve(HERE, "..", "..", "..", "..", "..");
const FILES = {
  inventory: path.join(HERE, "inventory.json"),
  classes: path.join(HERE, "classes.json"),
  observations: path.join(HERE, "observations.json"),
  verdicts: path.join(REPO, "docs", "scripts", "money-verdicts", "verdicts.json"),
  m2RouteInventory: path.join(HERE, "..", "..", "m2", "route-inventory.json"),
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

type IdRow = {
  what: string;
  class: "NO" | "TERM" | "MONEY";
  evidenceRule: string;
  reason: string;
  planModels: string[];
  conditionalModels?: Array<{ models: string[]; when: string }>;
};

/** The classes each evidence rule may carry. A rule outside this map is a problem. */
const RULE_CLASSES: Record<string, string[]> = {
  none: ["NO"],
  column: ["TERM"],
  consequence: ["TERM"],
  "money-model": ["MONEY"],
  "mandate-observer": ["MONEY"],
  unobserved: ["MONEY"],
};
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

    /*
     * THE CLASS IS TIED TO ITS RULE, AND NO IS TIED TO THE MONEY IT MUST NOT WRITE (review of PR #112:
     * O1 relabelled NO with its rule left at money-model was written and passed). Three checks:
     *   1. the rule must be one the class allows (RULE_CLASSES);
     *   2. a NO row whose observation writes a MONEY_MODELS model or a MONEY-verdict column is a
     *      problem whatever rule it carries;
     *   3. the rule itself must hold on the observation.
     * A REFUSED observation proves no rule: it is counted "not-observable" (its step states why),
     * never "borne-out", so a refusal cannot pass a rule like `none` vacuously.
     */
    let evidence: "borne-out" | "not-observable" | "contradicted" = "contradicted";
    if (id && o) {
      const allowed = RULE_CLASSES[id.evidenceRule];
      if (!allowed) problems.push(`unknown evidence rule ${id.evidenceRule} for ${planId}`);
      else if (!allowed.includes(id.class)) problems.push(`CLASS ${id.class} (${planId}) cannot carry evidence rule ${id.evidenceRule}, which allows only ${allowed.join("/")}: ${w.key}`);
      if (id.class === "NO" && (moneyColumns.length || moneyModelsWritten.length)) {
        problems.push(`CLASS NO (${planId}) but the observation of ${w.key} WRITES MONEY: columns [${moneyColumns.join(", ")}], money models [${moneyModelsWritten.join(", ")}]`);
      }
      let holds = false;
      if (o.outcome !== "succeeded") {
        holds = Boolean(o.whyNoSuccess);
        if (holds) evidence = "not-observable";
        else problems.push(`${w.key} was refused (${o.status}) and its step states no reason why no success is possible`);
      } else {
        switch (id.evidenceRule) {
          case "none": holds = moneyColumns.length === 0 && moneyModelsWritten.length === 0; break;
          case "column": holds = moneyColumns.length > 0 && moneyModelsWritten.length === 0; break;
          case "consequence": holds = moneyModelsWritten.length === 0; break;
          case "money-model": holds = moneyModelsWritten.length > 0; break;
          case "mandate-observer": holds = models.includes("ManagementMandate"); break;
          case "unobserved": holds = false; problems.push(`${w.key} carries rule unobserved but its request SUCCEEDED; give it a rule its observation can bear out`); break;
          default: break;
        }
        if (holds && allowed?.includes(id.class) && !(id.class === "NO" && (moneyColumns.length || moneyModelsWritten.length))) evidence = "borne-out";
        if (!holds) problems.push(`CLASS ${id.class} (${planId}, rule ${id.evidenceRule}) is not borne out by the observation of ${w.key}: money columns [${moneyColumns.join(", ")}], money models [${moneyModelsWritten.join(", ")}]`);
      }
    }
    const conditional = id?.conditionalModels ?? [];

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
      classEvidence: evidence,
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
      conditionalModels: conditional.map((c) => ({ ...c, metByThisRequest: c.models.every((m) => models.includes(m)) })),
      observedNotInPlan: models.filter((m) => !planModels.includes(m)),
      inPlanNotObserved: planModels.filter((m) => !models.includes(m)),
    };
  });

  /*
   * THE PLAN'S "agrees with route-inventory.json": the M2 walk's writesExcluded (25 Nov), filtered to
   * the module's mount prefixes, must be exactly this walk's module writes + carve-outs + neighbours.
   * A registration added or removed under those prefixes is therefore a disagreement with BOTH pins.
   */
  const m2 = readJson(FILES.m2RouteInventory) as { writesExcluded: string[] };
  const m2Under = m2.writesExcluded.filter((k) => MODULE_PREFIX_RE.test(k.slice(k.indexOf(" ") + 1))).sort();
  const walkUnder = [...walk.writes.map((w) => w.key), ...walk.carvedOut.map((c) => c.key), ...walk.neighbours].sort();
  const onlyInM2 = m2Under.filter((k) => !walkUnder.includes(k));
  const onlyInWalk = walkUnder.filter((k) => !m2Under.includes(k));
  if (onlyInM2.length || onlyInWalk.length) {
    problems.push(`the walk disagrees with scripts/m2/route-inventory.json writesExcluded under the module's prefixes: only in route-inventory [${onlyInM2.join("; ")}], only in the walk [${onlyInWalk.join("; ")}]`);
  }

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
      "apps/api/scripts/m2/route-inventory.json": sha(FILES.m2RouteInventory),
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
      classesBorneOut: count((r) => r.classEvidence === "borne-out"),
      classesNotObservable: count((r) => r.classEvidence === "not-observable"),
      observedSetDiffersFromPlan: count((r) => r.observedNotInPlan.length > 0 || r.inPlanNotObserved.length > 0),
    },
    routes: rows,
    agreesWithM2RouteInventory: {
      file: "apps/api/scripts/m2/route-inventory.json (writesExcluded, under the module's mount prefixes)",
      writesThere: m2Under.length,
      writesInThisWalk: walkUnder.length,
      onlyInM2,
      onlyInWalk,
    },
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
