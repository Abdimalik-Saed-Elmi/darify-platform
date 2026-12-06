import { describe, expect, it } from "vitest";
import {
  MONGO_MISSING_RELATION,
  missingRelationPagePlan,
  mongoMissingRelationOrder,
  pageAcrossMissingRelation,
  type BlockSlice,
} from "./missing-relation-sort";

/*
 * Ticket 68. The repartition the four missing-relation sort sites run on their PostgreSQL arm,
 * pinned to EXACT outputs so a placement flip, a lost row, or a destabilised partition fails.
 * The placement itself (missing FIRST ascending, LAST descending) is MongoDB's, measured both
 * directions in docs/docs/findings/M2-missing-relation-sorts-1202/measure-missing-relation-sort.json;
 * this file pins that the code says what the measurement said.
 */

type R = { id: string; building: { name: string } | null };
const row = (id: string, name: string | null): R => ({ id, building: name === null ? null : { name } });
const missing = (r: R) => r.building === null;
const ids = (rows: R[]) => rows.map((r) => r.id);

describe("ticket 68: a missing to-one relation sorts where MongoDB puts it", () => {
  it("records MongoDB's measured placement: first ascending, last descending", () => {
    expect(MONGO_MISSING_RELATION).toEqual({ asc: "first", desc: "last" });
  });

  it("asc: PostgreSQL's NULLS-LAST tail moves, as one block, to the front", () => {
    // PostgreSQL default ascending: values A..C, then the LEFT JOIN NULLs.
    const fetched = [row("a", "Alpha"), row("b", "Beta"), row("c", "Carmel"), row("n1", null), row("n2", null)];
    expect(ids(mongoMissingRelationOrder(fetched, missing, "asc"))).toEqual(["n1", "n2", "a", "b", "c"]);
  });

  it("desc: PostgreSQL's NULLS-FIRST head moves, as one block, to the back", () => {
    // PostgreSQL default descending: the LEFT JOIN NULLs, then values C..A.
    const fetched = [row("n1", null), row("n2", null), row("c", "Carmel"), row("b", "Beta"), row("a", "Alpha")];
    expect(ids(mongoMissingRelationOrder(fetched, missing, "desc"))).toEqual(["c", "b", "a", "n1", "n2"]);
  });

  it("is stable on BOTH partitions: fetched order survives inside each block", () => {
    const fetched = [row("b", "Beta"), row("a", "Alpha"), row("n2", null), row("n1", null)];
    // Not sorted by name - the function must never re-sort, only move the missing block.
    expect(ids(mongoMissingRelationOrder(fetched, missing, "asc"))).toEqual(["n2", "n1", "b", "a"]);
  });

  it("no missing rows: the array is unchanged", () => {
    const fetched = [row("a", "Alpha"), row("b", "Beta")];
    expect(ids(mongoMissingRelationOrder(fetched, missing, "asc"))).toEqual(["a", "b"]);
    expect(ids(mongoMissingRelationOrder(fetched, missing, "desc"))).toEqual(["a", "b"]);
  });

  it("all rows missing: the array is unchanged on both directions", () => {
    const fetched = [row("n1", null), row("n2", null)];
    expect(ids(mongoMissingRelationOrder(fetched, missing, "asc"))).toEqual(["n1", "n2"]);
    expect(ids(mongoMissingRelationOrder(fetched, missing, "desc"))).toEqual(["n1", "n2"]);
  });

  it("does not mutate its input", () => {
    const fetched = [row("a", "Alpha"), row("n1", null)];
    const before = ids(fetched);
    mongoMissingRelationOrder(fetched, missing, "asc");
    expect(ids(fetched)).toEqual(before);
  });
});

/*
 * Ticket 70. The bounded two-block page must equal the post-fetch repartition's page EXACTLY
 * (membership and order) and fetch at most `take` rows. The reference is ticket 68's own
 * function applied to PostgreSQL's whole default-ordered set, then sliced - what the two
 * paginated sites returned before this ticket.
 */
describe("ticket 70: the bounded two-block page equals the repartitioned page", () => {
  // PostgreSQL's default placement of the LEFT JOIN NULL: LAST ascending, FIRST descending.
  const pgOrder = (rows: R[], d: "asc" | "desc") => {
    const m = rows.filter(missing);
    const p = rows.filter((r) => !missing(r));
    return d === "asc" ? [...p, ...m] : [...m, ...p];
  };
  const world = (m: number, p: number) => ({
    // Each block already in the site's orderBy order (the database decides it, alike on both engines).
    missingBlock: Array.from({ length: m }, (_, i) => row(`n${i + 1}`, null)),
    presentBlock: Array.from({ length: p }, (_, i) => row(`p${String(i + 1).padStart(2, "0")}`, `B${String(i + 1).padStart(2, "0")}`)),
  });
  const run = async (m: number, p: number, skip: number, take: number, d: "asc" | "desc") => {
    const { missingBlock, presentBlock } = world(m, p);
    const fetched: Array<{ block: string; slice: BlockSlice; got: number }> = [];
    const page = await pageAcrossMissingRelation<R>({
      skip,
      take,
      missingCount: m,
      totalCount: m + p,
      direction: d,
      fetchBlock: async (block, slice) => {
        const src = block === "missing" ? missingBlock : d === "asc" ? presentBlock : [...presentBlock].reverse();
        const got = src.slice(slice.skip, slice.skip + slice.take);
        fetched.push({ block, slice, got: got.length });
        return got;
      },
    });
    const presentInPgOrder = d === "asc" ? presentBlock : [...presentBlock].reverse();
    const reference = mongoMissingRelationOrder(pgOrder([...presentInPgOrder, ...missingBlock], d), missing, d).slice(skip, skip + take);
    return { page: ids(page), reference: ids(reference), rowsRead: fetched.reduce((a, f) => a + f.got, 0), fetched };
  };

  // The ticket's matrix, M = 3 missing, 4 present, take 2: s < M, s straddling M, s = M, s > M,
  // the last partial page, s beyond the total; plus the empty and the all-missing block.
  const cases: Array<[string, number, number, number, number, Record<"asc" | "desc", string[]>]> = [
    ["page wholly inside the missing block (s < M)", 3, 4, 0, 2, { asc: ["n1", "n2"], desc: ["p04", "p03"] }],
    ["page straddling the boundary (s < M < s + take)", 3, 4, 2, 2, { asc: ["n3", "p01"], desc: ["p02", "p01"] }],
    ["page starting exactly at the boundary (s = M)", 3, 4, 3, 2, { asc: ["p01", "p02"], desc: ["p01", "n1"] }],
    ["page wholly after the boundary (s > M)", 3, 4, 4, 2, { asc: ["p02", "p03"], desc: ["n1", "n2"] }],
    ["the last, partial page", 3, 4, 6, 2, { asc: ["p04"], desc: ["n3"] }],
    ["skip beyond the total", 3, 4, 9, 2, { asc: [], desc: [] }],
    ["empty missing block", 0, 4, 1, 2, { asc: ["p02", "p03"], desc: ["p03", "p02"] }],
    ["all-missing block", 3, 0, 1, 2, { asc: ["n2", "n3"], desc: ["n2", "n3"] }],
    ["nothing matches", 0, 0, 0, 10, { asc: [], desc: [] }],
  ];
  for (const [name, m, p, skip, take, expected] of cases) {
    for (const d of ["asc", "desc"] as const) {
      it(`${d}: ${name} - exact page, equal to the repartition, at most take rows read`, async () => {
        const r = await run(m, p, skip, take, d);
        expect(r.page).toEqual(expected[d]);
        expect(r.page).toEqual(r.reference);
        expect(r.rowsRead).toBe(r.page.length);
        expect(r.rowsRead).toBeLessThanOrEqual(take);
      });
    }
  }

  it("exhaustively: every (M, P, skip, take) up to 5 x 5 x 12 x 7, both directions, equals the repartition", async () => {
    let checked = 0;
    for (let m = 0; m <= 5; m++)
      for (let p = 0; p <= 5; p++)
        for (let skip = 0; skip <= 11; skip++)
          for (let take = 1; take <= 7; take++)
            for (const d of ["asc", "desc"] as const) {
              const r = await run(m, p, skip, take, d);
              expect(r.page, `M=${m} P=${p} skip=${skip} take=${take} ${d}`).toEqual(r.reference);
              expect(r.rowsRead).toBeLessThanOrEqual(take);
              expect(r.fetched.every((f) => f.slice.take > 0)).toBe(true);
              checked++;
            }
    expect(checked).toBe(6 * 6 * 12 * 7 * 2);
  });

  it("plans the ticket's slices exactly (ascending: missing block first)", () => {
    expect(missingRelationPagePlan({ skip: 2, take: 2, missingCount: 3, totalCount: 7, direction: "asc" })).toEqual({
      first: "missing",
      missing: { skip: 2, take: 1 },
      present: { skip: 0, take: 1 },
    });
    expect(missingRelationPagePlan({ skip: 5, take: 2, missingCount: 3, totalCount: 7, direction: "asc" })).toEqual({
      first: "missing",
      missing: { skip: 0, take: 0 },
      present: { skip: 2, take: 2 },
    });
    expect(missingRelationPagePlan({ skip: 3, take: 2, missingCount: 3, totalCount: 7, direction: "desc" })).toEqual({
      first: "present",
      missing: { skip: 0, take: 1 },
      present: { skip: 3, take: 1 },
    });
  });

  it("a missing count above the total (a concurrent write between the counts) never plans a negative slice", () => {
    const plan = missingRelationPagePlan({ skip: 0, take: 5, missingCount: 4, totalCount: 2, direction: "desc" });
    expect(plan.present).toEqual({ skip: 0, take: 0 });
    expect(plan.missing).toEqual({ skip: 0, take: 5 });
  });
});

/*
 * Ticket 70 review follow-up (ticket 95's PR): a non-finite `take` or `skip` is a caller bug, not an
 * empty page. Before, `take: NaN` planned NaN slices whose `> 0` test is false, so both blocks were
 * skipped and the page came back EMPTY with no error.
 */
describe("ticket 70 review: a non-finite take or skip is refused loudly", () => {
  const base = { skip: 0, take: 2, missingCount: 3, totalCount: 7, direction: "asc" as const };
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    it(`take ${bad} throws a RangeError naming take`, () => {
      expect(() => missingRelationPagePlan({ ...base, take: bad })).toThrow(RangeError);
      expect(() => missingRelationPagePlan({ ...base, take: bad })).toThrow(/take/);
    });
    it(`skip ${bad} throws a RangeError naming skip`, () => {
      expect(() => missingRelationPagePlan({ ...base, skip: bad })).toThrow(/skip/);
    });
  }
  it("pageAcrossMissingRelation rejects before fetching anything", async () => {
    let fetched = 0;
    await expect(
      pageAcrossMissingRelation({
        ...base,
        take: Number.NaN,
        fetchBlock: async () => {
          fetched++;
          return [];
        },
      }),
    ).rejects.toThrow(RangeError);
    expect(fetched).toBe(0);
  });
  it("finite values are planned exactly as before", () => {
    expect(missingRelationPagePlan({ ...base, take: 2.9 })).toEqual(missingRelationPagePlan({ ...base, take: 2 }));
  });
});
