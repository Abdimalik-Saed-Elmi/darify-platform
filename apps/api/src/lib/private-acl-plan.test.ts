import { describe, expect, it } from "vitest";
import { planAclChanges, summarisePlan, type AclRow } from "./private-acl-plan";

/** Brief 9 AC: the plan the (unrun) ACL-change script would follow. Invented rows only. */
const P = "https://spaces.invalid/test-bucket/";
const row = (id: string, type: string, url: string, visibility: string | null = null): AclRow => ({ id, companyId: "c1", type, url, visibility, unitId: "u1" });

const rows: AclRow[] = [
  row("t1", "TITLE_WITNESS", `${P}units/c1/identity_card/a-passport-x.jpg`),
  row("t2", "TITLE_SALE_DEED", `${P}private/units/c1/abc.pdf`, "PRIVATE"),
  row("t3", "TITLE_ELDERS_APPROVAL", "fallback://abc-elders.pdf"),
  row("t4", "TITLE_TAX_RECEIPT", "https://other.invalid/elsewhere/x.pdf"),
  row("pm1", "UNIT_DOCUMENT", `${P}units/c1/other/b-id-scan.jpg`), // a PM doc attached as evidence before the fix
  row("pm2", "UNIT_COVER", `${P}units/c1/logo/c-front.jpg`),
  row("s1", "SALES_SALE_AGREEMENT", `${P}units/c1/other/d-agreement.pdf`),
  row("lg", "LOGO", `${P}companies/c1/logo/e-logo.png`),
  row("sh1", "TITLE_MUNICIPAL_APPROVAL", `${P}units/c1/other/f-shared.pdf`),
  row("sh2", "UNIT_DOCUMENT", `${P}units/c1/other/f-shared.pdf`),
];

describe("planAclChanges (brief 9 AC)", () => {
  it("title scope: TITLE_* and evidence-linked Documents; skips private, fallback, foreign-bucket and shared-with-out-of-scope rows", () => {
    const plan = planAclChanges(rows, { scope: "title", evidenceDocumentIds: new Set(["pm1"]), bucketUrlPrefix: P, rekey: true });
    const by = Object.fromEntries(plan.map((a) => [a.id, a]));
    expect(Object.keys(by).sort()).toEqual(["pm1", "sh1", "t1", "t2", "t3", "t4"]);
    expect(by.t1).toMatchObject({ action: "make-private", rekey: true });
    expect(by.pm1).toMatchObject({ action: "make-private", rekey: true });
    expect(by.t2).toMatchObject({ action: "skip", reason: "already private" });
    expect(by.t3.reason).toMatch(/fallback/);
    expect(by.t4.reason).toMatch(/outside the configured bucket/);
    expect(by.sh1.action).toBe("skip");
    expect(by.sh1.reason).toMatch(/shared with an out-of-scope Document \(sh2\)/);
  });

  it("sales scope adds SALES_*; the all-but-public-types scope keeps logos out", () => {
    const sales = planAclChanges(rows, { scope: "sales", bucketUrlPrefix: P, rekey: false });
    expect(sales.find((a) => a.id === "s1")).toMatchObject({ action: "make-private", rekey: false });
    const all = planAclChanges(rows, { scope: "all-but-public-types", bucketUrlPrefix: P, rekey: true });
    expect(all.some((a) => a.id === "lg")).toBe(false);
    // both rows sharing an object are in scope now: ACL-only, never re-keyed twice
    expect(all.find((a) => a.id === "sh1")).toMatchObject({ action: "make-private", rekey: false });
    expect(summarisePlan(all)).toMatchObject({ makePrivate: 6, skipped: 3 });
  });
});
