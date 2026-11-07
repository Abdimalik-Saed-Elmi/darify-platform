import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Response } from "express";

/**
 * S1 (docs/findings/EXISTING-DEFECTS.md): POST /admin/automation/run/:jobName
 * must act only on the calling ADMIN's own Company. A `?companyId=` from the
 * request must not pick another Company, and so must not let that Company's
 * schedule gates be skipped (a manual "Run now" skips the day/hour gates, by
 * design, for the caller's own Company only).
 */

const holder = vi.hoisted(() => ({ db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> } }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));

const generated = vi.hoisted(() => [] as string[]);
vi.mock("@/services/financial/auto-invoice.service", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/services/financial/auto-invoice.service")>();
  return {
    ...real,
    autoGenerateInvoicesForCompany: vi.fn(async (companyId: string) => {
      generated.push(companyId);
      return { createdCount: companyId === "company-b" ? 5 : 1 };
    }),
  };
});

import { FakePrisma } from "@/test-support/fake-prisma";
import type { AuthRequest } from "@/middlewares/auth";
import { listAutomationJobs, runAutomationJob } from "./AutomationController";
import { executeJob, runJobNowForCompany } from "@/services/jobs/runner";

const A = "company-a";
const B = "company-b";
// The 6th at 10:00 UTC: neither Company is inside its scheduled window (1st at 02:00).
const NOW = new Date("2026-11-06T10:00:00Z");

function setup() {
  const db = new FakePrisma();
  holder.db = db as unknown as typeof holder.db;
  for (const id of [A, B]) {
    db.seed("company", { id, isDeleted: false, isActive: true, timezone: "UTC" });
    db.seed("companySettings", {
      companyId: id,
      automationEnabled: true,
      autoInvoiceEnabled: true,
      autoInvoiceDayOfMonth: 1,
      autoInvoiceHour: 2,
      autoInvoiceLastRunAt: null,
    });
  }
  return db;
}

function call(
  user: { companyId?: string },
  query: Record<string, string> = {},
  jobName = "auto-generate-invoices",
) {
  const req = {
    params: { jobName },
    query,
    user: { id: "u1", email: "a@x", name: "Admin", role: "ADMIN", ...user },
  } as unknown as AuthRequest;
  const out: { status?: number; body?: any } = {};
  const res = {
    status(code: number) {
      out.status = code;
      return this;
    },
    json(body: unknown) {
      out.body = body;
      return this;
    },
  } as unknown as Response;
  return runAutomationJob(req, res).then(() => out);
}

const lastRunOf = (db: FakePrisma, companyId: string) =>
  db.all("companySettings").find((s) => s.companyId === companyId)?.autoInvoiceLastRunAt ?? null;

beforeEach(() => {
  generated.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("S1 part A: the job runs for the caller's own Company only", () => {
  it("ignores ?companyId= for another Company and runs for the caller's Company", async () => {
    const db = setup();
    const out = await call({ companyId: A }, { companyId: B });

    expect(out.status).toBe(200);
    expect(generated).toEqual([A]);
    expect(lastRunOf(db, B)).toBeNull();
  });

  it("refuses an ADMIN with no Company instead of running every Company", async () => {
    setup();
    const out = await call({ companyId: undefined });

    expect(out.status).toBe(400);
    expect(out.body).toEqual({ success: false, error: "Company ID required" });
    expect(generated).toEqual([]);
  });

  it("refuses a company-scoped run with no Company in the service layer too", async () => {
    setup();
    await expect(runJobNowForCompany("auto-generate-invoices", "")).rejects.toThrow(/companyId/);
    expect(generated).toEqual([]);
  });
});

describe("S1 part B: another Company's schedule gates can't be skipped", () => {
  it("does not generate another Company's invoices outside its schedule", async () => {
    const db = setup();
    await call({ companyId: A }, { companyId: B });

    expect(generated).not.toContain(B);
    expect(lastRunOf(db, B)).toBeNull();
  });

  it("keeps manual Run now for the caller's own Company (skips its day/hour gates by design)", async () => {
    const db = setup();
    const out = await call({ companyId: A });

    expect(out.status).toBe(200);
    expect(out.body.data.companiesProcessed).toBe(1);
    expect(generated).toEqual([A]);
    expect(lastRunOf(db, A)).toEqual(NOW);
  });
});

describe("S1 variant: membership-expiry run by a company ADMIN stays in their Company", () => {
  function seedExpiredMemberships(db: FakePrisma) {
    db.seed("platformIntegrationSettings", { autoDisableOnExpiry: true });
    for (const id of [A, B]) {
      db.seed("companyMembership", {
        id: `m-${id}`,
        companyId: id,
        status: "ACTIVE",
        endDate: new Date("2026-10-01T00:00:00Z"),
        company: { id, name: id, isActive: true },
      });
    }
  }
  const membership = (db: FakePrisma, companyId: string) =>
    db.all("companyMembership").find((m) => m.companyId === companyId);
  const company = (db: FakePrisma, id: string) => db.all("company").find((c) => c.id === id);

  it("does not expire or disable another Company", async () => {
    const db = setup();
    seedExpiredMemberships(db);
    const out = await call({ companyId: A }, {}, "membership-expiry");

    expect(out.status).toBe(200);
    expect(membership(db, B)?.status).toBe("ACTIVE");
    expect(company(db, B)?.isActive).toBe(true);
  });

  it("still processes the caller's own overdue membership (Run now)", async () => {
    const db = setup();
    seedExpiredMemberships(db);
    await call({ companyId: A }, {}, "membership-expiry");

    expect(membership(db, A)?.status).toBe("EXPIRED");
  });
});

describe("S1 variant: GET /admin/automation/jobs shows only the caller's own last runs", () => {
  async function list(companyId: string) {
    const req = {
      query: {},
      user: { id: "u1", email: "a@x", name: "Admin", role: "ADMIN", companyId },
    } as unknown as AuthRequest;
    const out: { status?: number; body?: any } = {};
    const res = {
      status(code: number) {
        out.status = code;
        return this;
      },
      json(body: unknown) {
        out.body = body;
        return this;
      },
    } as unknown as Response;
    await listAutomationJobs(req, res);
    const job = out.body?.data?.jobs?.find((j: { name: string }) => j.name === "auto-generate-invoices");
    return { out, lastRun: job?.lastRun ?? null };
  }

  it("company A doesn't see company B's later Run now summary", async () => {
    setup();
    await call({ companyId: A });
    await call({ companyId: B }); // B's run: itemsAffected 5

    const { out, lastRun } = await list(A);
    expect(out.status).toBe(200);
    expect(lastRun?.itemsAffected).toBe(1);
  });

  it("a Company that never ran a job sees no last run, not another Company's or the scheduler's", async () => {
    setup();
    await call({ companyId: B });
    await executeJob("auto-generate-invoices"); // scheduler-style run over all Companies

    const { lastRun } = await list("company-c");
    expect(lastRun).toBeNull();
  });
});
