#!/usr/bin/env node
/*
 * #121 - THE DELETION PLANT: the module's Express routers deleted, as the deletion PRs will delete them.
 *
 *   node plant-delete-module-routers.mjs <apps/api dir of a THROWAWAY worktree>
 *
 * Run ONLY in a throwaway worktree (it refuses the tree this file lives in). It DELETES every module
 * router file of reach.mjs's MODULE_ROUTER_FILES outright, and Branch.Routes.ts (only a re-export of the
 * module's branchCoreRoutes). Nothing is rewritten: #121's review moved pm's buildingMaintenanceRoutes
 * out of Building.Routes.ts into BuildingMaintenance.Routes.ts, and the plant refuses if it is back.
 * Every deletion is asserted to have landed, and printed as JSON.
 * Exit 0 = landed; 2 = could not plant.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MODULE_ROUTER_FILES } from "../mongo-bound-suites/reach.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const die = (m) => { console.error(`plant: CANNOT PLANT: ${m}`); process.exit(2); };
const TARGET = path.resolve(process.argv[2] || die("usage: plant-delete-module-routers.mjs <apps/api dir of a throwaway worktree>"));
if (TARGET === path.resolve(HERE, "../../..")) die("refusing to plant in the tree this file lives in; plant in a throwaway worktree");

const deleted = [];
// #121 review: EVERY module router file is deleted outright - nothing is rewritten. pm's maintenance router
// now lives in its own file (BuildingMaintenance.Routes.ts), so Building.Routes.ts holds only the module.
// Branch.Routes.ts is only a re-export of the module's branchCoreRoutes, so it goes with it (asserted).
const BRANCH = "src/routes/admin/branch/Branch.Routes.ts";
const braSrc = fs.readFileSync(path.join(TARGET, BRANCH), "utf8").trim();
if (braSrc !== 'export { branchCoreRoutes as default } from "../building/Building.Routes";') die(`${BRANCH} is no longer only the re-export of branchCoreRoutes: ${braSrc.slice(0, 200)}`);
for (const rel of [...MODULE_ROUTER_FILES, BRANCH]) {
  const abs = path.join(TARGET, rel);
  if (!fs.existsSync(abs)) die(`${rel} is not there to delete`);
  if (rel.endsWith("Building.Routes.ts") && /buildingMaintenanceRoutes/.test(fs.readFileSync(abs, "utf8"))) die(`${rel} still holds pm's buildingMaintenanceRoutes`);
  fs.rmSync(abs);
  if (fs.existsSync(abs)) die(`${rel} is still there`);
  deleted.push(rel);
}
console.log(JSON.stringify({ plant: "delete the buildings/core module's Express routers (#121)", deleted, rewritten: [] }, null, 2));
