/*
 * P2-03: the statements moved from src/index.ts into src/legacy-express-app.ts are the same statements.
 * Reads index.ts at <base-ref> (git show), takes from `const app = express();` up to the line before
 * `// Start server`, drops the one line that stayed (`const PORT = ...`), and compares it line for line
 * with the body of createLegacyExpressApp() with its two-space indent removed. Exit 0 = identical.
 *   node move-is-verbatim.mjs <base-ref>     (run from apps/api)
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const NL = String.fromCharCode(10), CR = String.fromCharCode(13);
const norm = (t) => t.split(CR).join("").split(NL);
const base = norm(execFileSync("git", ["show", `${process.argv[2]}:apps/api/src/index.ts`], { encoding: "utf8" }));
const from = base.indexOf("const app = express();");
const to = base.indexOf("// Start server");
const moved = base.slice(from, to).filter((l) => l !== "const PORT = port || 3000;");
const now = norm(fs.readFileSync("src/legacy-express-app.ts", "utf8"));
const start = now.findIndex((l) => l.startsWith("export function createLegacyExpressApp")) + 1;
const end = now.findIndex((l) => l.startsWith("  return { app, whitelist"));
const body = now.slice(start, end).map((l) => (l.startsWith("  ") ? l.slice(2) : l));
const trim = (a) => { const b = [...a]; while (b.length && b[b.length - 1].trim() === "") b.pop(); return b; };
const A = trim(moved), B = trim(body);
const diffs = [];
for (let i = 0; i < Math.max(A.length, B.length); i++) if (A[i] !== B[i]) diffs.push({ line: i + 1, base: A[i], now: B[i] });
console.log(JSON.stringify({ baseRef: process.argv[2], movedLines: A.length, factoryLines: B.length, differing: diffs.length, diffs: diffs.slice(0, 10) }, null, 1));
process.exit(diffs.length ? 1 : 0);
