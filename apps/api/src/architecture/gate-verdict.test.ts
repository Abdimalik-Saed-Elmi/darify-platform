import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * THE GATE'S OWN VERDICT, PROVED BY THE SUITE THE GATE RUNS.
 *
 * This file exists because of a sentence I wrote and could not stand behind. Commit `6e1e18c` claimed
 * "a plant proves that" of a guard with no plant, and an independent review found it; I fixed that
 * with plants E and F, and then introduced a NEW verdict value - exit 9 for a declared no-mongo run -
 * and proved it the same way the thing I had just condemned was proved: by hand, once, in a commit
 * message ("Verified on a real run, REAL EXIT: 9"). The gate's own prover cannot reach that path at
 * all, because every prover run passes `--only`, which refuses first.
 *
 * So the decision moved into `scripts/gate-verdict.js`, a pure function, and it is proved HERE -
 * inside the suite that `scripts/suite-shards.js` itself collects and runs. That satisfies the rule
 * the gate is judged by: **a plant counts only when the runner the gate uses runs it.** If this file
 * goes red the gate goes red, and no landing can be authorised while its own verdict logic is wrong.
 *
 * WHAT IT PINS, and each line is a fault that actually happened:
 *   - the two channels cannot disagree (they were `pass: true` with exit 9 for a day);
 *   - the exit value is not one Node already owns (9 is Node's "Invalid Argument", so a typo in
 *     NODE_OPTIONS - the standing remedy for this machine's memory ceiling - ran zero tests and
 *     exited 9);
 *   - a declared run and a narrowed run are not passes, and say why.
 */
const require_ = createRequire(import.meta.url);
const { gateVerdict, EXIT_NOT_WHOLE } = require_(
  path.resolve(__dirname, "../../scripts/gate-verdict.js"),
) as {
  gateVerdict: (a?: Record<string, unknown>) => { pass: boolean; exit: number; reason?: string };
  EXIT_NOT_WHOLE: number;
};

describe("the gate's verdict: one decision, two channels", () => {
  it("THE INVARIANT: exit is 0 if and only if pass is true", () => {
    const cases = [
      {},
      { noMongo: true, notTested: 30 },
      { broken: ["a shard went red"] },
      { coverage: ["a file ran nowhere"] },
      { only: "src/lib" },
      { broken: ["x"], noMongo: true },
      { only: "src/lib", noMongo: true },
      { coverage: ["y"], only: "src/lib", broken: ["z"], noMongo: true },
    ];
    for (const c of cases) {
      const v = gateVerdict(c);
      expect(v.exit === 0, `${JSON.stringify(c)} -> ${JSON.stringify(v)}`).toBe(v.pass);
    }
  });

  it("a declared no-mongo run is NOT a pass, and does not exit 0", () => {
    // It was `pass: true` with exit 9 for a day - one channel hardened, the other left saying green.
    const v = gateVerdict({ noMongo: true, notTested: 30 });
    expect(v.pass).toBe(false);
    expect(v.exit).toBe(EXIT_NOT_WHOLE);
    expect(v.reason).toContain("not a pass of the suite");
    expect(v.reason).toContain("30");
  });

  it("the not-whole exit value is NOT one Node already owns", () => {
    /*
     * Node uses 9 for "Invalid Argument": `node --bad-flag` and `NODE_OPTIONS=--bogus node` both
     * exit 9, measured on this machine. The first version of this used 9, and invited callers to
     * test for it - so a typo in NODE_OPTIONS would have read as a declared-skip pass having run
     * nothing at all. 1-13 are Node's reserved range; 2 is reserved by convention for shells.
     */
    for (const reserved of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) {
      expect(EXIT_NOT_WHOLE, `${reserved} is a value Node or the shell already uses`).not.toBe(reserved);
    }
    expect(EXIT_NOT_WHOLE).toBeGreaterThan(13);
    expect(EXIT_NOT_WHOLE).toBeLessThan(126); // 126/127 are the shell's "cannot execute"
  });

  it("a whole green run is the only pass", () => {
    const v = gateVerdict({});
    expect(v).toEqual({ pass: true, exit: 0, reason: undefined });
  });

  it("a broken shard outranks the declaration: a red run is red, not 'not whole'", () => {
    const v = gateVerdict({ broken: ["rest 1/5: exit 1"], noMongo: true });
    expect(v.exit).toBe(1);
    expect(v.reason).toContain("rest 1/5");
  });

  it("a narrowed run is never a pass", () => {
    const v = gateVerdict({ only: "src/lib", noMongo: true });
    expect(v.pass).toBe(false);
    expect(v.exit).toBe(1);
    expect(v.reason).toContain("narrowed suite is never a pass");
  });

  it("A REAL FAULT OUTRANKS THE NARROWING HATCH, and the order is what makes the proof honest", () => {
    /*
     * This is the ordering a peer session's finding forced, and it is not cosmetic. `only` used to be
     * checked FIRST, so every plant in the gate's own prover - which always passes `--only` - saw a
     * refusal caused by the hatch, never by its plant. The prover's `exit === 1` was a tautology:
     * delete the gate's refusal-on-fault branch and it still reported "PLANTS CAUGHT: 5 of 5".
     * With the fault first, the refusal carries the fault's own text, so the prover can assert WHY it
     * was refused. Proved by deleting that branch: the prover now reports 0 of 5.
     */
    const v = gateVerdict({ broken: ["rest 1/1: a shard went red"], only: "src/lib", noMongo: true });
    expect(v.exit).toBe(1);
    expect(v.reason).toContain("a shard went red");
    expect(v.reason).not.toContain("narrowed suite");
  });

  it("a coverage hole is refused with its own text, not the hatch's", () => {
    const v = gateVerdict({ coverage: ["3 test files ran in NO shard"], only: "src/lib" });
    expect(v.exit).toBe(1);
    expect(v.reason).toContain("ran in NO shard");
    expect(v.reason).not.toContain("narrowed suite");
  });
});
