import { describe, expect, it } from "vitest";
import { MONGO_MISSING_RELATION, mongoMissingRelationOrder } from "./missing-relation-sort";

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
