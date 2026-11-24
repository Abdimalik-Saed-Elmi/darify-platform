import { beforeEach, describe, expect, it, vi } from "vitest";

const holder = vi.hoisted(() => ({ db: null as unknown as { asGlobalClient: Record<string | symbol, unknown> } }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => holder.db.asGlobalClient[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { highestSequence, nextDocumentNumber } from "./document-numbering";

/**
 * The lifted counter (M2/M3's behaviour is pinned in account-ledger.service.known-bugs.test.ts,
 * which runs unchanged against it). These cover the contract entry point for other kinds.
 */
let db: FakePrisma;
beforeEach(() => {
  db = new FakePrisma({ schema: true });
  holder.db = db;
});
const client = () => db.asGlobalClient as never;

describe("nextDocumentNumber", () => {
  it("starts at the floor, read once, and counts per Company, kind and period", async () => {
    const floor = vi.fn(async () => 41);
    const take = (period: string) => nextDocumentNumber(client(), { companyId: "c1", kind: "ASSOC_LEVY", period, floor });
    expect([await take("a1:2026"), await take("a1:2026"), await take("a2:2026")]).toEqual(["42", "43", "42"]);
    expect(floor).toHaveBeenCalledTimes(2); // once per new counter
  });

  it("formats, and skips a candidate already held", async () => {
    const held = new Set(["LVY-2026-00002"]);
    const take = () =>
      nextDocumentNumber(client(), {
        companyId: "c1", kind: "ASSOC_LEVY", period: "a1:2026", floor: async () => 0,
        format: (n) => `LVY-2026-${String(n).padStart(5, "0")}`,
        isTaken: async (c) => held.has(c),
      });
    expect([await take(), await take()]).toEqual(["LVY-2026-00001", "LVY-2026-00003"]);
  });

  it("inside a transaction that started before the counter existed: a retryable write conflict (P2034)", async () => {
    await expect(
      db.runner.$transaction((tx) => nextDocumentNumber(tx, { companyId: "c1", kind: "K", period: "p", floor: async () => 0 })),
    ).rejects.toMatchObject({ code: "P2034" });
  });
});

describe("highestSequence (M2's floor parse)", () => {
  it("takes the highest all-digit tail with the prefix and ignores everything else", () => {
    expect(highestSequence(["RCP-2025-00089", "RCP-2025-00007", "RCP-2025-MANUAL-1", "RCP-2024-99999", "X"], "RCP-2025-")).toBe(89);
    expect(highestSequence([], "RCP-2025-")).toBe(0);
  });
});
