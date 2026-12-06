#!/usr/bin/env node
/*
 * #121 - THE DELETION PLANT: the module's Express routers deleted, as the deletion PRs will delete them.
 *
 *   node plant-delete-module-routers.mjs <apps/api dir of a THROWAWAY worktree>
 *
 * Run ONLY in a throwaway worktree (it refuses the tree this file lives in). It deletes every module
 * router file of reach.mjs's MODULE_ROUTER_FILES, except Building.Routes.ts, which also exports pm's
 * buildingMaintenanceRoutes (not the module's): that file is rewritten to hold ONLY pm's maintenance
 * router - its module exports (buildingCoreRoutes, managerBuildingCoreRoutes, branchCoreRoutes,
 * buildingUnitsRoutes) are gone - and Branch.Routes.ts, which is only a re-export of branchCoreRoutes, is
 * deleted with it. Every change is asserted to have landed, and printed as JSON.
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

const BUILDING = "src/routes/admin/building/Building.Routes.ts";
const deleted = [];
for (const rel of MODULE_ROUTER_FILES) {
  if (rel === BUILDING) continue;
  const abs = path.join(TARGET, rel);
  if (!fs.existsSync(abs)) die(`${rel} is not there to delete`);
  fs.rmSync(abs);
  if (fs.existsSync(abs)) die(`${rel} is still there`);
  deleted.push(rel);
}
// Building.Routes.ts: pm's maintenance router only.
const bAbs = path.join(TARGET, BUILDING);
const src = fs.readFileSync(bAbs, "utf8");
const maint = src.slice(src.indexOf("function buildMaintenanceRoutes"));
if (!maint.startsWith("function buildMaintenanceRoutes")) die("Building.Routes.ts has no buildMaintenanceRoutes to keep");
const kept = `import { Router } from "express";
import {
  createMaintenanceRequest,
  deleteMaintenanceRequest,
  getMaintenanceById,
  listMaintenanceRequests,
  updateMaintenanceRequest,
} from "@/controller/admin/building/BuildingMaintenanceController";

// #121 DELETION PLANT: the module's exports of this file are deleted; pm's maintenance router stays.
${maint}`;
fs.writeFileSync(bAbs, kept);
const after = fs.readFileSync(bAbs, "utf8");
const gone = ["buildingCoreRoutes", "managerBuildingCoreRoutes", "branchCoreRoutes", "buildingUnitsRoutes"].filter((x) => !new RegExp(`export const ${x}\\b`).test(after));
if (gone.length !== 4 || !/export const buildingMaintenanceRoutes\b/.test(after)) die("the Building.Routes.ts rewrite did not land as stated");
// Branch.Routes.ts is ONLY a re-export of the module's branchCoreRoutes (so /branches is the module's):
// with that export gone it goes too, as the deletion PR's would. Asserted to be nothing but that line.
const BRANCH = "src/routes/admin/branch/Branch.Routes.ts";
const bra = path.join(TARGET, BRANCH);
const braSrc = fs.readFileSync(bra, "utf8").trim();
if (braSrc !== 'export { branchCoreRoutes as default } from "../building/Building.Routes";') die(`${BRANCH} is no longer only the re-export of branchCoreRoutes: ${braSrc.slice(0, 200)}`);
fs.rmSync(bra);
if (fs.existsSync(bra)) die(`${BRANCH} is still there`);
deleted.push(BRANCH);
console.log(JSON.stringify({ plant: "delete the buildings/core module's Express routers (#121)", deleted, rewritten: { file: BUILDING, exportsRemoved: gone, exportsKept: ["buildingMaintenanceRoutes"] } }, null, 2));
