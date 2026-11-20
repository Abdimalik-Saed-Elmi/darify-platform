import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE UNIT OWNERS IMPORT (item Z, ticket 06).
 *
 * The sheet that gives a unit an owner, and the first one whose refusals matter more than its
 * creations: `openOwnership` ends the ownership it finds, closes its Management Mandate and freezes
 * the fee terms on it (ADR-025). So most of what is proved here is what the file WILL NOT do.
 *
 * The ticket was written against a building-owner record that does not exist on this branch
 * (`PmBuildingOwner`, item R). What exists is Ownership, per UNIT, with the same half-open interval
 * - and these cases are against that.
 */
const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get: (_t, p) => {
        const client = h.db.asGlobalClient as unknown as Record<string | symbol, unknown>;
        const value = client[p];
        if (p === "$transaction" && typeof value === "function") {
          return (...args: unknown[]) => (value as (...a: unknown[]) => unknown).apply(client, args);
        }
        return value;
      },
    },
  ),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { readDeclaredRows } from "@/kernel/excel/read-rows";
import { templateHeaders } from "@/kernel/excel/sheet-declaration";
import { writeWorkbook, type CellValue } from "@/kernel/excel/workbook";
import { unitAssignmentUpsertSchema } from "@/validation/admin/owner/OwnerFinanceValidation";
import { OWNERSHIP_SHEET } from "./ownership.sheet";
import { createPlannedOwnerships, planOwnershipImport, UnitOwnerTakenError } from "./ownership.import";

const C = "665f0000000000000000c001";
const OTHER = "665f0000000000000000c002";
const HEADERS = templateHeaders(OWNERSHIP_SHEET);

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

function row(values: Record<string, CellValue>): CellValue[] {
  const cells: CellValue[] = HEADERS.map(() => null);
  for (const [header, value] of Object.entries(values)) {
    const at = HEADERS.indexOf(header);
    if (at < 0) throw new Error(`The unit owners template has no "${header}" column`);
    cells[at] = value;
  }
  return cells;
}

async function readOf(rows: CellValue[][]) {
  const file = await writeWorkbook([{ name: OWNERSHIP_SHEET.title, rows: [HEADERS, ...rows] }]);
  const read = await readDeclaredRows(OWNERSHIP_SHEET, file);
  if (!read.ok) throw new Error(`expected a readable file, got ${read.refusal.code}: ${read.refusal.message}`);
  return read.result;
}

const planOf = async (rows: CellValue[][]) => planOwnershipImport(C, await readOf(rows));

const reasonsOf = (plan: { rows: { reasons: string[] }[] }) => plan.rows.flatMap((r) => r.reasons);

const seedOwner = (id: string, email: string, name: string, companyId = C) =>
  h.db.seed("user", { id, companyId, name, email, phone: "+252615000111", role: "PROPERTY_OWNER", isDeleted: false, isActive: true });

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
  h.db.seed("company", { id: OTHER, name: "Other", currency: "USD", isActive: true });
  h.db.seed("building", { id: "b1", companyId: C, name: "Baraka Apartments", floors: 4, isDeleted: false, isActive: true, amenities: [] });
  h.db.seed("building", { id: "b2", companyId: C, name: "Villa Somalia", floors: 2, isDeleted: false, isActive: true, amenities: [] });
  h.db.seed("unit", { id: "u1", companyId: C, buildingId: "b1", unitNumber: "A-101", floorNumber: 1, isDeleted: false });
  h.db.seed("unit", { id: "u2", companyId: C, buildingId: "b1", unitNumber: "A-102", floorNumber: 1, isDeleted: false });
  h.db.seed("unit", { id: "u3", companyId: C, buildingId: "b2", unitNumber: "V-1", floorNumber: 1, isDeleted: false });
  seedOwner("o1", "amina@example.test", "Amina Yusuf");
});

describe("a row nobody filled in", () => {
  it("PLANTED: is left alone - neither created nor counted as a rejection", async () => {
    /*
     * THE CASE THE WHOLE SHEET TURNS ON. The export lists every unit so somebody can fill in the
     * ones they know; under the owner's whole-file ruling, rejecting the untouched rows would mean
     * the file only works if they first delete two hundred lines by hand.
     */
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "amina@example.test", "Owned since": day("2019-04-03") }),
      row({ Building: "Baraka Apartments", "Unit number": "A-102" }),
      row({ Building: "Villa Somalia", "Unit number": "V-1" }),
    ]);

    expect(plan.willCreate).toBe(1);
    expect(plan.rejected).toBe(0);
    expect(plan.rows.map((r) => r.create !== null)).toEqual([true, false, false]);
    expect(reasonsOf(plan)).toEqual([]);
  });

  it("is not validated either, so a typo in a row nobody touched cannot stop the file", async () => {
    // Nothing is created from it, so nothing about it can be wrong.
    const plan = await planOf([row({ Building: "No Such Block", "Unit number": "Z-999" })]);
    expect(reasonsOf(plan)).toEqual([]);
    expect(plan.willCreate).toBe(0);
  });

  it("but half-filled is a mistake, not an instruction", async () => {
    const onlyDate = await planOf([row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owned since": day("2019-04-03") })]);
    expect(reasonsOf(onlyDate).join(" ")).toContain("Owner email");
    expect(onlyDate.willCreate).toBe(0);

    const onlyOwner = await planOf([row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "amina@example.test" })]);
    expect(reasonsOf(onlyOwner).join(" ")).toContain("which rent periods");
    expect(onlyOwner.willCreate).toBe(0);
  });
});

describe("the owner has to be on the system already", () => {
  it("PLANTED: an email nobody has is refused, and says a file cannot create a login", async () => {
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "nobody@example.test", "Owned since": day("2020-01-01") }),
    ]);
    expect(plan.willCreate).toBe(0);
    expect(reasonsOf(plan).join(" ")).toContain("cannot create a login");
  });

  it("a near miss offers the owner they meant, rather than sending them hunting", async () => {
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "amina@example.tes", "Owned since": day("2020-01-01") }),
    ]);
    expect(reasonsOf(plan).join(" ")).toContain('Did you mean "amina@example.test"');
  });

  it("the email is matched case-insensitively, as a person types it", async () => {
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": " AMINA@Example.Test ", "Owned since": day("2020-01-01") }),
    ]);
    expect(reasonsOf(plan)).toEqual([]);
    expect(plan.willCreate).toBe(1);
  });

  it("PLANTED: a login with another role in the company says so, and the file does not change what they sign in as", async () => {
    /*
     * "There is no owner with that email" would send somebody hunting for a record that is in front
     * of them. Promoting the login instead would change what a person can see and do, by spreadsheet.
     */
    h.db.seed("user", { id: "t1", companyId: C, name: "Bile", email: "bile@example.test", role: "TENANT", isDeleted: false, isActive: true });
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "bile@example.test", "Owned since": day("2020-01-01") }),
    ]);

    const said = reasonsOf(plan).join(" ");
    expect(said).toContain("a tenant login in your company");
    expect(said).toContain("will not change what somebody signs in as");
    expect(h.db.all("ownership")).toHaveLength(0);
  });

  it("PLANTED: an owner of ANOTHER company reads as not found, and the reason names no other company", async () => {
    /*
     * User.email is unique across every company, so this is the one place the engine could leak
     * whose email is already taken somewhere else. The lookup is company-scoped, and this proves the
     * words are too.
     */
    seedOwner("o9", "elsewhere@example.test", "Someone Else", OTHER);
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "elsewhere@example.test", "Owned since": day("2020-01-01") }),
    ]);

    const said = reasonsOf(plan).join(" ");
    expect(said).toContain("cannot create a login");
    expect(said).not.toContain("Other");
    expect(said).not.toContain("Someone Else");
    expect(said).not.toContain("another company");
  });
});

describe("it never changes who owns a unit", () => {
  it("PLANTED: a unit that already has an owner is refused, and the recorded owner is NAMED", async () => {
    /*
     * The money case. Left to itself, openOwnership would end Amina's ownership on this row's date,
     * close her Mandate and freeze the fee terms on it. The form will not do that without
     * `confirmReassign`; a file has no box to tick.
     *
     * The reason names the RECORDED owner rather than echoing the typed email - the lesson from the
     * units sheet, where "there is already a unit a-101" told the reader nothing they had not typed.
     */
    seedOwner("o2", "faisal@example.test", "Faisal Omar");
    h.db.seed("ownership", { id: "own1", companyId: C, unitId: "u1", ownerId: "o1", ownerShare: 10_000, startDate: day("2018-01-01"), endDate: null, isActive: true, isDeleted: false });

    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "faisal@example.test", "Owned since": day("2020-01-01") }),
    ]);

    expect(plan.willCreate).toBe(0);
    const said = reasonsOf(plan).join(" ");
    expect(said).toContain("Amina Yusuf");
    expect(said).toContain("2018-01-01");
    expect(said).not.toContain("faisal@example.test");
  });

  it("PLANTED: an earlier owner whose time reaches past the date is refused, with the clash named", async () => {
    /*
     * Two ownerships may not cover one day. The intervals are half-open, [start, end) - the shape
     * transferOwnership writes and ADR-046 attribution reads - so a new owner from the very day the
     * last one ended is fine, and a day earlier is not.
     */
    h.db.seed("ownership", { id: "own0", companyId: C, unitId: "u1", ownerId: "o1", ownerShare: 10_000, startDate: day("2015-01-01"), endDate: day("2020-06-01"), isActive: false, isDeleted: false });
    seedOwner("o2", "faisal@example.test", "Faisal Omar");

    const clashes = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "faisal@example.test", "Owned since": day("2020-05-31") }),
    ]);
    expect(clashes.willCreate).toBe(0);
    expect(reasonsOf(clashes).join(" ")).toContain("2020-06-01");

    const meets = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "faisal@example.test", "Owned since": day("2020-06-01") }),
    ]);
    expect(reasonsOf(meets), "the day one ownership ends is the first day of the next").toEqual([]);
    expect(meets.willCreate).toBe(1);
  });

  it("a soft-deleted ownership is history that does not block, as a deletion should not", async () => {
    h.db.seed("ownership", { id: "own0", companyId: C, unitId: "u1", ownerId: "o1", ownerShare: 10_000, startDate: day("2015-01-01"), endDate: null, isActive: false, isDeleted: true });
    seedOwner("o2", "faisal@example.test", "Faisal Omar");

    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "faisal@example.test", "Owned since": day("2020-01-01") }),
    ]);
    expect(reasonsOf(plan)).toEqual([]);
    expect(plan.willCreate).toBe(1);
  });
});

describe("the unit, the date, and the file itself", () => {
  it("a unit number is resolved inside the building the row names, not across the company", async () => {
    // "V-1" is a real unit of Villa Somalia. In Baraka Apartments it is not a unit at all.
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "V-1", "Owner email": "amina@example.test", "Owned since": day("2020-01-01") }),
    ]);
    expect(plan.willCreate).toBe(0);
    expect(reasonsOf(plan).join(" ")).toContain("There is no unit in Baraka Apartments called \"V-1\"");
  });

  it("a building nobody has is a row reason naming near matches, never a silent null", async () => {
    const plan = await planOf([
      row({ Building: "Barakah Apartments", "Unit number": "A-101", "Owner email": "amina@example.test", "Owned since": day("2020-01-01") }),
    ]);
    expect(reasonsOf(plan).join(" ")).toContain('Did you mean "Baraka Apartments"');
  });

  it("PLANTED: a date in the future is refused", async () => {
    const next = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000);
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "amina@example.test", "Owned since": next }),
    ]);
    expect(plan.willCreate).toBe(0);
    expect(reasonsOf(plan).join(" ")).toContain("has not happened yet");
  });

  it("PLANTED: two rows for the same unit are refused, naming the first of them", async () => {
    seedOwner("o2", "faisal@example.test", "Faisal Omar");
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "amina@example.test", "Owned since": day("2020-01-01") }),
      // Spacing and case only: `normaliseName` folds those and deliberately does NOT fold the
      // hyphen, because "A-101" and "A 101" are two different doors.
      row({ Building: "Baraka Apartments", "Unit number": " a-101 ", "Owner email": "faisal@example.test", "Owned since": day("2021-01-01") }),
    ]);

    /*
     * The reason lands on the SECOND row, so the first still reads as creatable - and it does not
     * matter, because one row that cannot be used stops the whole file. The units sheet counts the
     * same way.
     */
    expect(plan.rejected).toBe(1);
    expect(reasonsOf(plan).join(" ")).toContain("Row 2 of this file is the same unit");
  });

  it("one owner may hold several units in one file - that is the common case", async () => {
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "amina@example.test", "Owned since": day("2020-01-01") }),
      row({ Building: "Baraka Apartments", "Unit number": "A-102", "Owner email": "amina@example.test", "Owned since": day("2020-01-01") }),
      row({ Building: "Villa Somalia", "Unit number": "V-1", "Owner email": "amina@example.test", "Owned since": day("2020-01-01") }),
    ]);
    expect(reasonsOf(plan)).toEqual([]);
    expect(plan.willCreate).toBe(3);
  });

  it("PLANTED: the form's own schema judges every row it would create", async () => {
    /*
     * The hole the tenants sheet had: nothing depended on the form's schema being consulted at all,
     * so it could be switched off and every case still passed. It is the assignment form's schema,
     * asked the question the form is asked - this owner, from this date.
     */
    const spy = vi.spyOn(unitAssignmentUpsertSchema, "safeParse");
    try {
      const plan = await planOf([
        row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "amina@example.test", "Owned since": day("2020-01-01") }),
        row({ Building: "Baraka Apartments", "Unit number": "A-102", "Owner email": "amina@example.test", "Owned since": day("2020-01-01") }),
      ]);
      expect(plan.willCreate).toBe(2);
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("what lands", () => {
  it("records the whole unit, from the day the file names", async () => {
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "amina@example.test", "Owned since": day("2019-04-03") }),
    ]);
    const made = await createPlannedOwnerships(C, plan);

    expect(made).toHaveLength(1);
    expect(made[0].name).toBe("A-101 - amina@example.test");
    const [own] = h.db.all("ownership");
    expect(own.unitId).toBe("u1");
    expect(own.ownerId).toBe("o1");
    expect(own.companyId).toBe(C);
    expect(own.isActive).toBe(true);
    expect((own.startDate as Date).toISOString().slice(0, 10)).toBe("2019-04-03");
    expect(own.endDate ?? null, "an import never ends an ownership").toBeNull();
    expect(own.ownerShare, "whole ownership: ADR-042's 10000 basis points").toBe(10_000);
  });

  it("PLANTED: no fee terms and no money row are written with an owner", async () => {
    /*
     * A Mandate opened for an imported owner carries the terms the unit already had, or none
     * (ADR-025). What this file must never do is INVENT a service fee - the cut taken out of rent
     * collected - on the way past.
     */
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "amina@example.test", "Owned since": day("2019-04-03") }),
    ]);
    await createPlannedOwnerships(C, plan);

    expect(h.db.all("unitFeeSettings"), "fee terms are money and are not the import's to write").toEqual([]);
    expect(h.db.all("ownerLedgerTransaction")).toEqual([]);
    expect(h.db.all("financialPayment")).toEqual([]);
  });

  it("a file where every row was refused writes nothing at all", async () => {
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "nobody@example.test", "Owned since": day("2020-01-01") }),
    ]);
    expect(await createPlannedOwnerships(C, plan)).toEqual([]);
    expect(h.db.all("ownership")).toEqual([]);
  });
});

describe("what the review of 20 November found", () => {
  /**
   * Four defects and two false comments came out of two independent reviews of the first commit.
   * These are the cases that were missing when each of them was written: a guard with no case is a
   * claim, and three of these four would have passed a planted break.
   */

  it("PLANTED: an ownership recorded between the plan and the commit is NOT ended by the file", async () => {
    /*
     * Create-only was a read taken BEFORE the transaction. `openOwnership` ends every active
     * Ownership of the unit at this row's start date and closes its Management Mandate with it
     * (ADR-025) - so a clerk pressing Assign while a file was being checked, or the same file
     * uploaded twice at once, would have had their ownership ended by an import that had already
     * decided there was nobody there. Milliseconds wide, and a change of owner with money behind it.
     */
    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "amina@example.test", "Owned since": day("2019-04-03") }),
    ]);
    expect(plan.willCreate, "the plan saw an empty unit, which is the whole point of the case").toBe(1);

    seedOwner("o2", "faisal@example.test", "Faisal Omar");
    h.db.seed("ownership", { id: "own9", companyId: C, unitId: "u1", ownerId: "o2", ownerShare: 10_000, startDate: day("2020-01-01"), endDate: null, isActive: true, isDeleted: false });

    await expect(createPlannedOwnerships(C, plan)).rejects.toThrow(UnitOwnerTakenError);

    const all = h.db.all("ownership");
    expect(all, "nothing was added").toHaveLength(1);
    expect(all[0].isActive, "and the ownership that appeared was not ended").toBe(true);
    expect(all[0].endDate ?? null).toBeNull();
  });

  it("PLANTED: a jointly owned unit names BOTH owners, not whichever row was read last", async () => {
    // The refusal was keyed on the unit in a Map, so it kept one of two owners and named one.
    seedOwner("o2", "faisal@example.test", "Faisal Omar");
    seedOwner("o3", "hodan@example.test", "Hodan Ali");
    h.db.seed("ownership", { id: "j1", companyId: C, unitId: "u1", ownerId: "o1", ownerShare: 6_000, startDate: day("2019-01-01"), endDate: null, isActive: true, isDeleted: false });
    h.db.seed("ownership", { id: "j2", companyId: C, unitId: "u1", ownerId: "o2", ownerShare: 4_000, startDate: day("2019-01-01"), endDate: null, isActive: true, isDeleted: false });

    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "hodan@example.test", "Owned since": day("2021-01-01") }),
    ]);

    const said = reasonsOf(plan).join(" ");
    expect(said).toContain("Amina Yusuf");
    expect(said).toContain("Faisal Omar");
  });

  it("PLANTED: an owner recorded LATER gets advice they can act on, not 'use a later date'", async () => {
    /*
     * The clash test was three OR'd conditions sharing one message, and the message described only
     * one of them. Told that an owner exists from a date AFTER theirs, somebody was advised to "use
     * a date on or after the day that ownership ended" - which is the opposite of what they need,
     * because this file cannot set an end date at all.
     */
    h.db.seed("ownership", { id: "later", companyId: C, unitId: "u1", ownerId: "o1", ownerShare: 10_000, startDate: day("2022-01-01"), endDate: null, isActive: false, isDeleted: false });
    seedOwner("o2", "faisal@example.test", "Faisal Omar");

    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "faisal@example.test", "Owned since": day("2020-01-01") }),
    ]);

    const said = reasonsOf(plan).join(" ");
    expect(plan.willCreate).toBe(0);
    expect(said).toContain("has an owner recorded from 2022-01-01");
    expect(said).toContain("the day it ended can be set");
    expect(said, "the wrong advice is gone").not.toContain("on or after the day that ownership ended");
  });

  it("PLANTED: a period of no length at all is not a clash, because it covers no day", async () => {
    /*
     * `openOwnership` writes `endDate: startDate` when it closes an ownership on the day it began,
     * so [s, s) records exist. The old check flagged one starting after this row's date as a clash;
     * a half-open interval of no length covers nothing and cannot clash with anything.
     */
    h.db.seed("ownership", { id: "empty", companyId: C, unitId: "u1", ownerId: "o1", ownerShare: 10_000, startDate: day("2022-01-01"), endDate: day("2022-01-01"), isActive: false, isDeleted: false });
    seedOwner("o2", "faisal@example.test", "Faisal Omar");

    const plan = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "faisal@example.test", "Owned since": day("2020-01-01") }),
    ]);
    expect(reasonsOf(plan)).toEqual([]);
    expect(plan.willCreate).toBe(1);
  });

  it("a left-alone row DOES keep what the reader said about it, and the whole file stops", async () => {
    /*
     * The comment claimed a row nobody filled in collected no reasons at all. It keeps the reader's,
     * and it has to: a cell the reader could not read is not a cell somebody left blank. The case
     * that matters is a broken formula in the Owner email column - exactly the row a person believes
     * they filled in - and silently skipping that is the one failure this sheet cannot afford.
     */
    const broken = await planOf([
      row({ Building: "Baraka Apartments", "Unit number": "A-101", "Owner email": "#REF!" }),
    ]);
    expect(broken.rejected, "not skipped in silence").toBe(1);
    expect(reasonsOf(broken).join(" ")).toContain("#REF!");

    const noUnit = await planOf([row({ Building: "Baraka Apartments" })]);
    expect(noUnit.rejected, "a row missing a required cell is the reader's refusal, not ours").toBe(1);
    expect(reasonsOf(noUnit).join(" ")).toContain("Unit number");
  });
});
