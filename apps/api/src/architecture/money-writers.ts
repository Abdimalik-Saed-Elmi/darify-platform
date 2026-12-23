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
 *
 * THE ASSOCIATION'S MONEY JOINED THIS LIST ON 16 NOVEMBER 2026, 20:30, and that is the whole of the
 * owner's ruling 3 of that evening. Specification §3.8.1 claimed control 1 over ring-fenced
 * Association money - "one writer, the posting service, enforced by the architecture test" - was
 * BUILT. It was not. What was enforced was one writer for `AssocUnit` and `ParticipationQuota`, the
 * association's ROLE AND QUOTA tables, and this register, whose eight models were every one of them
 * Property Management's. A new writer of association money - a levy, a levy payment, a fund movement
 * - was caught by nothing at all. Other people's money, with the one check we had looking the other
 * way.
 *
 *   "A specification that says a control exists is worse than one that says it does not, because
 *    nobody goes looking."
 *
 * So the scope of this file widens: it is no longer "money against a Unit", it is MONEY RECORDED
 * AGAINST SOMEBODY WHOSE MONEY WE HOLD - a tenant's or owner's, through Property Management, or an
 * association's, through its levies. The exclusions below were written for the narrower scope and
 * were re-read against the wider one: `JournalEntry`/`JournalLine` still stay out (the books post
 * FROM these documents and never decide whether a party may be charged), and so do
 * `Account`/`AccountTransaction` - the reason given for them, "not per-Unit", is now the wrong
 * reason, but the right one holds: an association's bank account is cash and bank, and a movement of
 * it is posted from a levy or a payment that IS on this list.
 *
 * AND THE ASSOCIATION GETS THE SINGLE WRITER IT WAS SAID TO HAVE (`ASSOC_MONEY_WRITERS` below).
 * Listing the sites alone would have made a new writer of association money visible; it would not
 * have made it refused. The specification promised one writer, so there is now one: a create of an
 * association money model outside those files fails the build, by name.
 * The key is `file::function::model`, not a line number, so moving code does not churn the list.
 */

/**
 * The models whose creation records money against somebody whose money we hold.
 *
 * Property Management's eight came first (ruling I, 14 November 2026). The association's four joined
 * them on 16 November 2026, 20:30 - see this file's header for why they were missing and what that
 * meant.
 */
export const MONEY_MODELS = [
  // --- Property Management: money against a Unit
  "invoice",
  "financialPayment",
  "rentSchedule",
  "utilityCharge",
  "ownerLedgerTransaction",
  "unitFeeSettings",
  "ownerInvoice",
  "ownerInvoicePayment",
  // --- the Association: money belonging to the owners collectively, which the company only holds
  "levy",
  "levyAllocation",
  "levyPayment",
  "levyRun",
  // --- the utility area: a service provider's charge to a tenant, and the company's own bulk bill
  // from its provider. Added 17 November 2026, found while measuring "Record payment": a utility bill
  // charges a tenant real money and nothing pinned who may create one. The same position the
  // association's money was in that morning, one area over.
  "utilityBill",
  "bulkUtilityBill",
  "bulkUtilityBillPayment",
] as const;

/**
 * Which of them are the association's. Kept as its own list because the association's money answers
 * to a different control (§3.8.1's four) and to a different guard vocabulary: `assertUnitMayBeLet`
 * means nothing to a levy.
 */
export const ASSOC_MONEY_MODELS = ["levy", "levyAllocation", "levyPayment", "levyRun"] as const;

/**
 * CONTROL 1, FOR REAL THIS TIME: the only files in `src` that may create an association money
 * record. §3.8.1 said "one writer, the posting service, enforced by the architecture test" and named
 * it BUILT; this is that sentence, enforced.
 *
 * Two files, because the association raises money in one place and receives it in another, and
 * folding them together would be a refactor dressed as a control. A create of any
 * `ASSOC_MONEY_MODELS` row anywhere else fails the build and says so by name - which is the thing
 * that was missing, and the reason a new writer of other people's money would have gone unnoticed.
 */
export const ASSOC_MONEY_WRITERS = [
  "src/business/assoc/levy-run.service.ts",
  "src/business/assoc/levy-payments.service.ts",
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

/**
 * The association's money has no run-time guard of its own, and saying so is the point: of §3.8.1's
 * four controls, 1 is enforced by `ASSOC_MONEY_WRITERS` as of tonight, 4 (the three-way
 * reconciliation) stands, and 2 and 3 are unbuilt - measured at 51 and 28 hours and deferred by the
 * owner the same evening. So an association entry's basis names the single writer and the state of
 * the controls, and these are the words it may use.
 */
export const ASSOC_BASIS_WORDS = [
  "assertAssocMoneySingleWriter",
  // The Books Start Date lock, which the levy payment path does call. It is a real function in
  // src/services/books, and the check below refuses a basis naming anything that is not here - which
  // is how it caught this entry naming it before it was registered.
  "assertBooksOpenFor",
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

/*
 * THE FOUR SPELLINGS THIS USED TO WALK PAST (row 17 of the gate audit, closed 17 November 2026).
 *
 * It was one regex per LINE, `\.(model)\.(create|createMany)`, and the audit named four ways round it:
 * a line-wrapped call, `upsert`, `createManyAndReturn`, and a delegate held in a variable. None existed
 * in `src` when this was written - I checked all four, and the only lines ending in a money delegate
 * are reads - so this closes the hole before something arrives through it rather than after.
 *
 * `\s*` across the dot lets the call wrap, because the scan now reads the file as text rather than
 * line by line. The two verbs are added: `upsert` creates a row when none matches, and
 * `createManyAndReturn` is `createMany` with the rows handed back.
 */
const CREATE = new RegExp(`\\.\\s*(${MONEY_MODELS.join("|")})\\s*\\.\\s*(create|createMany|createManyAndReturn|upsert)\\b`, "g");

/*
 * AND THE ONE A REGEX CANNOT FOLLOW, narrowed after it cried wolf. `const inv = db.invoice;` then
 * `inv.create(...)` later: no pattern over text can connect the two, so the ALIAS is treated as the
 * site - the moment a money delegate is put into a variable is the last point at which a reader can
 * see what is about to happen.
 *
 * THE FIRST VERSION OF THIS MATCHED ANY RECEIVER, and it immediately reported
 * `waafi-invoice-payment.service.ts:1080`, `const invoice = tx.invoice;` - where `tx` is a WaafiPay
 * TRANSACTION RECORD and `tx.invoice` is its related invoice, not a Prisma delegate at all. A check
 * that cries wolf is how a real violation gets waved through, so the receiver is limited to the two
 * names that can only be the client in this codebase: `prisma` and `db`.
 *
 * NAMED RESIDUAL: `tx` is used for BOTH a Prisma transaction client (`tx.journalEntry.create`) and a
 * WaafiPay transaction record (`tx.invoice`), so an alias taken off `tx` cannot be told apart from a
 * relation by text. It is excluded rather than guessed at. Closing it needs the type checker rather
 * than a regex - the same answer this file's header already gives for the other blind spellings.
 */
const ALIAS = new RegExp(`=\\s*(?:await\\s+)?(?:prisma|db)\\s*\\.\\s*(${MONEY_MODELS.join("|")})\\s*[;,)]`, "g");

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
    // Line starts, so a match offset in the whole text can be turned back into a line number. The scan
    // reads the file as TEXT rather than line by line, which is what lets a wrapped call be seen.
    const starts: number[] = [];
    let at = 0;
    for (const l of lines) {
      starts.push(at);
      at += l.length + 1;
    }
    const lineOf = (offset: number): number => {
      let lo = 0;
      let hi = starts.length - 1;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (starts[mid] <= offset) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    };
    const commented = (index: number): boolean => {
      // A doc comment that SHOWS the shape of a money write is not a money write. Without this the
      // list carries a phantom site, and a phantom entry is one nobody can ever delete honestly.
      const trimmed = lines[index].trimStart();
      return trimmed.startsWith("*") || trimmed.startsWith("//") || trimmed.startsWith("/*");
    };

    for (const re of [CREATE, ALIAS]) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(file.text)) !== null) {
        const index = lineOf(m.index);
        if (commented(index)) continue;
        out.push({ path: file.path, fn: enclosingName(lines, index), model: m[1], line: index + 1 });
      }
    }
  }
  // One site per key: a wrapped call can match the alias pattern too, and the list is keyed by
  // file::function::model, so a duplicate would demand two identical entries.
  const seen = new Set<string>();
  return out.filter((s) => {
    const k = siteKey(s);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function siteKey(s: FoundSite): string {
  // A function declaration, not a const arrow: findMoneyWriterSites above calls it, and a const would
  // not be initialised yet at module-evaluation order in some bundlers.
  return `${s.path}::${s.fn}::${s.model}`;
}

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
  const guardNames = new Set<string>([...PM_GUARDS, ...ASSOC_BASIS_WORDS]);

  for (const site of found) {
    if (!listedKeys.has(siteKey(site))) {
      failures.push(
        `${site.path}:${site.line} creates a money record (${site.model}) in ${site.fn}, and is on no line of KNOWN_MONEY_WRITERS. ` +
          `Ruling I: every money writer is accounted for in writing. Add it with the guard that protects it, or with why none is needed.`,
      );
    }
  }
  /*
   * CONTROL 1. A create of an association money model outside `ASSOC_MONEY_WRITERS` fails here, by
   * name. Listing a site makes it visible; this makes it refused, and §3.8.1 claimed the refusal
   * existed for months before tonight.
   */
  for (const site of found) {
    if (!(ASSOC_MONEY_MODELS as readonly string[]).includes(site.model)) continue;
    if ((ASSOC_MONEY_WRITERS as readonly string[]).includes(site.path)) continue;
    failures.push(
      `${site.path}:${site.line} creates an ASSOCIATION money record (${site.model}) in ${site.fn}, and that file is not one of the association's money writers. ` +
        `§3.8.1 control 1: the association's money has ONE writer (${ASSOC_MONEY_WRITERS.join(", ")}). This is other people's money - move the write there, or change the control deliberately.`,
    );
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
