import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * CREATING A BUILDING: THE ONE PLACE (item Z, ticket 03's prefactor).
 *
 * Ticket 03 asked for a test that asserts the service was the caller, and there wasn't one - an
 * independent review caught that. The first case below is it, and it is a STATIC ban rather than a
 * spy, because a spy only proves the path a test happens to drive while a scan covers every path
 * anybody writes later, including the units import in ticket 04.
 */
const h = vi.hoisted(() => ({
  db: null as unknown as import("@/test-support/fake-prisma").FakePrisma,
  transactions: 0,
}));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get: (_t, p) => {
        const client = h.db.asGlobalClient as unknown as Record<string | symbol, unknown>;
        const value = client[p];
        if (p === "$transaction" && typeof value === "function") {
          return (...args: unknown[]) => {
            h.transactions += 1;
            return (value as (...a: unknown[]) => unknown).apply(client, args);
          };
        }
        return value;
      },
    },
  ),
}));
vi.mock("@/utils/logger", () => ({ default: { error: () => undefined, warn: () => undefined, info: () => undefined } }));

import { FakePrisma } from "@/test-support/fake-prisma";
import {
  buildingFieldsFromCreateBody,
  createBuildingRecord,
  headOfficeExists,
  HeadOfficeAlreadyExistsError,
  type BuildingCreateFields,
} from "./building-create.service";

const C = "665f0000000000000000c001";

const fields = (over: Partial<BuildingCreateFields> = {}): BuildingCreateFields => ({
  ...buildingFieldsFromCreateBody({ name: "Baraka Apartments" } as never),
  ...over,
});

beforeEach(() => {
  h.db = new FakePrisma({ schema: true });
  h.transactions = 0;
  h.db.seed("company", { id: C, name: "Demo", currency: "USD", isActive: true });
});

/**
 * Which files may write each of these models, and why. Everything else that does is an offender.
 *
 * `src/prisma/**` is on every list: the seed and the demo company are a composition root, run by
 * hand, which `src/architecture/code-area-map.ts` already exempts from every area rule.
 *
 * `src/test-support/**` is excluded from the scan entirely, as is any `*.test.ts` - a test may write
 * whatever it needs to arrange a case.
 */
const CREATE_RULES = [
  {
    model: "building",
    allowed: [path.join("src", "areas", "core", "building-create.service.ts"), path.join("src", "prisma")],
  },
  {
    model: "unit",
    allowed: [path.join("src", "areas", "core", "unit-create.service.ts"), path.join("src", "prisma")],
    /*
     * ONE NAMED EXCEPTION, and only for the bulk insert. `autoGenerateBuildingUnits` in
     * BuildingController.ts writes up to five hundred units with a single `createMany`; routing that
     * through a per-unit service would turn one insert into five hundred, which is a real regression
     * on a live path to buy a tidier rule. So `createMany` is allowed there and a per-unit
     * `.unit.create(` is not - the exception is the bulk insert, not a second create path.
     */
    allowedCreateMany: [path.join("src", "controller", "admin", "building", "BuildingController.ts")],
  },
] as const;

/*
 * `{ timeout: 120_000 }` LIKE EVERY OTHER FILE-SCANNING TEST IN THIS REPOSITORY, added 23 November
 * 2026 after this file failed inside a loaded shard and passed on its own.
 *
 * The scan below walks all of `src/` synchronously and reads every file. Alone it takes about 1.9
 * seconds; the default vitest timeout is 5. Inside a shard, where files run in parallel, that margin
 * is not enough, and the file failed with vitest's bare STACK_TRACE_ERROR - which names nothing and
 * reads like a broken assertion rather than a deadline. Every sibling scan in src/architecture/
 * (detached-promises, composition-root, money-writers, architecture-negative, brief9-gu-kernel,
 * entitlement-change-append-only) already declares 120_000 for exactly this reason. This file was
 * the exception, and it is the one that flaked.
 *
 * The assertion is untouched: only the deadline moves. A gate that fails on contention is telling
 * you about the machine instead of the code - the same fault as item U, which cost a week.
 */
describe("nothing creates a Building or a Unit except its service", { timeout: 120_000 }, () => {
  it("PLANTED: no source file outside the named places writes building.create or unit.create", () => {
    /*
     * Ticket 03 asked for a test asserting the service was the caller and there was none; this is
     * it, widened to the Unit by ticket 04. A static scan rather than a spy, because a spy only
     * proves the path a test happens to drive while a scan covers every path anybody writes later.
     *
     * Commented-out code is stripped first: `CompanyController.ts` carries a commented
     * `tx.building.create` that a naive scan reads as a live second create path.
     */
    const ROOT = path.resolve(__dirname, "..", "..", "..");
    const offenders: string[] = [];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === "node_modules" || entry.name === "test-support") continue;
          walk(full);
          continue;
        }
        if (!entry.name.endsWith(".ts") || entry.name.includes(".test.")) continue;
        const rel = path.relative(ROOT, full);
        const text = fs
          .readFileSync(full, "utf8")
          .split(/\r?\n/)
          .filter((line) => !line.trim().startsWith("//") && !line.trim().startsWith("*"))
          .join("\n");

        for (const rule of CREATE_RULES) {
          const allowed = rule.allowed.some((a) => rel === a || rel.startsWith(a + path.sep));
          if (allowed) continue;
          const manyAllowed = ((rule as { allowedCreateMany?: readonly string[] }).allowedCreateMany ?? []).some(
            (a) => rel === a,
          );
          if (new RegExp(`\\.${rule.model}\\.create\\s*\\(`).test(text)) {
            offenders.push(`${rel} writes ${rule.model}.create`);
          }
          if (!manyAllowed && new RegExp(`\\.${rule.model}\\.createMany\\s*\\(`).test(text)) {
            offenders.push(`${rel} writes ${rule.model}.createMany`);
          }
        }
      }
    };
    walk(path.join(ROOT, "src"));

    expect(
      offenders,
      "these files create a record without its service, so the service's rules do not apply to them",
    ).toEqual([]);
  });
});

describe("the rules a Building cannot be created without", () => {
  it("makes the Building, its Property and its Address together", async () => {
    const { building, propertyId } = await createBuildingRecord(C, fields({ city: "Mogadishu" }));

    expect(building.name).toBe("Baraka Apartments");
    expect(propertyId).toBeTruthy();
    expect(await h.db.asGlobalClient.property.count({ where: { companyId: C } })).toBe(1);
    expect(await h.db.asGlobalClient.address.count({ where: { companyId: C } })).toBe(1);
  });

  it("refuses a second head office, and says which rule refused it", async () => {
    await createBuildingRecord(C, fields({ name: "Head Office", isHeadOffice: true }));
    expect(await headOfficeExists(C)).toBe(true);

    await expect(createBuildingRecord(C, fields({ name: "Second One", isHeadOffice: true }))).rejects.toBeInstanceOf(
      HeadOfficeAlreadyExistsError,
    );
    expect(await h.db.asGlobalClient.building.count({ where: { companyId: C, isDeleted: false } })).toBe(1);
  });

  it("another company's head office is not this company's", async () => {
    const other = "665f0000000000000000c002";
    h.db.seed("company", { id: other, name: "Other", currency: "USD", isActive: true });
    h.db.seed("building", { id: "b9", companyId: other, name: "Theirs", isHeadOffice: true, isDeleted: false, amenities: [] });
    expect(await headOfficeExists(C)).toBe(false);
  });
});

describe("an open transaction is used, not nested inside a new one", () => {
  it("PLANTED: with no transaction given it opens one; with one given it opens none", async () => {
    /*
     * This is the mechanism behind the import's promise that a file of four hundred buildings either
     * all exist or none do. Prisma has no nested interactive transaction, so if this service opened
     * its own while the import held one, the import would either fail or - worse - commit per row.
     * The count is taken at the mock boundary, which is the one object the service is guaranteed to
     * reach: `asGlobalClient` is a getter that builds a fresh client, so a spy on it would patch a
     * throwaway and prove nothing.
     */
    await createBuildingRecord(C, fields({ name: "On its own" }));
    expect(h.transactions, "no transaction given, so the service opens one").toBe(1);

    const tx = h.db.asGlobalClient as unknown as Parameters<typeof createBuildingRecord>[2] extends { tx?: infer T }
      ? T
      : never;
    await createBuildingRecord(C, fields({ name: "Inside one" }), { tx: tx as never });
    expect(h.transactions, "a transaction was given, so the service opens no second one").toBe(1);
    expect(await h.db.asGlobalClient.building.count({ where: { companyId: C, isDeleted: false } })).toBe(2);
  });
});
