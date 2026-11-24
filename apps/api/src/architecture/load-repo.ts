/**
 * Reads the real repository for the architecture test. The checkers themselves
 * are pure; only this file touches the file system.
 */
import fs from "fs";
import path from "path";
import type { SourceFile } from "./code-check";

export const REPO_ROOT = path.resolve(__dirname, "..", "..");
export const SCHEMA_PATH = path.join(REPO_ROOT, "prisma", "schema.prisma");

export function readSchema(): string {
  return fs.readFileSync(SCHEMA_PATH, "utf8");
}

/**
 * Production source under `src/`. Tests, the test fakes and the architecture
 * checker itself (which names every model on purpose) are not checked.
 */
export function isCheckedSource(rel: string): boolean {
  return rel.endsWith(".ts") && !rel.endsWith(".d.ts") && !rel.endsWith(".test.ts") && !rel.startsWith("src/test-support/") && !rel.startsWith("src/architecture/");
}

/**
 * Read once per process: the repository does not change while the suite runs, and the checkers call
 * this case after case (675 files each time - the figure said 643 until it was counted again on
 * 23 November 2026; it drifts every time the tree grows, which is why the count is now derived in the
 * one place that needs it rather than quoted in prose).
 *
 * Measured, 15 November 2026, so nobody repeats the experiment: this is NOT why the suite is slow.
 * With and without the cache it spends ~97 seconds in its tests - the cost is the scanning in the
 * checkers, not the reading. What it did help with is the gate: with the cache and one file at a
 * time, the suite stops exiting 1 on vitest's "Timeout calling onTaskUpdate" **on an idle machine**.
 * It still times out when something heavy runs beside it, which is why the gate decides on the test
 * counts as well (b16-static.sh).
 */
let cached: SourceFile[] | null = null;

export function readSourceFiles(): SourceFile[] {
  if (cached) return cached;
  const out: SourceFile[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else {
        const rel = path.relative(REPO_ROOT, abs).split(path.sep).join("/");
        if (isCheckedSource(rel)) out.push({ path: rel, text: fs.readFileSync(abs, "utf8") });
      }
    }
  };
  walk(path.join(REPO_ROOT, "src"));
  cached = out.sort((a, b) => a.path.localeCompare(b.path));
  return cached;
}

/** For a test that writes a file and wants the next read to see it. */
export function forgetSourceFiles(): void {
  cached = null;
}
