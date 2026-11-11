import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { relabelBooksStartDates, type RelabelDb } from "./books-start-relabel";
import { booksStartInstant } from "./journal-rules";

/** Brief 15 A (R10-G4(a)): a Books Start Date stored at the zone's midnight is re-labelled once, recorded. */
describe("the Books Start Date re-label", () => {
  const seed = () => {
    const db = new FakePrisma();
    db.seed("company", { id: "mog", timezone: "Africa/Mogadishu" });
    db.seed("company", { id: "ny", timezone: "America/New_York" });
    db.seed("company", { id: "lbl", timezone: "Africa/Mogadishu" });
    db.seed("company", { id: "odd", timezone: "Africa/Mogadishu" });
    db.seed("booksSettings", { id: "b-mog", companyId: "mog", booksStartDate: new Date("2024-11-30T21:00:00.000Z") });
    db.seed("booksSettings", { id: "b-ny", companyId: "ny", booksStartDate: new Date("2024-12-01T05:00:00.000Z") });
    db.seed("booksSettings", { id: "b-lbl", companyId: "lbl", booksStartDate: new Date("2024-12-01T00:00:00.000Z") });
    db.seed("booksSettings", { id: "b-odd", companyId: "odd", booksStartDate: new Date("2024-12-01T09:15:00.000Z") });
    db.seed("booksSettings", { id: "b-none", companyId: "none", booksStartDate: null });
    return db;
  };
  const run = (db: FakePrisma, dryRun = false) =>
    relabelBooksStartDates(db.asGlobalClient as unknown as RelabelDb, { dryRun, log: () => undefined });

  it("re-labels a zone-midnight row to UTC midnight of its day, and the moment the books open does not move", async () => {
    const db = seed();
    const out = await run(db);
    expect(out.relabelled.map((l) => [l.companyId, l.before, l.after])).toEqual([
      ["mog", "2024-11-30T21:00:00.000Z", "2024-12-01T00:00:00.000Z"],
      ["ny", "2024-12-01T05:00:00.000Z", "2024-12-01T00:00:00.000Z"],
    ]);
    const stored = Object.fromEntries(
      db.all("booksSettings").map((b) => [b.id, b.booksStartDate ? (b.booksStartDate as Date).toISOString() : null]),
    );
    expect(stored).toEqual({
      "b-mog": "2024-12-01T00:00:00.000Z",
      "b-ny": "2024-12-01T00:00:00.000Z",
      "b-lbl": "2024-12-01T00:00:00.000Z",
      "b-odd": "2024-12-01T09:15:00.000Z",
      "b-none": null,
    });
    expect(booksStartInstant(new Date(stored["b-mog"]!), "Africa/Mogadishu").toISOString()).toBe("2024-11-30T21:00:00.000Z");
    expect(booksStartInstant(new Date(stored["b-ny"]!), "America/New_York").toISOString()).toBe("2024-12-01T05:00:00.000Z");
    expect(out.alreadyLabels).toBe(1);
    expect(out.unreadable.map((l) => l.companyId)).toEqual(["odd"]);
    expect(db.all("auditLog").map((a) => [a.action, a.entityId])).toEqual([
      ["BOOKS_START_DATE_RELABELLED", "b-mog"],
      ["BOOKS_START_DATE_RELABELLED", "b-ny"],
    ]);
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
