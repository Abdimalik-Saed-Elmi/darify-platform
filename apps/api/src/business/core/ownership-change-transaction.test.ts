import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/**
 * Phase 0 step 8, ledger review D1. A change of Ownership and the Management Mandate sync that follows it
 * (ownership-observers.ts) must commit together or not at all: a sync interrupted partway strands the Unit's
 * live fee row on a closed Mandate, and the Service Fee silently becomes 0. `openOwnership` always runs
 * inside the caller's transaction (createOwnershipRecord); `changeOwnership` did not, on four admin routes.
 * This test fails the build on any production file that hands `changeOwnership` the plain client.
 */
const ROOT = path.resolve(__dirname, "..", "..", "..");

function productionFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "golden-master-out") continue;
      out.push(...productionFiles(p));
    } else if (/\.(ts|js)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) {
      out.push(p);
    }
  }
  return out;
}

describe("Ownership changes run in a transaction with their Mandate sync (step 8, ledger review D1)", () => {
  it("no production file calls changeOwnership or openOwnership with the plain prisma client", () => {
    const offenders: string[] = [];
    for (const file of [...productionFiles(path.join(ROOT, "src")), ...productionFiles(path.join(ROOT, "scripts"))]) {
      const text = fs.readFileSync(file, "utf8");
      const lines = text.split(/\r?\n/);
      lines.forEach((line, i) => {
        if (/\b(changeOwnership|openOwnership)\(\s*prisma\b/.test(line)) offenders.push(`${path.relative(ROOT, file).replace(/\\/g, "/")}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(offenders, "wrap the call in prisma.$transaction((tx) => changeOwnership(tx, ...)) so the Mandate sync cannot half-commit").toEqual([]);
    // The timeout, not the assertion: this scan reads every file under src/ and scripts/, which takes
    // longer than vitest's 5 s default once the whole folder runs in parallel (it tipped over when the
    // building-owner suites were added beside it). The same scan next door has carried 120 s since
    // Brief 9 (pm and assoc building-attachment-single-writer.test.ts; RUN-DECISIONS SW-10). A gate
    // that reddens on how many files happen to run beside it is a false alarm, and the owner has had
    // one of those retired this week already.
  }, 120_000);
});
