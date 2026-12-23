/*
 * TICKET 91: no tracked source or configuration file may contain a control character.
 *
 * Why. Cause F20: a regex in apps/api/src/business/utility/bill-index.ts held a literal BACKSPACE (0x08)
 * where a word boundary was meant, so that alternative could never match. The mechanism is a tool that
 * collapses a DOUBLED backslash to one: the source "\\b" became "\b", which a JavaScript string reads as
 * 0x08. That fault corrupted edits repeatedly during this programme, and F20 shows one reached main.
 *
 * DELIBERATELY WRITTEN WITHOUT ESCAPE SEQUENCES. A gate for a lost-backslash fault that is itself built
 * from backslash escapes is one more place the same fault can hide - so this compares character CODES,
 * and contains no regular expression at all.
 *
 * Scope: tracked files with a source or configuration extension, EXCLUDING docs/ - captured evidence
 * there (logs, some markdown) legitimately holds terminal colour codes.
 *
 * Verdict is the exit code: 0 clean, 1 a control character found (each listed as file:line), 2 the gate
 * cannot answer. Runs the same from the repo root or any subdirectory.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const EXTENSIONS = [".ts", ".tsx", ".js", ".mjs", ".cjs", ".prisma", ".yml", ".yaml", ".json", ".sql", ".sh"];

// Tab (9), line feed (10) and carriage return (13) are ordinary text; every other code below 32 is not.
const isControl = (code) => code < 32 && code !== 9 && code !== 10 && code !== 13;

let top, files;
try {
  top = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8", cwd: top, maxBuffer: 64 * 1024 * 1024 })
    .split(String.fromCharCode(0))
    .filter((f) => f && !f.startsWith("docs/") && EXTENSIONS.some((e) => f.endsWith(e)));
} catch (e) {
  console.error("CANNOT ANSWER: " + String(e.message).split(String.fromCharCode(10))[0]);
  process.exit(2);
}

const hits = [];
for (const f of files) {
  let text;
  try { text = readFileSync(join(top, f), "utf8"); }
  catch { continue; }
  let line = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 10) { line += 1; continue; }
    if (isControl(c)) hits.push(f + ":" + line + "  code 0x" + c.toString(16).padStart(2, "0"));
  }
}

if (hits.length) {
  console.log("RED: " + hits.length + " control character(s) in tracked source");
  for (const h of hits.slice(0, 50)) console.log("  " + h);
  process.exit(1);
}
console.log("GREEN: no control characters in " + files.length + " tracked source and configuration files");
process.exit(0);
