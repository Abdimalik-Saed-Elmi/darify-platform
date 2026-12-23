// ----- brief 19 (ledger review M4) -----
// The process keeps serving after an unhandled rejection (src/lib/process-fault.ts) only because no
// detached promise writes money without its own catch. A new detached promise fails here until it
// has been read against that policy. The list of today's sites may only shrink.
import { describe, expect, it } from "vitest";
import type { SourceFile } from "./code-check";
import { detachedPromiseFailures, detachedPromiseSites } from "./detached-promises";
import { KNOWN_DETACHED_PROMISES } from "./known-detached-promises";
import { readSourceFiles } from "./load-repo";

const files = readSourceFiles();
const BOOKS = "src/services/books/books.service.ts";
const RENT = "src/services/financial/rent-postings.service.ts";
const CATCH_UP = "src/services/books/books-catch-up.service.ts";

const appended = (path: string, text: string): SourceFile[] => files.map((f) => (f.path === path ? { ...f, text: `${f.text}\n${text}\n` } : f));
const check = (edited: readonly SourceFile[]) => detachedPromiseFailures(detachedPromiseSites(edited), KNOWN_DETACHED_PROMISES);

describe("brief 19: a detached promise is on the shrink-only list, or the build fails", { timeout: 120_000 }, () => {
  it("passes on today's repository", () => {
    const failures = check(files);
    expect(failures, failures.join("\n")).toEqual([]);
  });

  it("the probes' anchors exist: the books' async function and the pm function that is imported", () => {
    expect(files.find((f) => f.path === BOOKS)?.text).toMatch(/export async function ensureChartOfAccounts\(/);
    expect(files.find((f) => f.path === RENT)?.text).toMatch(/export async function syncInvoiceBooksNow\(/);
    expect(files.find((f) => f.path === CATCH_UP)?.text).toContain("void (async () => {");
  });

  it("fails on `void f()` in a money service", () => {
    expect(check(appended(BOOKS, "export function archRevA() { void ensureChartOfAccounts(null as any, 'c'); }"))).toEqual([
      expect.stringMatching(/^New detached promise: src\/services\/books\/books\.service\.ts \| VOID \| ensureChartOfAccounts \(not listed; line \d+\)/),
    ]);
  });

  it("fails on a bare call of an async function that is not awaited: declared in the file, or imported by name", () => {
    expect(check(appended(BOOKS, "export function archRevB() { ensureChartOfAccounts(null as any, 'c'); }"))).toEqual([
      expect.stringMatching(/^New detached promise: src\/services\/books\/books\.service\.ts \| FLOATING \| ensureChartOfAccounts /),
    ]);
    const importing: SourceFile = { path: "src/business/pm/archrev-floating.ts", text: 'import { syncInvoiceBooksNow as post } from "@/services/financial/rent-postings.service";\nexport function archRevC() { post("c", "i"); }\n' };
    expect(check([...files, importing])).toEqual([expect.stringMatching(/^New detached promise: src\/business\/pm\/archrev-floating\.ts \| FLOATING \| post /)]);
  });

  it("fails on a promise left with only a `.catch`, on an unawaited Prisma write, and on an async listener", () => {
    expect(check(appended(BOOKS, "export function archRevD() { ensureChartOfAccounts(null as any, 'c').catch(() => undefined); }"))).toEqual([
      expect.stringMatching(/\| CHAIN \| ensureChartOfAccounts /),
    ]);
    expect(check(appended(BOOKS, "export function archRevE(tx: any) { tx.journalEntry.create({ data: {} }); }"))).toEqual([expect.stringMatching(/\| FLOATING \| tx\.journalEntry\.create /)]);
    expect(check(appended(BOOKS, "export function archRevF(bus: any) { bus.on('paid', async () => { await ensureChartOfAccounts(null as any, 'c'); }); }"))).toEqual([
      expect.stringMatching(/\| CALLBACK \| bus\.on paid /),
    ]);
  });

  it("fails on one more of a kind that is already listed (the count is the limit)", () => {
    expect(check(appended("src/services/messaging/logged-send.ts", "export function archRevG() { void recordOutboundMessage({} as any); }"))).toEqual([
      expect.stringMatching(/^New detached promise: src\/services\/messaging\/logged-send\.ts \| VOID \| recordOutboundMessage \(6 now, 5 listed/),
    ]);
  });

  it("passes what is awaited, returned, or collected", () => {
    expect(
      check(
        appended(
          BOOKS,
          "export async function archRevH(tx: any) { await ensureChartOfAccounts(tx, 'c'); const p = ensureChartOfAccounts(tx, 'c'); await Promise.all([p, tx.journalEntry.create({ data: {} })]); return ensureChartOfAccounts(tx, 'c'); }",
        ),
      ),
    ).toEqual([]);
  });

  it("fails on a stale entry: the listed site is gone", () => {
    const awaited = files.map((f) => (f.path === CATCH_UP ? { ...f, text: f.text.replace("void (async () => {", "await (async () => {") } : f));
    expect(check(awaited)).toEqual([expect.stringMatching(/^Stale entry: src\/services\/books\/books-catch-up\.service\.ts \| VOID \| \(async function\) is listed 1 time\(s\) and found 0\. The list may only shrink: remove it\./)]);
  });

  it("fails on an entry with no basis, and on an entry listed twice", () => {
    const sites = detachedPromiseSites(files);
    const first = KNOWN_DETACHED_PROMISES[0];
    expect(detachedPromiseFailures(sites, [...KNOWN_DETACHED_PROMISES.slice(1), { ...first, basis: " " }])).toEqual([expect.stringMatching(/^No basis: /)]);
    expect(detachedPromiseFailures(sites, [...KNOWN_DETACHED_PROMISES, first])).toEqual([expect.stringMatching(/^Listed twice: /)]);
  });

  // 41 sites in 32 entries on a2d5221; 42 since the ledger re-check's N1 (the catch no longer awaits its own
  // window flush before logging a fault, which is one more detached call inside the catch itself). 40 in 30 since #163:
  // the two maintenance controllers' four staff-alert sites are the maintenance store's two. 42 in 32 since
  // the two commands of a new server's install, starting-data.ts and create-platform-admin.ts. 40 in 31 since a sign-in
  // clears its count of wrong passwords with its lastLogin stamp, awaited before it answers (src/lib/sign-in-lock.ts).
  it("lists exactly the 40 sites in 31 entries; two write money: the books catch-up, and the cron tick that is not running", () => {
    expect(KNOWN_DETACHED_PROMISES).toHaveLength(31);
    expect(KNOWN_DETACHED_PROMISES.reduce((n, k) => n + k.count, 0)).toBe(40);
    expect(detachedPromiseSites(files)).toHaveLength(40);
    expect(KNOWN_DETACHED_PROMISES.filter((k) => k.basis.startsWith("MONEY")).map((k) => k.file)).toEqual([CATCH_UP, "src/services/jobs/scheduler.ts"]);
    expect(KNOWN_DETACHED_PROMISES.filter((k) => k.basis.startsWith("MONEY") && !k.basis.includes("NOT RUNNING")).map((k) => k.file)).toEqual([CATCH_UP]);
  });
});
// ----- end brief 19 -----
