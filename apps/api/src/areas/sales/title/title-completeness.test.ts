import { describe, expect, it } from "vitest";
import { COMPLETENESS_WEIGHTS, scoreTitleChain, type ChainForScore } from "./title-completeness";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const id = (n: string) => ({ nationalId: `SO${n}0000` });

function full(): ChainForScore {
  return {
    latitude: 2.05,
    longitude: 45.32,
    coordinateAccuracyM: 5,
    coordinateDecimals: 5,
    plotNumber: "12",
    links: [
      { id: "l1", sequence: 1, ownerName: "First Invented", owner: id("1"), acquiredOn: d("1998-01-01"), relinquishedOn: d("2010-03-01") },
      { id: "l2", sequence: 2, ownerName: "Second Invented", owner: id("2"), acquiredOn: d("2010-03-10"), relinquishedOn: null },
    ],
    evidence: [
      { kind: "SALE_DEED", linkId: "l2", documentId: "doc1" },
      { kind: "WITNESS", linkId: "l2", documentId: "doc2", person: id("3") },
      { kind: "WITNESS", linkId: "l2", documentId: "doc3", person: id("4") },
      { kind: "ELDERS_APPROVAL", documentId: "doc4" },
      { kind: "MUNICIPAL_APPROVAL", documentId: "doc5" },
      { kind: "TAX_RECEIPT", documentId: "doc6", issuedOn: d("2024-02-01") },
    ],
  };
}

describe("completeness score", () => {
  it("weights sum to 100", () => {
    expect(Object.values(COMPLETENESS_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });
  it("an empty chain scores 0 and lists everything missing", () => {
    for (const r of [scoreTitleChain(null), scoreTitleChain({ links: [], evidence: [] })]) {
      expect(r.score).toBe(0);
      expect(r.grade).toBe("NO_EVIDENCE");
      expect(r.missing).toHaveLength(12);
      expect(r.checks.every((c) => !c.met && c.earned === 0)).toBe(true);
    }
  });
  it("coordinates that are not location evidence (round 7 N-1: precision unrecorded, too coarse, or accuracy worse than 15 m) earn nothing, and the gap is named", () => {
    const coarse = full();
    coarse.coordinateDecimals = 2;
    expect(scoreTitleChain(coarse).score).toBe(95);
    expect(scoreTitleChain(coarse).missing).toEqual(["The coordinates do not count as location evidence: coordinate precision too coarse (2 decimal places; at least 4 are needed)."]);
    const unrecorded = full();
    unrecorded.coordinateDecimals = null;
    expect(scoreTitleChain(unrecorded).missing).toEqual(["The coordinates do not count as location evidence: coordinate precision not recorded."]);
    const absent = full();
    delete absent.coordinateDecimals;
    expect(scoreTitleChain(absent).score).toBe(95);
    const inaccurate = full();
    inaccurate.coordinateAccuracyM = 20;
    expect(scoreTitleChain(inaccurate).missing).toEqual(["The coordinates do not count as location evidence: coordinate accuracy (20 m) worse than 15 m."]);
    const exact = full();
    exact.coordinateDecimals = 4;
    exact.coordinateAccuracyM = 15;
    expect(scoreTitleChain(exact).score).toBe(100);
  });
  it("a full chain scores 100 with nothing missing", () => {
    const r = scoreTitleChain(full());
    expect(r.missing).toEqual([]);
    expect(r.score).toBe(100);
    expect(r.grade).toBe("WELL_EVIDENCED");
  });
  it("a partial chain: the score is the sum of the checks met, and it says exactly what is missing", () => {
    const c = full();
    c.evidence = c.evidence.filter((e) => !(e.kind === "WITNESS" && e.documentId === "doc3")); // one witness only
    c.evidence = c.evidence.filter((e) => e.kind !== "MUNICIPAL_APPROVAL");
    c.links[1].acquiredOn = d("2011-06-01"); // a 15-month gap
    c.latitude = null;
    c.longitude = null;
    const r = scoreTitleChain(c);
    expect(r.score).toBe(100 - 5 - 10 - 10 - 5);
    expect(r.missing).toEqual([
      "The chain breaks between First Invented to Second Invented (457 days gap).",
      "Fewer than 2 identified witnesses for the transfer to: Second Invented.",
      "No municipal approval with a document.",
      "No coordinates.",
    ]);
    expect(r.checks.reduce((s, x) => s + x.earned, 0)).toBe(r.score);
  });
  it("a witness without an identity number, approval without a file and an old tax receipt do not count", () => {
    const c = full();
    c.evidence = c.evidence.map((e) => (e.kind === "WITNESS" && e.documentId === "doc3" ? { ...e, person: { nationalId: "n/a" } } : e));
    c.evidence = c.evidence.map((e) => (e.kind === "ELDERS_APPROVAL" ? { ...e, documentId: null } : e));
    c.evidence = c.evidence.map((e) => (e.kind === "TAX_RECEIPT" ? { ...e, issuedOn: d("2009-01-01") } : e));
    const r = scoreTitleChain(c);
    expect(r.checks.filter((x) => !x.met).map((x) => x.key)).toEqual(["WITNESSES", "ELDERS_APPROVAL", "TAX_RECEIPT"]);
    expect(r.score).toBe(75);
    expect(r.grade).toBe("PARTLY_EVIDENCED");
  });
  it("is deterministic: the same chain gives the same result in any order", () => {
    const b = full();
    b.evidence.reverse();
    b.links.reverse();
    expect(scoreTitleChain(b)).toEqual(scoreTitleChain(full()));
  });
});

// ----- brief 17 (owner's ruling): the company has no national ID and never will -----
describe("the Company itself as an owner is never marked down for a missing identity number", () => {
  const COMPANY_NAME = "Hamar Homes";
  const noId = { id: "p-co", nationalId: null, passportNumber: null };

  /** The full chain with the current owner (the seller) replaced by `owner`. */
  function withCurrentOwner(owner: NonNullable<ChainForScore["links"][number]["owner"]>, extra: Partial<ChainForScore["links"][number]> = {}): ChainForScore {
    const c = full();
    c.links[1] = { ...c.links[1], ownerName: COMPANY_NAME, owner, ...extra };
    return c;
  }
  const identified = (r: ReturnType<typeof scoreTitleChain>) => r.checks.find((x) => x.key === "OWNERS_IDENTIFIED")!;

  it("a chain owned by the Company (its Person marked isCompanySelf) scores what it would with an owner who has an ID", () => {
    const withId = scoreTitleChain(withCurrentOwner({ id: "p-human", ...id("9") }));
    const company = scoreTitleChain(withCurrentOwner({ ...noId, isCompanySelf: true }));
    expect(withId.score).toBe(100);
    expect(company.score).toBe(withId.score);
    expect(company.grade).toBe(withId.grade);
    expect(identified(company)).toMatchObject({ met: true, earned: 10, missing: null });
    expect(company.missing.join(" ")).not.toContain(COMPANY_NAME);
    expect(company.missing.join(" ")).not.toContain("No identity number");
  });

  it("the link's own companySelf mark is enough too, with or without the Person's flag", () => {
    expect(scoreTitleChain(withCurrentOwner(noId, { companySelf: true })).score).toBe(100);
    expect(scoreTitleChain(withCurrentOwner({ ...noId, isCompanySelf: false }, { companySelf: true })).score).toBe(100);
  });

  it("a human owner with no identity number is still marked down, and named", () => {
    const human = scoreTitleChain(withCurrentOwner({ ...noId, isCompanySelf: false }));
    expect(human.score).toBe(90);
    expect(identified(human)).toMatchObject({ met: false, earned: 0, missing: `No identity number for: ${COMPANY_NAME}.` });
    // No flag at all (a chain read before the flag existed) is a human owner.
    expect(scoreTitleChain(withCurrentOwner(noId)).score).toBe(90);
    expect(scoreTitleChain(withCurrentOwner(noId, { companySelf: false })).score).toBe(90);
  });

  it("with the Company and a human with no ID on one chain, only the human is named", () => {
    const c = full();
    c.links[0] = { ...c.links[0], ownerName: "First Invented", owner: { id: "p-1", nationalId: null, isCompanySelf: false } };
    c.links[1] = { ...c.links[1], ownerName: COMPANY_NAME, owner: { ...noId, isCompanySelf: true } };
    expect(identified(scoreTitleChain(c)).missing).toBe("No identity number for: First Invented.");
  });

  it("the Company is not asked for a number even when it is the only owner", () => {
    const c: ChainForScore = { links: [{ id: "l1", sequence: 1, ownerName: COMPANY_NAME, owner: { ...noId, isCompanySelf: true }, acquiredOn: d("2026-01-10"), relinquishedOn: null }], evidence: [] };
    expect(identified(scoreTitleChain(c)).met).toBe(true);
  });
});
// ----- end brief 17 -----
