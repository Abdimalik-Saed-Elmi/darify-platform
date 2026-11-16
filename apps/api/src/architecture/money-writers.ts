/**
 * THE PINNED MONEY-WRITER CHECK (the owner's ruling I, 14 November 2026):
 *
 *   "A run-time gate is only called by code that remembers to call it; the pinned check is what
 *    catches the writer that forgets. That is why this is worth more than the gate I was asking
 *    for."
 *
 * Eleven money paths that recorded money against a Unit outside Property Management were found one
 * at a time, by accident, over weeks. Six run-time guards now stand on the ones we know about. This
 * file is what stands on the ones we do not: **every place in `src` that creates a money record
 * against a Unit must be on the list below, with a basis.** A new one fails the build until
 * somebody says, in writing, which guard protects it or why it needs none.
 *
 * WHY EVERY SITE AND NOT ONLY THE UNGATED ONES. A check that asks "does this file mention a
 * guard?" passes the moment a second, ungated writer is added to a file that already has one —
 * which is exactly how a twelfth would arrive. So the pin is per SITE, and a gated site is on the
 * list too, with the guard named as its basis. The list may only shrink or be edited deliberately;
 * it can never grow by accident, because growing it is the thing that fails.
 *
 * WHAT COUNTS AS A MONEY WRITER. Creating a row of one of `MONEY_MODELS`: the documents and ledger
 * rows that put money against a Unit. Updates are not counted — an update of an existing row is
 * guarded by the rule that created it, and counting them would drown the list in status changes.
 * Deliberately NOT included: `JournalEntry` and `JournalLine` (the books post FROM these documents
 * and never decide whether a Unit may be charged), `Account`/`AccountTransaction` (cash and bank,
 * not per-Unit), and anything under `src/prisma/**` (the demo seed, which is not a money path a
 * person can reach).
 *
 * The key is `file::function::model`, not a line number, so moving code does not churn the list.
 */

/** The models whose creation records money against a Unit. */
export const MONEY_MODELS = [
  "invoice",
  "financialPayment",
  "rentSchedule",
  "utilityCharge",
  "ownerLedgerTransaction",
  "unitFeeSettings",
  "ownerInvoice",
  "ownerInvoicePayment",
] as const;

/**
 * The names a basis may name: the six run-time guards the owner ruled must NOT be folded onto one
 * shape, and the two shared predicates they are all built on. Naming anything else that looks like
 * a guard (assert…, guard…, claim…) fails the build, so a basis cannot cite something imaginary.
 */
export const PM_GUARDS = [
  "assertUnitMayBeLet",
  "guardRentInvoiceUnit",
  "guardRentPaymentUnit",
  "guardRentScheduleUnit",
  "assertFeeSettingsUnitInPm",
  "assertOwnerChargeUnitInPm",
  "assertUtilityChargeUnitInPm",
  "claimOwnerChargeUnit",
  // the shared predicates underneath them
  "assertUnitsInPm",
  "unitIdsOutsidePm",
  "unitRoleBeganOn",
] as const;

export interface MoneyWriterSite {
  /** `file::function::model` */
  site: string;
  /** Which guard protects it, or why none is needed. Never empty, never "existing". */
  basis: string;
}

/** A create call on a money model, with the function it sits in. */
export interface FoundSite {
  path: string;
  fn: string;
  model: string;
  line: number;
}

const CREATE = new RegExp(`\\.(${MONEY_MODELS.join("|")})\\.(create|createMany)\\b`);

/**
 * The TOP-LEVEL name the site sits inside — a declaration at column zero, so the key is the
 * exported function a reader can find, not whatever little arrow happens to be nearest. That also
 * makes the key stable: moving code inside a function does not churn the list.
 */
function enclosingName(lines: readonly string[], index: number): string {
  const patterns = [
    /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z0-9_$]+)/,
    /^(?:export\s+)?(?:const|let)\s+([A-Za-z0-9_$]+)\s*[:=]/,
    /^(?:export\s+)?class\s+([A-Za-z0-9_$]+)/,
  ];
  for (let i = index; i >= 0; i--) {
    for (const pattern of patterns) {
      const m = pattern.exec(lines[i]);
      if (m && m[1]) return m[1];
    }
  }
  return "<top-level>";
}

/** Files this check does not read: tests, test support, the demo seed, and this file's own list. */
export function isScannedFile(path: string): boolean {
  if (!path.startsWith("src/")) return false;
  if (!path.endsWith(".ts")) return false;
  if (/\.test\.ts$/.test(path)) return false;
  if (path.startsWith("src/test-support/")) return false;
  if (path.startsWith("src/prisma/")) return false;
  if (path.startsWith("src/architecture/")) return false;
  return true;
}

/** Every money-create site in the given sources. */
export function findMoneyWriterSites(files: ReadonlyArray<{ path: string; text: string }>): FoundSite[] {
  const out: FoundSite[] = [];
  for (const file of files) {
    if (!isScannedFile(file.path)) continue;
    const lines = file.text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      // A doc comment that SHOWS the shape of a money write is not a money write. Without this the
      // list carries a phantom site, and a phantom entry is one nobody can ever delete honestly.
      const trimmed = lines[i].trimStart();
      if (trimmed.startsWith("*") || trimmed.startsWith("//") || trimmed.startsWith("/*")) continue;
      const match = CREATE.exec(lines[i]);
      if (!match) continue;
      out.push({ path: file.path, fn: enclosingName(lines, i), model: match[1], line: i + 1 });
    }
  }
  return out;
}

export const siteKey = (s: FoundSite): string => `${s.path}::${s.fn}::${s.model}`;

/**
 * The failures. Empty means the repository and the list agree.
 *
 *  - a site that is not on the list        -> a money writer nobody has accounted for (ruling I);
 *  - a listed site that no longer exists   -> stale, delete the line;
 *  - an entry with no real basis           -> the line says nothing, so it protects nothing;
 *  - a basis naming a guard that does not exist -> the name is wrong or the guard was removed.
 */
export function moneyWriterFailures(
  files: ReadonlyArray<{ path: string; text: string }>,
  listed: ReadonlyArray<MoneyWriterSite>,
): string[] {
  const failures: string[] = [];
  const found = findMoneyWriterSites(files);
  const foundKeys = new Set(found.map(siteKey));
  const listedKeys = new Set(listed.map((l) => l.site));
  const guardNames = new Set<string>(PM_GUARDS);

  for (const site of found) {
    if (!listedKeys.has(siteKey(site))) {
      failures.push(
        `${site.path}:${site.line} creates a money record (${site.model}) in ${site.fn}, and is on no line of KNOWN_MONEY_WRITERS. ` +
          `Ruling I: every money writer is accounted for in writing. Add it with the guard that protects it, or with why none is needed.`,
      );
    }
  }
  for (const entry of listed) {
    if (!foundKeys.has(entry.site)) {
      failures.push(`KNOWN_MONEY_WRITERS has a stale entry: ${entry.site} creates no money record any more. Delete the line.`);
    }
    const basis = entry.basis.trim();
    if (basis.length < 20) {
      failures.push(`KNOWN_MONEY_WRITERS entry ${entry.site} has no real basis. Say which guard protects it, or why none is needed.`);
    }
    for (const word of basis.split(/[^A-Za-z0-9_$]+/)) {
      if (/^(assert|guard|claim)[A-Z]/.test(word) && !guardNames.has(word)) {
        failures.push(`KNOWN_MONEY_WRITERS entry ${entry.site} names "${word}", which is not a guard or scope check this code has (see PM_GUARDS).`);
      }
    }
  }
  return failures;
}
