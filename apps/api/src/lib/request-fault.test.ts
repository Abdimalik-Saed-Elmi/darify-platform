import { beforeEach, describe, expect, it, vi } from "vitest";

const createAuditLog = vi.fn(async () => ({ id: "row" }));
vi.mock("@/lib/audit-log-writer", () => ({ createAuditLog: (data: unknown) => createAuditLog(data as never) }));
vi.mock("@/utils/logger", () => ({ default: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import {
  answerRequestFault,
  describeRequestFault,
  reportRequestFault,
  REQUEST_FAULT_KIND,
  REQUEST_FAULT_MESSAGE,
  REQUEST_FAULT_STATUS,
  REQUEST_FAULT_TAG,
} from "./request-fault";
import { PROCESS_FAULT_AUDIT_ACTION, PROCESS_FAULT_AUDIT_ENTITY } from "./process-fault";

/**
 * Phase 4, item 1 (the owner, 15 November 2026): *"The request must end — with a refusal the
 * client can read — and the escape must reach the alarm store."* Both halves are tested here,
 * and so is the half that is easy to forget: a fault we catch is a fault the process-wide catch
 * will never see, so catching it has to raise it.
 */
const answerer = () => {
  const sent: Array<{ status: number; body: unknown }> = [];
  let status = 0;
  return {
    sent,
    res: {
      headersSent: false,
      status(code: number) {
        status = code;
        return {
          json(body: unknown) {
            sent.push({ status, body });
            return body;
          },
        };
      },
    },
  };
};

describe("the fault caught at the edge of a request", () => {
  beforeEach(() => {
    createAuditLog.mockClear();
  });

  it("names the place, the error and the first frame of our own code", () => {
    const fault = Object.assign(new Error("connection lost"), {
      code: "P1001",
      stack: ["Error: connection lost", "    at node_modules/@prisma/client/index.js:1:1", "    at requireManagerScope (src/utils/manager-scope.ts:85:20)"].join("\n"),
    });
    const facts = describeRequestFault("requireManagerScope", fault);
    expect(facts.name).toBe("Error");
    expect(facts.code).toBe("P1001");
    expect(facts.frame).toContain("manager-scope.ts:85");
    expect(facts.headline.startsWith(REQUEST_FAULT_TAG)).toBe(true);
    expect(facts.headline).toContain("requireManagerScope failed");
  });

  it("redacts a secret that the error text carries", () => {
    const facts = describeRequestFault("somewhere", new Error('failed with resetToken: "SECRETVALUE"'));
    expect(facts.message).not.toContain("SECRETVALUE");
  });

  it("writes one platform alarm row, with no company on it", async () => {
    await reportRequestFault("requireManagerScope", new Error("database unreachable"));
    expect(createAuditLog).toHaveBeenCalledTimes(1);
    const row = createAuditLog.mock.calls[0]![0] as Record<string, unknown>;
    expect(row.action).toBe(PROCESS_FAULT_AUDIT_ACTION);
    expect(row.entityType).toBe(PROCESS_FAULT_AUDIT_ENTITY);
    expect(row.entityId).toBe(REQUEST_FAULT_KIND);
    // Ruling B rule 1: the platform's store is the one with no companyId. A company administrator
    // must never be shown this row, and the platform feed reads only rows with none.
    expect("companyId" in row).toBe(false);
    expect(String(row.description)).toContain("requireManagerScope failed");
  });

  it("does not throw when the alarm row itself cannot be written", async () => {
    const logged: string[] = [];
    await expect(
      reportRequestFault("requireManagerScope", new Error("database unreachable"), {
        writeAlert: async () => {
          throw new Error("the audit write failed too");
        },
        log: (m) => logged.push(m),
      }),
    ).resolves.toBeTruthy();
    expect(logged.some((l) => l.includes("NOT RECORDED"))).toBe(true);
  });

  it("answers the request, with a sentence and no internals in it", async () => {
    const { res, sent } = answerer();
    await answerRequestFault(res, "POST /admin/settings/whatsapp/web/connect", new Error("puppeteer died: /root/.cache/session"), {
      writeAlert: async () => undefined,
      log: () => undefined,
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.status).toBe(REQUEST_FAULT_STATUS);
    expect(sent[0]!.body).toEqual({ success: false, error: REQUEST_FAULT_MESSAGE });
    expect(JSON.stringify(sent[0]!.body)).not.toContain("puppeteer");
  });

  it("still raises the alarm when the response has already gone, and does not answer twice", async () => {
    const { res, sent } = answerer();
    const raised: string[] = [];
    await answerRequestFault({ ...res, headersSent: true }, "somewhere", new Error("late failure"), {
      writeAlert: async (facts) => {
        raised.push(facts.where);
      },
      log: () => undefined,
    });
    expect(raised).toEqual(["somewhere"]);
    expect(sent).toHaveLength(0);
  });

  it("survives a fault that is not an Error at all", async () => {
    const { res, sent } = answerer();
    await answerRequestFault(res, "somewhere", "a thrown string", { writeAlert: async () => undefined, log: () => undefined });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.status).toBe(REQUEST_FAULT_STATUS);
  });
});
