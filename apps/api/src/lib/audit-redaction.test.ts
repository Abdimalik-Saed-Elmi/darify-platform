import fs from "fs";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const HASH = "FAKE-hash-not-real";
const create = vi.hoisted(() => vi.fn());
const findMany = vi.hoisted(() => vi.fn());
const findUnique = vi.hoisted(() => vi.fn());
const update = vi.hoisted(() => vi.fn());
const updateMany = vi.hoisted(() => vi.fn());
const findFirstOrThrow = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => {
  const client: Record<string, unknown> = {
    auditLog: { create, findMany, findUnique, findFirstOrThrow, update, updateMany, count: async () => 1 },
    // A list of queries, or a piece of work given the client as its transaction.
    $transaction: (work: Promise<unknown>[] | ((tx: unknown) => Promise<unknown>)) => (typeof work === "function" ? work(client) : Promise.all(work)),
  };
  return { default: client, prisma: client };
});
vi.mock("@/utils/company-context", () => ({ getCompanyIdOrRespond: () => "c1" }));
vi.mock("@/areas/platform/access/hidden-traces", () => ({ hiddenAuditEntityTypes: async () => [] }));

import { getCompanyAuditLogs } from "@/controller/admin/audit/AdminAuditController";
import {
  deleteAuditLog,
  getAllAuditLogs,
  getAuditLogById,
  getAuditLogsByEntity,
  getAuditLogsByUser,
} from "@/controller/global/audit/AuditLogController";
import { createAuditLog } from "./audit-log-writer";
import { createAuditLogger } from "./audit-logger";
import { REDACTED_SECRET, SECRET_COLUMNS, auditRowForResponse, redactSecrets } from "./audit-redaction";
import { REDACTED } from "./process-fault";

/** A record with nested settings. */
const user = () => ({
  id: "u1",
  name: "Hodan",
  password: HASH,
  createdAt: new Date("2026-01-02T03:04:05.000Z"),
  company: { id: "c1", smsSettings: [{ username: "x", apiPasswordEncrypted: HASH }] },
});
const CLEAN = {
  id: "u1",
  name: "Hodan",
  password: REDACTED_SECRET,
  createdAt: new Date("2026-01-02T03:04:05.000Z"),
  company: { id: "c1", smsSettings: [{ username: "x", apiPasswordEncrypted: REDACTED_SECRET }] },
};
/** A row holding credential fields. */
const rowWithSecrets = () => ({
  id: "64b000000000000000000001",
  action: "DELETE",
  oldData: user(),
  newData: null,
  metadata: { apiKey: HASH, note: "kept" },
});

beforeEach(() => {
  vi.clearAllMocks();
  create.mockResolvedValue({ id: "a1" });
  findMany.mockResolvedValue([rowWithSecrets()]);
  findUnique.mockResolvedValue(rowWithSecrets());
  update.mockResolvedValue(rowWithSecrets());
  updateMany.mockResolvedValue({ count: 1 });
  findFirstOrThrow.mockResolvedValue(rowWithSecrets());
});

describe("redactSecrets", () => {
  it("uses the marker of process-fault.ts", () => {
    expect(REDACTED_SECRET).toBe(REDACTED);
  });

  it("keeps an empty secret empty, and a hidden one as it is", () => {
    const value = { password: null, apiKey: "", otp: undefined, webhookSecret: REDACTED_SECRET };
    expect(redactSecrets(value)).toBe(value);
  });

  it("hides secret values at any depth and leaves the input as it was", () => {
    const input = user();
    expect(redactSecrets(input)).toEqual(CLEAN);
    expect(input).toEqual(user());
  });

  it("keeps facts about a secret", () => {
    const facts = { apiPasswordSet: true, updatedFields: ["password"], passwordChanged: true };
    expect(redactSecrets(facts)).toBe(facts);
  });

  it("returns a value with nothing to hide, and anything that is not a plain object, as it is", () => {
    class Money {
      constructor(readonly password: string) {}
    }
    const money = new Money("not walked");
    const value = { at: new Date(0), money, list: [1, null, "a"], none: undefined };
    expect(redactSecrets(value)).toBe(value);
    for (const plain of [null, undefined, "password", 0, false]) expect(redactSecrets(plain)).toBe(plain);
  });
});

describe("every secret-looking column is named", () => {
  const LOOKS_SECRET = /password|secret|token|encrypted|otp|hash|apikey|pincode|privatekey|credential/i;
  /** Secret-looking names that hold no secret, each with its reason. None today. */
  const HARMLESS: Record<string, string> = {};

  const secretLooking = (schema: string) => {
    const found = new Set<string>();
    let inModel = false;
    for (const line of schema.split(/\r?\n/)) {
      if (/^model /.test(line)) inModel = true;
      else if (/^}/.test(line)) inModel = false;
      const field = inModel ? /^\s+(\w+)\s+(String|Json|Bytes)\b/.exec(line) : null;
      if (field && LOOKS_SECRET.test(field[1]!)) found.add(field[1]!);
    }
    return [...found].sort();
  };

  it.each(["schema.prisma", "schema.postgres.prisma"])("%s", (file) => {
    const names = secretLooking(fs.readFileSync(path.resolve(__dirname, "../../prisma", file), "utf8"));
    expect(names.filter((n) => !(n in HARMLESS))).toEqual([...SECRET_COLUMNS].sort());
  });

  it("sees a column added later", () => {
    expect(secretLooking("model A {\n  id String\n  signingSecret String?\n}")).toEqual(["signingSecret"]);
  });
});

describe("writing", () => {
  it("createAuditLog stores no secret", async () => {
    await createAuditLog({ action: "DELETE", entityType: "USER", oldData: user(), newData: user(), metadata: { password: HASH, why: "x" } });
    const { data } = create.mock.calls[0]![0];
    expect(data).toMatchObject({ oldData: CLEAN, newData: CLEAN, metadata: { why: "x" } });
    expect(JSON.stringify(data)).not.toContain(HASH);
  });

  it("AuditLogger.log stores no secret", async () => {
    const req = { user: { id: "u1", email: "a@b.test", name: "A", role: "ADMIN" }, headers: {}, connection: {}, socket: {} };
    await createAuditLogger(req as never).log({
      action: "UPDATE", entityType: "USER", entityId: "u1", oldData: user(), newData: user(), metadata: { otp: HASH, why: "x" },
    } as never);
    expect(create).toHaveBeenCalledTimes(1);
    const { data } = create.mock.calls[0]![0];
    expect(data).toMatchObject({ oldData: CLEAN, newData: CLEAN, metadata: { why: "x" } });
    expect(JSON.stringify(data)).not.toContain(HASH);
  });
});

describe("reading a row that holds credential fields", () => {
  const id = "64b000000000000000000001";
  const answer = async (handler: (req: never, res: never) => Promise<unknown>) => {
    const res = { statusCode: 0, body: undefined as unknown, status(c: number) { this.statusCode = c; return this; }, json(b: unknown) { this.body = b; return this; } };
    await handler({ query: {}, params: { id, entityType: "USER", entityId: "u1", userId: id }, user: { id: "u1" }, get: () => undefined } as never, res as never);
    return res;
  };

  it.each([
    ["a Company's list", getCompanyAuditLogs],
    ["the platform list", getAllAuditLogs],
    ["one row", getAuditLogById],
    ["by entity", getAuditLogsByEntity],
    ["by user", getAuditLogsByUser],
    ["the deleted row", deleteAuditLog],
  ] as const)("%s carries no secret and keeps the rest", async (_name, handler) => {
    const res = await answer(handler as never);
    expect(res.statusCode).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain(HASH);
    const data = (res.body as { data: unknown }).data;
    expect(Array.isArray(data) ? data[0] : data).toEqual({ ...rowWithSecrets(), oldData: CLEAN, metadata: { apiKey: REDACTED_SECRET, note: "kept" } });
  });

  it("auditRowForResponse does not change the row it is given", () => {
    const row = rowWithSecrets();
    auditRowForResponse(row);
    expect(row).toEqual(rowWithSecrets());
  });
});
