#!/usr/bin/env node
/*
 * #121 - the harness lanes' typecheck, as JSON: `tsc -p scripts/postgres-boot/tsconfig.lanes.json` in the
 * apps/api given (default: this file's own), its exit code and its output, for prove-lazy.mjs.
 *
 *   node typecheck-lanes.mjs --out <tsc.json> [--api <apps/api dir>]
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const API = path.resolve(arg("api", path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")));
const OUT = arg("out") || (console.error("usage: --out <tsc.json> [--api <dir>]"), process.exit(2));
const tsc = path.join(API, "node_modules", "typescript", "bin", "tsc");
const r = spawnSync(process.execPath, [tsc, "-p", "scripts/postgres-boot/tsconfig.lanes.json"], { cwd: API, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
if (r.status === null) { console.error(`tsc did not run: ${r.error?.message ?? r.signal}`); process.exit(2); }
fs.writeFileSync(OUT, JSON.stringify({ command: "tsc -p scripts/postgres-boot/tsconfig.lanes.json", exitCode: r.status, output: `${r.stdout}${r.stderr}` }, null, 2) + "\n");
console.log(`tsc exit ${r.status}`);
