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
  test: {
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    environment: "node",
    /*
     * THE SUITE DOES NOT READ `.env` (18 November 2026). See src/test-support/no-dotenv.setup.ts: a
     * `.env` written so the app could be clicked through by hand turned three green tests red,
     * including two characterisation suites whose job is to answer "exactly as on the base commit".
     * Absent is the state every frozen answer was recorded under, and the state CI runs in.
     */
    setupFiles: ["src/test-support/no-dotenv.setup.ts"],
  },
});
