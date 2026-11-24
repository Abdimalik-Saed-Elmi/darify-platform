import { describe, expect, it } from "vitest";
import { JOB_ALARM_KIND, JOB_ALARM_TAG, raiseJobFailureAlarm, raiseJobSummaryAlarm } from "./job-alarm";
import type { JobRunSummary } from "./types";

/**
 * Phase 4, item 2 (the owner, 15 November 2026): *"The scheduled jobs raise no alarm. They now
 * have somewhere to raise it."*
 *
 * The case that matters most is the second one below: a job that FINISHES and hands back errors.
 * That run throws nothing, so before this it left no trace but an `info` line — and
 * `auto-generate-invoices` is one of those jobs.
 */
const summary = (over: Partial<JobRunSummary> = {}): JobRunSummary => ({
  jobName: "auto-generate-invoices",
  startedAt: "2026-11-15T09:00:00.000Z",
  finishedAt: "2026-11-15T09:00:04.000Z",
  companiesProcessed: 40,
  itemsAffected: 112,
  errors: [],
  ...over,
});

const collector = () => {
  const platform: Array<{ entityId: string; description: string; metadata: Record<string, unknown> }> = [];
  const company: Array<{ companyId: string; sourceId: string; error: unknown }> = [];
  const logs: string[] = [];
  return {
    platform,
    company,
    logs,
    options: {
      writePlatformAlarm: async (row: { entityId: string; description: string; metadata: Record<string, unknown> }) => {
        platform.push(row);
      },
      raiseCompanyAlarm: async (input: { companyId: string; sourceId: string; error: unknown }) => {
        company.push(input);
      },
      log: (m: string) => logs.push(m),
    },
  };
};

describe("the alarm a scheduled job raises", () => {
  it("a platform-wide tick that throws raises the PLATFORM alarm and no company's", async () => {
    const c = collector();
    await raiseJobFailureAlarm("auto-generate-invoices", new Error("mongod unreachable"), c.options);
    expect(c.company).toEqual([]);
    expect(c.platform).toHaveLength(1);
    expect(c.platform[0]!.entityId).toBe(JOB_ALARM_KIND);
    expect(c.platform[0]!.description).toContain("job=auto-generate-invoices");
    expect(c.platform[0]!.description).toContain("scope=platform");
    expect(c.platform[0]!.metadata.kind).toBe("THREW");
    expect(c.logs[0]!.startsWith(JOB_ALARM_TAG)).toBe(true);
  });

  it("a job that FINISHES with errors is alarmed too — the quiet one", async () => {
    const c = collector();
    await raiseJobSummaryAlarm(summary({ errors: ["company A: no rent day", "company B: posting failed", "company C: no lease"] }), c.options);
    expect(c.platform).toHaveLength(1);
    expect(c.platform[0]!.description).toContain("finished with 3 error(s)");
    expect(c.platform[0]!.description).toContain("company B: posting failed");
    expect(c.platform[0]!.metadata.errorCount).toBe(3);
    expect(c.platform[0]!.metadata.companiesProcessed).toBe(40);
  });

  it("a clean run raises nothing at all", async () => {
    const c = collector();
    await raiseJobSummaryAlarm(summary(), c.options);
    expect(c.platform).toEqual([]);
    expect(c.company).toEqual([]);
    expect(c.logs).toEqual([]);
  });

  it("a run scoped to one company raises THAT company's alarm, and no platform row", async () => {
    const c = collector();
    await raiseJobFailureAlarm("rent-due-reminders", new Error("sms gateway refused"), { ...c.options, companyId: "c-1" });
    expect(c.platform).toEqual([]);
    expect(c.company).toEqual([{ companyId: "c-1", sourceId: "rent-due-reminders", error: expect.any(Error) }]);
  });

  it("a scoped run that finishes with errors raises that company's alarm, naming them", async () => {
    const c = collector();
    await raiseJobSummaryAlarm(summary({ errors: ["unit 4: no rent day"] }), { ...c.options, companyId: "c-2" });
    expect(c.platform).toEqual([]);
    expect(c.company).toHaveLength(1);
    expect(String((c.company[0]!.error as Error).message)).toContain("unit 4: no rent day");
  });

  it("redacts a secret that reached an error string", async () => {
    const c = collector();
    await raiseJobSummaryAlarm(summary({ errors: ['company A failed with apiKey: "SECRETVALUE"'] }), c.options);
    expect(c.platform[0]!.description).not.toContain("SECRETVALUE");
    expect(JSON.stringify(c.platform[0]!.metadata)).not.toContain("SECRETVALUE");
  });

  it("never throws when the alarm row itself cannot be written, and says NOT RECORDED", async () => {
    const logs: string[] = [];
    await expect(
      raiseJobFailureAlarm("lease-auto-expire", new Error("boom"), {
        writePlatformAlarm: async () => {
          throw new Error("the audit write failed too");
        },
        log: (m) => logs.push(m),
      }),
    ).resolves.toBeUndefined();
    expect(logs.some((l) => l.includes("NOT RECORDED"))).toBe(true);
  });

  it("survives a fault that is not an Error", async () => {
    const c = collector();
    await raiseJobFailureAlarm("maintenance-idle", "a thrown string", c.options);
    expect(c.platform).toHaveLength(1);
    expect(c.platform[0]!.description).toContain("a thrown string");
  });
});
