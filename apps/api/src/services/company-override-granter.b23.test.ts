import { describe, expect, it, vi } from "vitest";

/**
 * AN OVERRIDE SAYS WHO GRANTED IT (the owner, 18 November 2026, 20:15 §3).
 *
 * His own example of what the company form should show is *"5 included by Growth - +3 granted 12 Nov
 * by Ahmed - reason: ..."*, and the screen could not say "by Ahmed". The row has carried
 * `createdById` since it was first written; the API never returned a name. His words: **"an override
 * that records when and why but not by whom is the same fault as the module switch recording 'no
 * reason'."**
 *
 * The two cases that matter as much as the happy one are the two where there is NO name to give:
 * a row granted before an actor was recorded, and a row whose granter is an account that no longer
 * exists. Both answer `null`, because *"I would rather a line said less than said something I would
 * have to retract to an owner."* A blank pretending to be a person is the defect this guards.
 *
 * ON COUNTING THE READS, because the first version of this file got it wrong. `FakePrisma`
 * exposes `asGlobalClient` as a GETTER that builds a fresh client, so `vi.spyOn(db.asGlobalClient.user,
 * "findMany")` patches a throwaway object the service never touches: the spy reported zero calls while
 * the name resolved perfectly, and the "no grants means no read" case passed for the same reason -
 * vacuously, an assertion that could not fail whatever the code did. The reads are therefore counted
 * at the mock boundary, which is the one object the service is guaranteed to reach. A counter has the
 * same failure mode as the spy did, so `counts the reads it claims to count` holds it down: it proves
 * the counter can reach one, which is what makes the zero in the last case mean anything.
 */
const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  userReads: 0,
  userReadIds: [] as string[],
}));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get: (_t, prop) => {
        const client = h.db.asGlobalClient as unknown as Record<string | symbol, unknown>;
        if (prop !== "user") return client[prop];
        const user = client.user as { findMany: (...a: unknown[]) => unknown };
        return new Proxy(user, {
          get: (target, key) =>
            key === "findMany"
              ? (...args: unknown[]) => {
                  h.userReads += 1;
                  const where = (args[0] as { where?: { id?: { in?: string[] } } } | undefined)?.where;
                  h.userReadIds = where?.id?.in ?? [];
                  return target.findMany(...args);
                }
              : (target as unknown as Record<string | symbol, unknown>)[key],
        });
      },
    },
  ),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import { listOverrides } from "./company-override.service";

const C = "665f0000000000000000c001";
const AHMED = "665f0000000000000000a001";
const GONE = "665f0000000000000000a999";

async function setup() {
  const db = new FakePrisma();
  h.db = db;
  h.userReads = 0;
  h.userReadIds = [];
  await db.asGlobalClient.user.create({
    data: { id: AHMED, email: "ahmed@hamarhomes.test", name: "Ahmed", role: "GLOBAL_ADMIN" },
  });
  const grant = async (createdById: string | null, reason: string) =>
    db.asGlobalClient.companyOverride.create({
      data: {
        companyId: C,
        kind: "extra_buildings",
        amount: null,
        percent: null,
        buildings: 3,
        startsOn: new Date("2026-11-12T00:00:00.000Z"),
        endsOn: null,
        reason,
        createdById,
      } as never,
    });
  return { db, grant };
}

describe("a granted override names its granter, or says nothing", () => {
  it("PLANTED: the granter's name comes back with the grant", async () => {
    const { grant } = await setup();
    await grant(AHMED, "Agreed with the client");
    const [row] = await listOverrides(C);
    expect(row.grantedBy).toEqual({ id: AHMED, name: "Ahmed" });
    // The rest of his sentence was already there and must stay: when, and why.
    expect(row.reason).toBe("Agreed with the client");
    expect(row.startsOn.toISOString().slice(0, 10)).toBe("2026-11-12");
  });

  it("PLANTED: a row with no recorded actor answers null, not a blank name", async () => {
    /*
     * Rows written before the actor was recorded exist. The honest answer is "we do not know", and a
     * `{ id: null, name: "" }` would render as "granted 12 Nov by " on his own example line.
     */
    const { grant } = await setup();
    await grant(null, "Granted before actors were recorded");
    const [row] = await listOverrides(C);
    expect(row.grantedBy).toBeNull();
  });

  it("PLANTED: a granter whose account is gone answers null rather than an invented name", async () => {
    const { grant } = await setup();
    await grant(GONE, "Granted by somebody since removed");
    const [row] = await listOverrides(C);
    expect(row.grantedBy, "no user row, so no name - and nothing guessed from the id").toBeNull();
  });

  it("PLANTED: counts the reads it claims to count, so the zero below means something", async () => {
    /*
     * THE JOIN. This case exists to fail if the counting mechanism stops counting. Without it, the
     * last case passes whether the code reads users once, three times or never - which is exactly how
     * the spy version of this file lied.
     */
    const { grant } = await setup();
    await grant(AHMED, "one");
    await listOverrides(C);
    expect(h.userReads, "the boundary the service actually reaches is the one being counted").toBe(1);
  });

  it("PLANTED: one read, however many grants share a granter", async () => {
    /*
     * Three grants by one person must not become three ids in the lookup. Note what is and is not
     * being claimed here: `{ id: { in: [...] } }` is ONE query whether the list holds one id or
     * three, so a call count cannot see this at all - the first version of this assertion counted
     * calls, and a plant that removed the `new Set` sailed straight through it. What the dedupe
     * actually saves is the length of the list, on a company with a long override history granted
     * by the same two people, so that is what is asserted.
     */
    const { grant } = await setup();
    await grant(AHMED, "one");
    await grant(AHMED, "two");
    await grant(AHMED, "three");
    const rows = await listOverrides(C);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.grantedBy?.name === "Ahmed")).toBe(true);
    expect(h.userReads, "one query, not one per row").toBe(1);
    expect(h.userReadIds, "each granter asked for once, however many grants they signed").toEqual([AHMED]);
  });

  it("PLANTED: no grants means no user read at all", async () => {
    await setup();
    expect(await listOverrides(C)).toHaveLength(0);
    expect(h.userReads).toBe(0);
  });
});
