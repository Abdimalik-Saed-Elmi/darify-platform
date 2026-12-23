import { describe, expect, it } from "vitest";
import { FakePrisma } from "@/test-support/fake-prisma";
import { attachSalesBuilding, endSalesBuilding, readSalesBuildingPeriods } from "./building-attachment.service";
import { activeInventoryItem } from "./inventory-item.service";

/**
 * Brief 16 review fix F2: what a Building's sales period says was sold. A CLOSED Deal is counted by
 * the business DAY it closed on, in the Company's time zone (Brief 15 A's resolver), and the day the
 * period ends is INCLUSIVE for a closing: "close the last flat today, end the period today" counts
 * that flat. An end dated before a closing in the period is refused. A flat that was later
 * soft-deleted was still sold. Every name, number and amount is invented.
 */

const C = "c0000000000000000000000a";
/**
 * The SELLER, required with the tick since the owner's ruling of 18 November 2026, 21:10
 * (BUILDINGS-AND-OWNERS section 10.2: one owner record, and the kind is the attachment). A core
 * Person, seeded below because the write checks it is this company's and live, and the administrator
 * who recorded it.
 */
const SELLER = "d0000000000000000000000a";
const SELLER_ACTOR = { userId: "u1", role: "ADMIN", companyId: C };

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const at = (s: string) => new Date(s);
const base = { companyId: C, ownerPersonId: SELLER, actor: SELLER_ACTOR, sellMode: "UNIT_BY_UNIT" as const, capacity: "PRINCIPAL" as const, currency: "USD" };

function setup() {
  const fake = new FakePrisma({ schema: true });
  fake.seed("person", { id: SELLER, companyId: C, kind: "INDIVIDUAL", origin: "RECORDED", isCompanySelf: false, name: "Hodan Yusuf", isDeleted: false });
  // Mogadishu is UTC+3: 21:00Z is midnight there.
  fake.seed("company", { id: C, name: "Hamar Homes", currency: "USD", timezone: "Africa/Mogadishu", isActive: true, isDeleted: false });
  const tower = fake.seed("building", { companyId: C, name: "Hodan Tower", isDeleted: false });
  const unit = (unitNumber: string) => fake.seed("unit", { companyId: C, buildingId: tower.id, unitNumber, floorNumber: 1, isDeleted: false }).id as string;
  const env = {
    fake,
    get db() {
      return fake.direct;
    },
    buildingId: tower.id as string,
    u101: unit("101"),
    u102: unit("102"),
    u103: unit("103"),
    run: fake.runner.$transaction,
  };
  return env;
}
type Env = ReturnType<typeof setup>;

const attach = (env: Env, from = "2026-01-01") => env.run((tx) => attachSalesBuilding(tx, { ...base, buildingId: env.buildingId, effectiveFrom: d(from) }));
const end = (env: Env, to: string) => env.run((tx) => endSalesBuilding(tx, { companyId: C, buildingId: env.buildingId, effectiveTo: d(to) }));
const read = (env: Env) => readSalesBuildingPeriods(env.db, C, env.buildingId);

/** A finished sale of the Unit: its listing SOLD and its deal CLOSED at the instant given. */
async function sold(env: Env, unitId: string, closedAt: Date, agreedPriceMinor: number) {
  const item = await activeInventoryItem(env.db, C, unitId);
  const listing = env.fake.seed("listing", { companyId: C, unitId, salesInventoryItemId: item?.id ?? "i0000000000000000000000a", state: "SOLD", askingPriceMinor: agreedPriceMinor, currency: "USD", stateChangedAt: closedAt });
  env.fake.seed("deal", { companyId: C, unitId, listingId: listing.id, buyerPersonId: "b0000000000000000000000a", state: "CLOSED", offerPriceMinor: agreedPriceMinor, agreedPriceMinor, currency: "USD", depositMinor: 0, stateChangedAt: closedAt, version: 3 });
}

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const x = e as { code?: string; name: string; message: string; details?: unknown };
    return { code: x.code ?? x.name, message: x.message, details: x.details };
  }
  return { code: "OK", message: "", details: undefined };
};

const counts = async (env: Env) => (await read(env)).map((p) => [p.effectiveFrom.slice(0, 10), p.effectiveTo?.slice(0, 10) ?? null, p.unitCount, p.soldCount, p.soldTotalMinor]);

describe("what a sales period sold (Brief 16 review F2)", () => {
  it("a deal closed on the day the period ends is counted", async () => {
    const env = setup();
    await attach(env);
    await sold(env, env.u101, at("2026-04-01T09:00:00.000Z"), 150_000_00);
    expect((await refusal(end(env, "2026-04-01"))).code).toBe("OK");
    expect(await counts(env)).toEqual([["2026-01-01", "2026-04-01", 3, 1, 150_000_00]]);
  });

  it("a closing is counted by its day in the Company's zone, not by the UTC instant", async () => {
    const env = setup();
    await attach(env);
    // 01:30 on 1 January in Mogadishu is 22:30Z on 31 December: the first day of the period.
    await sold(env, env.u101, at("2025-12-31T22:30:00.000Z"), 100_000_00);
    // 23:30 on 31 March in Mogadishu is 20:30Z: the last day before an end on 1 April, and also in.
    await sold(env, env.u102, at("2026-03-31T20:30:00.000Z"), 120_000_00);
    expect(await counts(env)).toEqual([["2026-01-01", null, 3, 2, 220_000_00]]);
  });

  it("an end dated before a closing in the period is refused END_BEFORE_LAST_CLOSING, naming the date; the closing day itself is accepted", async () => {
    const env = setup();
    await attach(env);
    await sold(env, env.u101, at("2026-03-20T10:00:00.000Z"), 150_000_00);
    const r = await refusal(end(env, "2026-03-19"));
    expect(r.code).toBe("END_BEFORE_LAST_CLOSING");
    expect(r.message).toContain("2026-03-20");
    expect(r.details).toMatchObject({ lastClosingOn: "2026-03-20", unitId: env.u101, unitNumber: "101" });
    // Nothing changed: the period and every inventory item are still open.
    expect(env.fake.all("salesBuildingAttachment").map((p) => p.effectiveTo ?? null)).toEqual([null]);
    expect(env.fake.all("salesInventoryItem").filter((i) => i.effectiveTo == null)).toHaveLength(3);
    expect((await refusal(end(env, "2026-03-20"))).code).toBe("OK");
    expect(await counts(env)).toEqual([["2026-01-01", "2026-03-20", 3, 1, 150_000_00]]);
  });

  it("the refusal reads the closing's day in the Company's zone: 00:30 on the 21st in Mogadishu is not the 20th", async () => {
    const env = setup();
    await attach(env);
    await sold(env, env.u101, at("2026-03-20T21:30:00.000Z"), 150_000_00);
    const r = await refusal(end(env, "2026-03-20"));
    expect(r.code).toBe("END_BEFORE_LAST_CLOSING");
    expect(r.message).toContain("2026-03-21");
    expect((await refusal(end(env, "2026-03-21"))).code).toBe("OK");
  });

  it("a flat deleted after it was sold still counts, in the read and in the end's refusal", async () => {
    const env = setup();
    await attach(env);
    await sold(env, env.u102, at("2026-02-10T08:00:00.000Z"), 90_000_00);
    env.fake.all("unit").find((u) => u.id === env.u102)!.isDeleted = true;
    expect(await counts(env)).toEqual([["2026-01-01", null, 3, 1, 90_000_00]]);
    expect((await refusal(end(env, "2026-02-01"))).code).toBe("END_BEFORE_LAST_CLOSING");
    expect((await refusal(end(env, "2026-02-10"))).code).toBe("OK");
    expect(await counts(env)).toEqual([["2026-01-01", "2026-02-10", 3, 1, 90_000_00]]);
  });

  it("a closing on the day one period ends and the next begins is counted once, in the period that ended", async () => {
    const env = setup();
    await attach(env);
    await sold(env, env.u101, at("2026-04-01T09:00:00.000Z"), 150_000_00);
    await end(env, "2026-04-01");
    await attach(env, "2026-04-01");
    expect(await counts(env)).toEqual([
      ["2026-01-01", "2026-04-01", 3, 1, 150_000_00],
      ["2026-04-01", null, 3, 0, 0],
    ]);
  });

  it("a closing before the period began is not in it and does not hold its end", async () => {
    const env = setup();
    await sold(env, env.u103, at("2025-11-01T09:00:00.000Z"), 70_000_00);
    await attach(env);
    expect((await refusal(end(env, "2026-01-15"))).code).toBe("OK");
    expect(await counts(env)).toEqual([["2026-01-01", "2026-01-15", 3, 0, 0]]);
  });
});
