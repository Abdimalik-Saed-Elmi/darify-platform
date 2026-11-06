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

export function readSourceFiles(): SourceFile[] {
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
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
