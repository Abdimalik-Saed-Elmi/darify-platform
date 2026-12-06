#!/usr/bin/env node
/*
 * P2-01 (issue #99) - the entry point of the buildings/core write-inventory gate, from ANY cwd.
 *
 *   node apps/api/scripts/p2/core-writes/gate.mjs [--write]
 *
 * ts-node and tsconfig-paths resolve the `@/` alias from the working directory, so a gate run from
 * the repository root or a subdirectory would not find apps/api/tsconfig.json and would fail for a
 * reason that has nothing to do with the inventory. This runs inventory.ts with cwd = apps/api,
 * located from this file, and passes its exit code through unchanged: 0 PASS, 1 FAIL, 2 CANNOT ANSWER.
 * The verdict is the exit code (and the JSON on stdout), never a line of prose.
 *
 * The walk constructs the application's routers, whose config refuses to load without a JWT secret;
 * the walk never signs or checks a token, so a harness-only value is supplied when none is set.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const api = path.resolve(here, '..', '..', '..');
const env = { ...process.env };
if (!env.JWT_SECRET_KEY) env.JWT_SECRET_KEY = 'harness-only-not-a-secret-at-least-32-characters-long';
const tsNode = path.join(api, 'node_modules', 'ts-node', 'dist', 'bin.js');
const ran = spawnSync(
  process.execPath,
  [tsNode, '-r', 'tsconfig-paths/register', '--transpile-only', path.join(here, 'inventory.ts'), ...process.argv.slice(2)],
  { cwd: api, env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' },
);
if (ran.error) {
  process.stdout.write(JSON.stringify({ gate: 'p2-01-core-write-inventory', verdict: 'CANNOT ANSWER', why: String(ran.error) }) + '\n');
  process.exit(2);
}
// The application's own boot logging goes to stdout; only the gate's JSON (the last JSON document) is ours.
const out = String(ran.stdout || '');
const start = out.lastIndexOf('\n{"gate"') >= 0 ? out.lastIndexOf('\n{"gate"') + 1 : out.indexOf('{"gate"');
const start2 = out.lastIndexOf('{\n  "gate"');
const from = Math.max(start, start2);
process.stdout.write(from >= 0 ? out.slice(from) : out);
if (ran.status !== 0 && ran.status !== 1) process.stderr.write(String(ran.stderr || '').split('\n').slice(-15).join('\n') + '\n');
process.exit(ran.status === 0 || ran.status === 1 ? ran.status : 2);
