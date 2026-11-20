import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * THE TENANTS IMPORT (item Z, ticket 05).
 *
 * This is the one item Z was really about: the import it replaces reads the file in the browser,
 * validates it there and commits whatever rows happened to work. So the cases below are mostly about
 * the three things that are now different - the server reads the file, the form's own schema judges
 * every row, and nothing lands unless every row can.
 *
 * And the match rule the ticket asked to be decided, which is the only one in the engine with two
 * halves: a phone when there is one, and "indistinguishable from an existing record" when there is
 * not.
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
import { tenantCreateSchema } from "@/validation/admin/tenant/TenantValidation";
import { TENANT_SHEET } from "./tenant.sheet";
import { createPlannedTenants, phoneKey, planTenantImport } from "./tenant.import";

const C = "665f0000000000000000c001";
const OTHER = "665f0000000000000000c002";
const HEADERS = templateHeaders(TENANT_SHEET);

function row(values: Record<string, CellValue>, headers: string[] = HEADERS): CellValue[] {
  const cells: CellValue[] = headers.map(() => null);
  for (const [header, value] of Object.entries(values)) {
    const at = headers.indexOf(header);
    if (at < 0) throw new Error(`The tenants template has no "${header}" column`);
    cells[at] = value;
  }
  return cells;
}

async function readOf(rows: CellValue[][], headers: string[] = HEADERS) {
  const file = await writeWorkbook([{ name: TENANT_SHEET.title, rows: [headers, ...rows] }]);
  const read = await readDeclaredRows(TENANT_SHEET, file);
  if (!read.ok) throw new Error(`expected a readable file, got ${read.refusal.code}: ${read.refusal.message}`);
  return read.result;
}

const planOf = async (rows: CellValue[][], headers?: string[]) =>
  planTenantImport(C, await readOf(rows, headers));

const seedTenant = (fields: Record<string, unknown>) =>
  h.db.seed("tenant", { companyId: C, isDeleted: false, isActive: true, ...fields });

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
  h.db.seed("company", { id: OTHER, name: "Other", currency: "USD", isActive: true });
});

describe("the file a person actually brings", () => {
  it("PLANTED: the old dialog's headings still work, so a file that imported last month still imports", async () => {
    /*
     * The import being replaced kept its aliases in a React component. People have been uploading
     * files against those headings for months, and a new engine that rejected them would be a
     * regression dressed as progress. `id_number` is in there because that dialog folded underscores.
     */
    const theirHeaders = ["Full Name", "phone", "e-mail", "id_number", "DOB", "ref 1 name", "remarks"];
    const plan = await planOf(
      [row(
        {
          "Full Name": "Ahmed Yusuf",
          phone: "+252615000000",
          "e-mail": "ahmed@example.test",
          id_number: "A1234567",
          DOB: "1990-04-03",
          "ref 1 name": "Fadumo",
          remarks: "Pays on time",
        },
        theirHeaders,
      )],
      theirHeaders,
    );

    expect(plan.rejected).toBe(0);
    const made = plan.rows[0].create!;
    expect(made.displayName).toBe("Ahmed Yusuf");
    expect(made.contactPhone).toBe("+252615000000");
    expect(made.contactEmail).toBe("ahmed@example.test");
    expect(made.nationalId, "the dialog's id_number lands in National ID").toBe("A1234567");
    expect(made.dateOfBirth?.toISOString().slice(0, 10)).toBe("1990-04-03");
    expect(made.emergencyContactName).toBe("Fadumo");
    expect(made.notes).toBe("Pays on time");
  });

  it("a row with a name and nothing else is fine, because that is the file people have", async () => {
    const plan = await planOf([row({ "Full name": "Ahmed Yusuf" })]);
    expect(plan.rejected).toBe(0);
    expect(plan.rows[0].create?.displayName).toBe("Ahmed Yusuf");
  });

  it("a row with no name is refused, because nothing could be shown on a screen", async () => {
    const plan = await planOf([row({ Phone: "+252615000000" })]);
    expect(plan.rejected).toBe(1);
    expect(plan.rows[0].reasons[0]).toMatch(/^Full name is required/);
  });

  it("PLANTED: every row is judged by the FORM's schema, even where nothing differs today", async () => {
    /*
     * This case exists because a plant proved it was missing. Stubbing `tenantCreateSchema` out of
     * the plan changed NOTHING that any other test could see: for tenants, every rule the schema
     * enforces today is also enforced by the reader - the name is a required column, the date is a
     * date column - so the import looked identical with the form's schema removed.
     *
     * That is precisely when the claim needs holding down. The point of parsing every row with the
     * form's own schema is not today's rules, it is that a rule added to the FORM tomorrow is added
     * to the import in the same breath, with no second list to remember. The tenant import being
     * replaced is what happens otherwise: it has been drifting from `createTenant` for as long as it
     * has existed. So the call itself is asserted, which is the honest tool when the behaviours
     * genuinely agree.
     */
    const parse = vi.spyOn(tenantCreateSchema, "safeParse");
    try {
      await planOf([row({ "Full name": "Ahmed Yusuf" }), row({ "Full name": "Fadumo Ali" })]);
      expect(parse, "one parse per row, by the form's own schema").toHaveBeenCalledTimes(2);
    } finally {
      parse.mockRestore();
    }
  });

  it("a date of birth typed ambiguously is refused rather than guessed", async () => {
    const plan = await planOf([row({ "Full name": "Ahmed Yusuf", "Date of birth": "03/04/1990" })]);
    expect(plan.rejected).toBe(1);
    expect(plan.rows[0].reasons[0]).toMatch(/Date of birth should be a date/);
  });
});

describe("the match rule, part one: a phone number", () => {
  it("PLANTED: a number somebody already has is rejected, naming who has it", async () => {
    seedTenant({ id: "t1", displayName: "Ahmed Yusuf", contactPhone: "+252 61 500 0000" });

    const plan = await planOf([row({ "Full name": "Ahmed Y Hassan", Phone: "252615000000" })]);

    expect(plan.rejected, "digits only, so the two formats are one number").toBe(1);
    expect(plan.rows[0].reasons[0]).toMatch(/Ahmed Yusuf already has the phone number 252615000000/);
    expect(plan.rows[0].reasons[0]).toMatch(/nothing about that tenant was changed/);
  });

  it("another company's tenant with that number is not a clash", async () => {
    h.db.seed("tenant", {
      id: "t9",
      companyId: OTHER,
      displayName: "Theirs",
      contactPhone: "+252615000000",
      isDeleted: false,
      isActive: true,
    });
    const plan = await planOf([row({ "Full name": "Ahmed Yusuf", Phone: "+252615000000" })]);
    expect(plan.rejected).toBe(0);
  });

  it("two rows of one file with one number are caught, naming the other row", async () => {
    const plan = await planOf([
      row({ "Full name": "Ahmed Yusuf", Phone: "+252615000000" }),
      row({ "Full name": "Fadumo Ali", Phone: "+252615000001" }),
      row({ "Full name": "Ahmed Y", Phone: "0252615000000".replace("0", "+") }),
    ]);
    expect(plan.rejected).toBe(1);
    expect(plan.rows[2].reasons[0]).toMatch(/Row 2 of this file has the same phone number/);
  });

  it("PLANTED: a local number and an international one are NOT matched, and that is the safe error", async () => {
    /*
     * A person would read 0615000000 and +252615000000 as one number. This does not, and the reason
     * is the whole-file rule: a FALSE match rejects the entire upload with a reason its owner cannot
     * act on, while a missed duplicate is one person to merge afterwards. The error directions are
     * not equal, so the comparison stays literal.
     */
    seedTenant({ id: "t1", displayName: "Ahmed Yusuf", contactPhone: "+252615000000" });
    const plan = await planOf([row({ "Full name": "Ahmed Yusuf", Phone: "0615000000" })]);
    expect(plan.rejected).toBe(0);
  });

  it("the phone comparison is digits only", () => {
    expect(phoneKey("+252 61 500 0000")).toBe("252615000000");
    expect(phoneKey("(061) 500-0000")).toBe("0615000000");
    expect(phoneKey("")).toBe("");
  });
});

describe("the match rule, part two: a row with no phone at all", () => {
  it("PLANTED: it clashes only with a record it cannot be told apart from", async () => {
    /*
     * The decision this ticket asked for. An existing tenant with the same name AND no phone is
     * indistinguishable from this row, so the row is refused. The reason says what to do about it.
     */
    seedTenant({ id: "t1", displayName: "Ahmed Yusuf", contactPhone: null });

    const plan = await planOf([row({ "Full name": "ahmed   YUSUF" })]);
    expect(plan.rejected).toBe(1);
    expect(plan.rows[0].reasons[0]).toMatch(/already a tenant called Ahmed Yusuf with no phone number/);
    expect(plan.rows[0].reasons[0]).toMatch(/Add a phone number to this row if they are a different person/);
  });

  it("PLANTED: two real people who share a name are NOT refused when one has a phone", async () => {
    /*
     * The failure the two-part rule exists to avoid. Matching a phoneless row on name alone would
     * refuse a second Ahmed Yusuf outright, and in Somalia that is an everyday name.
     */
    seedTenant({ id: "t1", displayName: "Ahmed Yusuf", contactPhone: "+252615000000" });

    const plan = await planOf([row({ "Full name": "Ahmed Yusuf" })]);
    expect(plan.rejected, "the one on file is distinguishable: he has a number").toBe(0);
  });

  it("two phoneless rows of one file with one name are caught", async () => {
    const plan = await planOf([row({ "Full name": "Ahmed Yusuf" }), row({ "Full name": "Ahmed Yusuf" })]);
    expect(plan.rejected).toBe(1);
    expect(plan.rows[1].reasons[0]).toMatch(/Row 2 of this file has the same name and no phone number either/);
  });

  it("two rows with one name but different phones are two people", async () => {
    const plan = await planOf([
      row({ "Full name": "Ahmed Yusuf", Phone: "+252615000000" }),
      row({ "Full name": "Ahmed Yusuf", Phone: "+252615000001" }),
    ]);
    expect(plan.rejected).toBe(0);
    expect(plan.willCreate).toBe(2);
  });
});

describe("committing a plan", () => {
  it("creates each tenant with its Person, which is what the loop it replaces could forget", async () => {
    const plan = await planOf([
      row({ "Full name": "Ahmed Yusuf", Phone: "+252615000000" }),
      row({ "Full name": "Fadumo Ali" }),
    ]);

    const made = await createPlannedTenants(C, plan);

    expect(made.map((m) => m.name)).toEqual(["Ahmed Yusuf", "Fadumo Ali"]);
    expect(made.map((m) => m.rowNumber)).toEqual([2, 3]);
    expect(await h.db.asGlobalClient.tenant.count({ where: { companyId: C } })).toBe(2);
    expect(
      await h.db.asGlobalClient.person.count({ where: { companyId: C } }),
      "every Tenant is a Person (ADR-026), created with it",
    ).toBe(2);
  });

  it("PLANTED: a row with a reason is never created, even if a caller commits the plan anyway", async () => {
    seedTenant({ id: "t1", displayName: "Ahmed Yusuf", contactPhone: "+252615000000" });
    const plan = await planOf([
      row({ "Full name": "Ahmed Yusuf", Phone: "+252615000000" }),
      row({ "Full name": "Fadumo Ali" }),
    ]);

    const made = await createPlannedTenants(C, plan);
    expect(made.map((m) => m.name)).toEqual(["Fadumo Ali"]);
  });
});
