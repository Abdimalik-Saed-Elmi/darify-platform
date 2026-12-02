import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { MongoClient, type Db as MongoDb } from "mongodb";
import { sharedPrismaClientOptions } from "@/lib/prisma-client-options";
import { optionalFieldNotIn } from "./hidden-traces";

/**
 * Brief 9 SW, on a REAL local mongod (synthetic data only): the filters that hide a switched-off
 * Module's traces keep every row whose field is null or was never written. Prisma on MongoDB treats
 * a never-written field differently from null (contract §1): the naive `NOT: [{ field: { in } }]` DROPS
 * never-written rows (measured below), so optional fields use `optionalFieldNotIn`. Runs only when TIER2_INDEX_TEST_URL points at 127.0.0.1, e.g.
 *   TIER2_INDEX_TEST_URL=mongodb://127.0.0.1:27174/?replicaSet=rs0&directConnection=true npx vitest run <this file>
 * It uses its own database (b9sw_hidden_traces), dropped before and after.
 */
const URL = process.env.TIER2_INDEX_TEST_URL;
const DB = "b9sw_hidden_traces";
const local = !!URL && /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(URL);
const C = "665f0000000000000000c001";
const U = "665f0000000000000000a001";

describe.skipIf(!local)("hidden traces on a real mongod (brief 9 SW)", () => {
  vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
  let mc: MongoClient;
  let raw: MongoDb;
  let db: PrismaClient;

  beforeAll(async () => {
    mc = new MongoClient(URL!);
    await mc.connect();
    raw = mc.db(DB);
    await raw.dropDatabase();
    db = new PrismaClient({ ...sharedPrismaClientOptions, datasourceUrl: URL!.replace(/\/(\?|$)/, `/${DB}$1`) });
  });
  afterAll(async () => {
    await db?.$disconnect();
    await raw?.dropDatabase();
    await mc?.close();
  });

  it("SmsMessage: a row with no relatedEntityType, a null one and a PM one stay; the assoc one goes", async () => {
    const { ObjectId } = await import("mongodb");
    const base = { companyId: new ObjectId(C), createdById: new ObjectId(U), toPhone: "+252610000001", senderId: "S", status: "SENT", createdAt: new Date() };
    await raw.collection("SmsMessage").insertMany([
      { ...base, body: "never written" },
      { ...base, body: "null", relatedEntityType: null },
      { ...base, body: "pm", relatedEntityType: "INVOICE" },
      { ...base, body: "assoc", relatedEntityType: "ASSOC_ASSOCIATION" },
    ]);
    // The naive form drops the never-written row: this is why optionalFieldNotIn exists.
    const naive = await db.smsMessage.findMany({ where: { companyId: C, NOT: [{ relatedEntityType: { in: ["ASSOC_ASSOCIATION"] } }] }, select: { body: true } });
    expect(naive.map((r) => r.body).sort()).toEqual(["null", "pm"]);
    const rows = await db.smsMessage.findMany({ where: { companyId: C, AND: [optionalFieldNotIn<Prisma.SmsMessageWhereInput>("relatedEntityType", ["ASSOC_ASSOCIATION"], "SmsMessage")] }, select: { body: true } });
    expect(rows.map((r) => r.body).sort()).toEqual(["never written", "null", "pm"]);
    // And the field stays out of whole-row reads (FROZEN_RESPONSE_OMIT).
    const whole = await db.smsMessage.findFirst({ where: { companyId: C, body: "assoc" } });
    expect(whole).not.toHaveProperty("relatedEntityType");
  });

  it("OutboundMessage the same; AuditLog.entityType is required, so the plain NOT-in is right there", async () => {
    const { ObjectId } = await import("mongodb");
    await raw.collection("OutboundMessage").insertMany([
      { companyId: new ObjectId(C), channel: "SMS", to: "x", body: "never written", status: "SENT", createdAt: new Date() },
      { companyId: new ObjectId(C), channel: "SMS", to: "x", body: "assoc", status: "SENT", relatedType: "ASSOC_ASSOCIATION", createdAt: new Date() },
    ]);
    const msgs = await db.outboundMessage.findMany({ where: { companyId: C, AND: [optionalFieldNotIn<Prisma.OutboundMessageWhereInput>("relatedType", ["ASSOC_ASSOCIATION"], "OutboundMessage")] }, select: { body: true } });
    expect(msgs.map((m) => m.body)).toEqual(["never written"]);

    await raw.collection("AuditLog").insertMany([
      { companyId: new ObjectId(C), action: "CREATE", entityType: "UNIT", isDeleted: false, timestamp: new Date() },
      { companyId: new ObjectId(C), action: "CREATE", entityType: "ASSOCIATION", isDeleted: false, timestamp: new Date() },
    ]);
    const audit = await db.auditLog.findMany({ where: { companyId: C, isDeleted: false, NOT: [{ entityType: { in: ["ASSOCIATION"] } }] }, select: { entityType: true } });
    expect(audit.map((a) => a.entityType)).toEqual(["UNIT"]);
  });
});
