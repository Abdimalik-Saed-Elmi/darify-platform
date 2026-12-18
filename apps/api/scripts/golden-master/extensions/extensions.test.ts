import { describe, expect, it } from "vitest";
// The pure registry only: importing ./index would reach the scenario and the app through its types, and the P2-04
// reach gate counts a test that does (./registry.ts says why).
import { addedByExtensionSteps, loaderProblems, registryProblems, STEP_REGISTRY, stepOutputProblems, type StepRegistration } from "./registry";

/** F3: the appended-steps registry, a step's own outputs, and how the landing gate reads a step the baseline predates. */

const step = (dir: string, files: string[], name = `step ${dir}`): StepRegistration => ({ name, dir, files });
const CORE = ["00-setup/changes.json", "01-invoice-generation/invoices.json", "05-alarms/posting-failures.json", "manifest.json"];
const C1 = step("06-c1-bank-deposit", ["deposits.json", "books-after.json"], "C1 bank deposit");

describe("golden-master appended steps (./extensions)", () => {
  it("holds the appended steps in merge order, #205's C1, #207's O1/H1 then #222's I1, and the registry refuses none of them", () => {
    expect(STEP_REGISTRY.map((s) => s.dir)).toEqual(["06-c1-bank-deposit", "07-o1-h1-ownership-handover", "08-i1-invoice-edit"]);
    expect(registryProblems(STEP_REGISTRY, new Set(CORE.map((f) => f.split("/")[0])))).toEqual([]);
  });

  it("refuses a registered step with no loader, and a loader with no registered step", () => {
    expect(loaderProblems([C1], ["06-c1-bank-deposit"])).toEqual([]);
    expect(loaderProblems([C1], [])).toEqual([expect.stringMatching(/no loader for "06-c1-bank-deposit"/)]);
    expect(loaderProblems([], ["06-c1-bank-deposit"])).toEqual([expect.stringMatching(/has no step in extensions\/registry.ts/)]);
  });

  it("refuses a registry with a core stage's directory, a shared or nested directory, no files, a duplicate or the step manifest", () => {
    const core = new Set(["00-setup", "05-alarms"]);
    expect(registryProblems([C1], core)).toEqual([]);
    expect(registryProblems([step("05-alarms", ["x.json"])], core)).toEqual([expect.stringMatching(/is a core stage's directory/)]);
    expect(registryProblems([C1, step("06-c1-bank-deposit", ["y.json"])], core)).toEqual([expect.stringMatching(/is already another step's/)]);
    expect(registryProblems([step("06/nested", ["x.json"])], core)).toEqual([expect.stringMatching(/not one plain path segment/)]);
    expect(registryProblems([step("06-x", [])], core)).toEqual([expect.stringMatching(/lists no file/)]);
    expect(registryProblems([step("06-x", ["a.json", "a.json"])], core)).toEqual([expect.stringMatching(/lists a file twice/)]);
    expect(registryProblems([step("06-x", ["manifest.json"])], core)).toEqual([expect.stringMatching(/lists manifest\.json, which run\.ts writes/)]);
    expect(registryProblems([step("06-x", ["../05-alarms/posting-failures.json"])], core)).toEqual([expect.stringMatching(/is not a relative path inside its dir/)]);
  });

  it("refuses a step's run that writes a file it did not register, or does not write one it did", () => {
    const out = (file: string) => ({ file, endpoint: "e", screen: "s", value: 1 });
    expect(stepOutputProblems(C1, [out("deposits.json"), out("books-after.json")])).toEqual([]);
    expect(stepOutputProblems(C1, [out("deposits.json"), out("books-after.json"), out("extra.json")])).toEqual([expect.stringMatching(/wrote extra\.json, which it does not register/)]);
    expect(stepOutputProblems(C1, [out("deposits.json")])).toEqual([expect.stringMatching(/registers books-after\.json and did not write it/)]);
  });

  describe("the landing gate (compare.ts)", () => {
    const withStep = [...CORE, "06-c1-bank-deposit/books-after.json", "06-c1-bank-deposit/deposits.json", "06-c1-bank-deposit/manifest.json"];

    it("ADDS a registered step's files when the baseline predates the step and the candidate holds exactly what it registers", () => {
      const { added, notes } = addedByExtensionSteps(CORE, withStep, [C1]);
      expect([...added.keys()].sort()).toEqual(["06-c1-bank-deposit/books-after.json", "06-c1-bank-deposit/deposits.json", "06-c1-bank-deposit/manifest.json"]);
      expect(notes).toEqual([]);
    });

    it("adds nothing for a directory no step registers - it is compared, so it differs", () => {
      expect(addedByExtensionSteps(CORE, withStep, []).added.size).toBe(0);
    });

    it("adds nothing of the directory when a registered file is missing or an unregistered one is there", () => {
      const missing = addedByExtensionSteps(CORE, withStep.filter((f) => !f.endsWith("deposits.json")), [C1]);
      expect(missing.added.size).toBe(0);
      expect(missing.notes).toEqual([expect.stringMatching(/missing: deposits\.json/)]);
      const extra = addedByExtensionSteps(CORE, [...withStep, "06-c1-bank-deposit/sneaked.json"], [C1]);
      expect(extra.added.size).toBe(0);
      expect(extra.notes).toEqual([expect.stringMatching(/not registered: sneaked\.json/)]);
      expect(addedByExtensionSteps(CORE, withStep.filter((f) => !f.endsWith("/manifest.json")), [C1]).added.size).toBe(0);
    });

    it("adds nothing once the baseline has the step: from then on its files are compared byte for byte", () => {
      expect(addedByExtensionSteps(withStep, withStep, [C1]).added.size).toBe(0);
      // and a baseline that has a file of the step the candidate lost is not excused either
      expect(addedByExtensionSteps(withStep, CORE, [C1]).added.size).toBe(0);
      expect(addedByExtensionSteps(["06-c1-bank-deposit/deposits.json", ...CORE], withStep, [C1]).added.size).toBe(0);
    });

    it("never adds a core file, whatever a step registers: every baseline has the core directories", () => {
      const lying = step("05-alarms", ["posting-failures.json", "new.json"]);
      expect(addedByExtensionSteps(CORE, [...CORE, "05-alarms/new.json", "05-alarms/manifest.json"], [lying]).added.size).toBe(0);
    });
  });
});
