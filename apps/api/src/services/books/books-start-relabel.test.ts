import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { legacyBusinessZone, relabelBooksStartDates, type RelabelDb } from "./books-start-relabel";
import { getBooksStartDate } from "./books.service";
import type { Prisma } from "@prisma/client";
import { booksStartInstant } from "./journal-rules";

/** Brief 15 A (R10-G4(a)): a Books Start Date stored at the zone's midnight is re-labelled once, recorded. */
describe("the Books Start Date re-label", () => {
  const seed = () => {
    const db = new FakePrisma();
    db.seed("company", { id: "mog", timezone: "Africa/Mogadishu" });
    db.seed("company", { id: "utc", timezone: "UTC" });
    db.seed("company", { id: "lbl", timezone: "Africa/Mogadishu" });
    db.seed("company", { id: "odd", timezone: "Africa/Mogadishu" });
    // Ledger review F2: old code wrote every start at BUSINESS_TZ's midnight (Mogadishu), whatever the
    // Company's own zone. A UTC Company's 1 December start is therefore 21:00Z on 30 November too.
    db.seed("booksSettings", { id: "b-mog", companyId: "mog", booksStartDate: new Date("2024-11-30T21:00:00.000Z") });
    db.seed("booksSettings", { id: "b-utc", companyId: "utc", booksStartDate: new Date("2024-11-30T21:00:00.000Z") });
    db.seed("booksSettings", { id: "b-lbl", companyId: "lbl", booksStartDate: new Date("2024-12-01T00:00:00.000Z") });
    db.seed("booksSettings", { id: "b-odd", companyId: "odd", booksStartDate: new Date("2024-12-01T09:15:00.000Z") });
    db.seed("booksSettings", { id: "b-none", companyId: "none", booksStartDate: null });
    return db;
  };
  const run = (db: FakePrisma, dryRun = false, writtenInZone = "Africa/Mogadishu") =>
    relabelBooksStartDates(db.asGlobalClient as unknown as RelabelDb, { dryRun, log: () => undefined, writtenInZone });

  it("re-labels a row written at BUSINESS_TZ's midnight to UTC midnight of that day, whatever the Company's zone (F2)", async () => {
    const db = seed();
    const out = await run(db);
    expect(out.relabelled.map((l) => [l.companyId, l.before, l.after])).toEqual([
      ["mog", "2024-11-30T21:00:00.000Z", "2024-12-01T00:00:00.000Z"],
      ["utc", "2024-11-30T21:00:00.000Z", "2024-12-01T00:00:00.000Z"],
    ]);
    const stored = Object.fromEntries(
      db.all("booksSettings").map((b) => [b.id, b.booksStartDate ? (b.booksStartDate as Date).toISOString() : null]),
    );
    expect(stored).toEqual({
      "b-mog": "2024-12-01T00:00:00.000Z",
      "b-utc": "2024-12-01T00:00:00.000Z",
      "b-lbl": "2024-12-01T00:00:00.000Z",
      "b-odd": "2024-12-01T09:15:00.000Z",
      "b-none": null,
    });
    expect(booksStartInstant(new Date(stored["b-mog"]!), "Africa/Mogadishu").toISOString()).toBe("2024-11-30T21:00:00.000Z");
    // The UTC Company's books open on 1 December, at its own midnight: never on 30 November.
    expect(booksStartInstant(new Date(stored["b-utc"]!), "UTC").toISOString()).toBe("2024-12-01T00:00:00.000Z");
    expect(out.alreadyLabels).toBe(1);
    expect(out.unreadable.map((l) => l.companyId)).toEqual(["odd"]);
    expect(db.all("auditLog").map((a) => [a.action, a.entityId])).toEqual([
      ["BOOKS_START_DATE_RELABELLED", "b-mog"],
      ["BOOKS_START_DATE_RELABELLED", "b-utc"],
    ]);
  });
  it("reads the zone the rows were written in from the retired BUSINESS_TZ (default Mogadishu)", async () => {
    expect(legacyBusinessZone({})).toBe("Africa/Mogadishu");
    expect(legacyBusinessZone({ BUSINESS_TZ: "Asia/Dubai" })).toBe("Asia/Dubai");
    expect(legacyBusinessZone({ BUSINESS_TZ: "nonsense" })).toBe("Africa/Mogadishu");
    const db = new FakePrisma();
    db.seed("booksSettings", { id: "b", companyId: "c", booksStartDate: new Date("2024-11-30T20:00:00.000Z") });
    const out = await run(db, false, "Asia/Dubai");
    expect(out.relabelled.map((l) => l.after)).toEqual(["2024-12-01T00:00:00.000Z"]);
  });
  it("getBooksStartDate refuses a start it cannot read, so the books never open a day early (F2)", async () => {
    const db = new FakePrisma();
    db.seed("company", { id: "c", timezone: "UTC" });
    db.seed("booksSettings", { id: "b", companyId: "c", booksStartDate: new Date("2024-11-30T21:00:00.000Z") });
    const tx = db.asGlobalClient as unknown as Prisma.TransactionClient;
    await expect(getBooksStartDate(tx, "c")).rejects.toThrow(/older form .* Contact support/);
    await run(db);
    expect((await getBooksStartDate(tx, "c"))!.toISOString()).toBe("2024-12-01T00:00:00.000Z");
  });
  it("is idempotent, and a dry run writes nothing", async () => {
    const dry = seed();
    expect((await run(dry, true)).relabelled).toHaveLength(2);
    expect(dry.all("auditLog")).toHaveLength(0);
    const db = seed();
    await run(db);
    const again = await run(db);
    expect(again.relabelled).toEqual([]);
    expect(db.all("auditLog")).toHaveLength(2);
  });
});
