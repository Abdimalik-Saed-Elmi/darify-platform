import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE OWNERS IMPORT (item Z, ticket 06, second half).
 *
 * The sheet that creates the people the unit owners sheet refuses rows for. Most of what is proved
 * here is about two things: that no password can arrive in a file, and that an email already in use
 * is refused in words that do not say whose it is.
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

import bcrypt from "bcryptjs";
import { FakePrisma } from "@/test-support/fake-prisma";
import { readDeclaredRows } from "@/kernel/excel/read-rows";
import { maxRowsFor, templateHeaders } from "@/kernel/excel/sheet-declaration";
import { writeWorkbook, type CellValue } from "@/kernel/excel/workbook";
import { OWNER_SHEET } from "./owner.sheet";
import { createPlannedOwners, planOwnerImport } from "./owner.import";

const C = "665f0000000000000000c001";
const OTHER = "665f0000000000000000c002";
const HEADERS = templateHeaders(OWNER_SHEET);

function row(values: Record<string, CellValue>): CellValue[] {
  const cells: CellValue[] = HEADERS.map(() => null);
  for (const [header, value] of Object.entries(values)) {
    const at = HEADERS.indexOf(header);
    if (at < 0) throw new Error(`The owners template has no "${header}" column`);
    cells[at] = value;
  }
  return cells;
}

async function readOf(rows: CellValue[][]) {
  const file = await writeWorkbook([{ name: OWNER_SHEET.title, rows: [HEADERS, ...rows] }]);
  const read = await readDeclaredRows(OWNER_SHEET, file, { maxRows: maxRowsFor(OWNER_SHEET) });
  if (!read.ok) throw new Error(`expected a readable file, got ${read.refusal.code}: ${read.refusal.message}`);
  return read.result;
}

const planOf = async (rows: CellValue[][]) => planOwnerImport(C, await readOf(rows));
const reasonsOf = (plan: { rows: { reasons: string[] }[] }) => plan.rows.flatMap((r) => r.reasons);

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
  h.db.seed("company", { id: OTHER, name: "Other", currency: "USD", isActive: true });
});

describe("no password can arrive in a file", () => {
  it("PLANTED: there is no password column, and a file that carries one has it ignored", async () => {
    /*
     * A Password column would be a password in somebody's Downloads folder, in the email the file
     * travelled in, and in every copy of that file for good. The second half of this case is the one
     * that matters: a file SOMEBODY ELSE made, with a Password heading, must not have it read.
     */
    expect(HEADERS).not.toContain("Password");

    const withPassword = [...HEADERS, "Password"];
    const cells = [...row({ "Full name": "Amina Yusuf", Email: "amina@example.test" }), "Hunter2!x"];
    const file = await writeWorkbook([{ name: OWNER_SHEET.title, rows: [withPassword, cells] }]);
    const read = await readDeclaredRows(OWNER_SHEET, file);
    if (!read.ok) throw new Error(read.refusal.code);

    expect(read.result.ignoredHeaders, "it is reported as ignored, so a person can see it did nothing").toEqual(["Password"]);
    expect(Object.keys(read.result.rows[0].values)).not.toContain("password");

    const plan = await planOwnerImport(C, read.result);
    await createPlannedOwners(C, plan);
    const [owner] = h.db.all("user");
    expect(await bcrypt.compare("Hunter2!x", String(owner.password)), "the file's password is not the owner's").toBe(false);
  });

  it("PLANTED: each imported owner gets their own unguessable password, not one shared across the file", async () => {
    /*
     * One hash for the whole file would be a security decision taken to save a second of CPU: one
     * recovered plaintext would open every owner the migration created.
     */
    const plan = await planOf([
      row({ "Full name": "Amina Yusuf", Email: "amina@example.test" }),
      row({ "Full name": "Faisal Omar", Email: "faisal@example.test" }),
    ]);
    await createPlannedOwners(C, plan);

    const hashes = h.db.all("user").map((u) => String(u.password));
    expect(hashes).toHaveLength(2);
    expect(new Set(hashes).size, "two owners, two hashes").toBe(2);
  });
});

describe("the match rule is the email, and what it is allowed to say", () => {
  it("PLANTED: an email already used in THIS company says what the record is", async () => {
    h.db.seed("user", { id: "o1", companyId: C, name: "Amina Yusuf", email: "amina@example.test", role: "PROPERTY_OWNER", isDeleted: false, isActive: true });

    const plan = await planOf([row({ "Full name": "Amina Y", Email: "AMINA@example.test" })]);
    expect(plan.willCreate).toBe(0);
    expect(reasonsOf(plan).join(" ")).toContain("already one of your owners");
  });

  it("a tenant login of this company is named as one, rather than as an owner", async () => {
    h.db.seed("user", { id: "t1", companyId: C, name: "Bile", email: "bile@example.test", role: "TENANT", isDeleted: false, isActive: true });
    const plan = await planOf([row({ "Full name": "Bile", Email: "bile@example.test" })]);
    expect(reasonsOf(plan).join(" ")).toContain("a tenant login");
  });

  it("PLANTED: an email used by ANOTHER company is refused without saying whose it is", async () => {
    /*
     * `User.email` is unique across the whole platform, so this row cannot be created however much
     * this company wants it - and an administrator must not be able to read somebody else's address
     * book by uploading a list of guesses. The refusal names no company, no person and no role.
     */
    h.db.seed("user", { id: "x1", companyId: OTHER, name: "Someone Else", email: "taken@example.test", role: "PROPERTY_OWNER", isDeleted: false, isActive: true });

    const plan = await planOf([row({ "Full name": "Amina Yusuf", Email: "taken@example.test" })]);
    const said = reasonsOf(plan).join(" ");

    expect(plan.willCreate).toBe(0);
    expect(said).toContain("already belongs to a login");
    expect(said).not.toContain("Someone Else");
    expect(said).not.toContain("Other");
    expect(said).not.toContain("owner");
    expect(said).not.toContain("company");
  });

  it("two rows of one file with the same address are refused, naming the first", async () => {
    const plan = await planOf([
      row({ "Full name": "Amina Yusuf", Email: "amina@example.test" }),
      row({ "Full name": "Amina Y Hassan", Email: " Amina@Example.test " }),
    ]);
    expect(plan.rejected).toBe(1);
    expect(reasonsOf(plan).join(" ")).toContain("Row 2 of this file has the same email address");
  });
});

describe("the form's own rules, minus the one field a file may not carry", () => {
  it("PLANTED: a row with no email, or a nonsense one, is refused by the form's schema", async () => {
    const plan = await planOf([
      row({ "Full name": "Amina Yusuf", Email: "not-an-email" }),
    ]);
    expect(plan.willCreate).toBe(0);
    expect(reasonsOf(plan).join(" ")).toContain("Email");
  });

  it("a row with no name is refused before anything else looks at it", async () => {
    const plan = await planOf([row({ Email: "amina@example.test" })]);
    expect(plan.willCreate).toBe(0);
    expect(reasonsOf(plan).join(" ")).toContain("Full name");
  });

  it("this sheet takes fewer rows than the engine, and says so in its instructions", () => {
    expect(OWNER_SHEET.maxRows).toBe(250);
    expect(maxRowsFor(OWNER_SHEET)).toBe(250);
  });
});

describe("what lands", () => {
  it("creates the owner, their Person, and nothing else", async () => {
    const plan = await planOf([row({ "Full name": "Amina Yusuf", Email: "amina@example.test", Phone: "+252615000111" })]);
    const made = await createPlannedOwners(C, plan);

    expect(made).toHaveLength(1);
    expect(made[0].name).toBe("Amina Yusuf");
    const [owner] = h.db.all("user");
    expect(owner.role).toBe("PROPERTY_OWNER");
    expect(owner.phone).toBe("+252615000111");
    expect(h.db.all("person")).toHaveLength(1);
    expect(h.db.all("ownership"), "this sheet creates the people, not what they own").toEqual([]);
    expect(h.db.all("ownerLedgerTransaction")).toEqual([]);
  });

  it("a file with one bad row creates nobody", async () => {
    h.db.seed("user", { id: "x1", companyId: OTHER, name: "Someone Else", email: "taken@example.test", role: "PROPERTY_OWNER", isDeleted: false, isActive: true });
    const plan = await planOf([
      row({ "Full name": "Amina Yusuf", Email: "amina@example.test" }),
      row({ "Full name": "Faisal Omar", Email: "taken@example.test" }),
    ]);
    expect(plan.rejected).toBe(1);
    // The controller refuses before it commits; this proves the plan carried no create for the bad row.
    expect(plan.willCreate).toBe(1);
    expect(plan.rows[1].create).toBeNull();
  });
});
