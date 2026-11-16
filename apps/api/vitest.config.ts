import { defineConfig } from "vitest/config";
import path from "path";

/*
 * THE SUITE INCLUDES `scripts/` AS WELL AS `src/` (16 November 2026, 19:00).
 *
 * It did not, and that was a hole of the exact kind the owner's new rule exists to stop: the golden
 * master's planted-failure test was written under `scripts/golden-master/`, ran nowhere, and reported
 * nothing. A proof that a gate can fail is worth nothing if the proof is never executed - "a glob
 * that matched nothing" is the same bug as a verdict read from human output, one layer further out.
 *
 * `scripts/` holds the golden-master compare and the backfills: code that decides whether a landing
 * passes and code that rewrites money rows. It belongs in the suite.
 */
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { include: ["src/**/*.test.ts", "scripts/**/*.test.ts"], environment: "node" },
});
