import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * WHICH SETTINGS START THE SCHEDULED JOBS. `node-cron` is replaced, so nothing waits for a clock: what was scheduled is a
 * list, and a tick is a call. The jobs themselves are replaced too; the names are the registry's own.
 */
type Scheduled = { expression: string; tick: () => Promise<void> };
const seen = vi.hoisted(() => ({ scheduled: [] as unknown[], ran: [] as string[], said: [] as string[] }));
const scheduled = () => seen.scheduled as Scheduled[];

vi.mock("node-cron", () => ({
  default: { schedule: (expression: string, tick: () => Promise<void>) => void seen.scheduled.push({ expression, tick }) },
}));
vi.mock("@/services/jobs/runner", () => ({
  executeJob: async (name: string) => {
    seen.ran.push(name);
    return { jobName: name, startedAt: "", finishedAt: "", companiesProcessed: 0, itemsAffected: 0, errors: [] };
  },
}));
vi.mock("@/utils/logger", () => {
  const say = (message: string) => void seen.said.push(message);
  return { default: { info: say, warn: say, error: say, success: say, debug: say } };
});

const DEMO_JOB = "scheduled-demo-messages";
const HOURLY = "0 * * * *";
const EVERY_MINUTE = "* * * * *";

/**
 * A server that starts with these settings and no other: the module remembers that it started, so each case loads its own.
 * A setting that is not named is "" and not deleted: dotenv would fill a deleted one again from a developer's .env.
 */
async function start(settings: Record<string, string>) {
  for (const name of ["AUTOMATION_ENABLED", "AUTOMATION_DISABLED", "AUTOMATION_DEMO_JOB", "AUTOMATION_CRON"]) vi.stubEnv(name, settings[name] ?? "");
  vi.resetModules();
  const { startAutomationScheduler } = await import("@/services/jobs/scheduler");
  startAutomationScheduler();
  return startAutomationScheduler;
}
const expressions = () => scheduled().map((s) => s.expression);

describe("the settings that start the scheduled jobs", { timeout: 60_000 }, () => {
  beforeEach(() => {
    for (const list of Object.values(seen)) list.length = 0;
  });
  afterEach(() => vi.unstubAllEnvs());

  it("schedules nothing with no setting, and says so in one line", async () => {
    await start({});
    expect(scheduled()).toEqual([]);
    expect(seen.said).toEqual([expect.stringContaining("AUTOMATION_ENABLED")]);
  });

  it.each(["", "false", "1", "yes", "on", "TRUE", " true "])("schedules nothing with AUTOMATION_ENABLED=%j: only true starts it", async (value) => {
    await start({ AUTOMATION_ENABLED: value, AUTOMATION_DEMO_JOB: "true" });
    expect(scheduled()).toEqual([]);
    expect(seen.said).toHaveLength(1);
  });

  it("schedules the hourly tick with AUTOMATION_ENABLED=true, and the tick runs every job of the registry but the demo job", async () => {
    const again = await start({ AUTOMATION_ENABLED: "true" });
    again(); // a second call schedules nothing more
    expect(expressions()).toEqual([HOURLY]);

    await scheduled()[0].tick();
    const { JOB_NAMES } = await import("@/services/jobs/registry");
    expect(JOB_NAMES).toContain(DEMO_JOB);
    expect(seen.ran).toEqual(JOB_NAMES.filter((name) => name !== DEMO_JOB));
    expect(seen.ran).toContain("auto-generate-invoices");
  });

  it.each(["true", "TRUE", "True", "1", "yes", "YES", "on", "On", " true ", "\t1 "])("schedules nothing with AUTOMATION_DISABLED=%j, whatever the other two say", async (value) => {
    await start({ AUTOMATION_DISABLED: value, AUTOMATION_ENABLED: "true", AUTOMATION_DEMO_JOB: "true" });
    expect(scheduled()).toEqual([]);
    expect(seen.said).toEqual([expect.stringContaining("AUTOMATION_DISABLED")]);
  });

  it.each(["", " ", "false", "0", "no", "off"])("AUTOMATION_DISABLED=%j stops nothing", async (value) => {
    await start({ AUTOMATION_DISABLED: value, AUTOMATION_ENABLED: "true" });
    expect(expressions()).toEqual([HOURLY]);
  });

  it.each(["", "1", "TRUE", " true "])("AUTOMATION_DEMO_JOB=%j does not start the demo job: only true does", async (value) => {
    await start({ AUTOMATION_ENABLED: "true", AUTOMATION_DEMO_JOB: value });
    expect(expressions()).toEqual([HOURLY]);
  });

  it("schedules the demo job only with AUTOMATION_DEMO_JOB=true as well", async () => {
    await start({ AUTOMATION_ENABLED: "true", AUTOMATION_DEMO_JOB: "false" });
    expect(expressions()).toEqual([HOURLY]);
    seen.scheduled.length = 0;

    await start({ AUTOMATION_DEMO_JOB: "true" });
    expect(expressions()).toEqual([]);

    await start({ AUTOMATION_ENABLED: "true", AUTOMATION_DEMO_JOB: "true" });
    expect(expressions()).toEqual([HOURLY, EVERY_MINUTE]);
    await scheduled()[1].tick();
    expect(seen.ran).toEqual([DEMO_JOB]);
  });
});
