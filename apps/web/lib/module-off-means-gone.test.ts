import { describe, expect, it } from "vitest";
import { moduleUseFor, type ModuleAccessData } from "@/app/dashboard/admin/module-access/_components/module-access-api";

/**
 * OFF MEANS GONE, AT BOTH LEVELS (the owner, PLATFORM.md section 4, and his note of 16 November
 * 2026, 05:10).
 *
 * `moduleUseFor` is the one answer the whole web side reads: the sidebar decides whether a business
 * line exists at all from it, and the route guard sends a typed URL back to the dashboard on it. So
 * these cases pin the two things his ruling turns on:
 *
 *   1. there are TWO answers and no third - "read only" is withdrawn, so no screen can be shown
 *      without its write actions;
 *   2. a user the administrator has not let in gets the SAME answer as a company that never bought
 *      the module - "a locked door is a locked door at every level, and a person who cannot use a
 *      screen is not helped by being shown where it would have been."
 */
const USER = "u1";
const data = (use: string, granted: boolean): ModuleAccessData =>
  ({
    modules: [{ capability: "assoc", name: "Association Management", currentUse: { use, reason: "X", warning: null } }],
    users: [{ id: USER, name: "Ayan", email: "a@x.test", role: "ADMIN", access: { assoc: { granted, explicit: true }, sales: { granted: false, explicit: false } } }],
  }) as unknown as ModuleAccessData;

describe("what the web asks about a switched module", () => {
  it("is full when the company has it and this user is in", () => {
    expect(moduleUseFor(data("full", true), USER, "assoc")).toBe("full");
  });

  it("is none when the company does not have it", () => {
    expect(moduleUseFor(data("none", true), USER, "assoc")).toBe("none");
  });

  it("is none when the company has it and this user was NOT let in - the same answer, deliberately", () => {
    expect(moduleUseFor(data("full", false), USER, "assoc")).toBe("none");
  });

  it("is none before the answer has arrived, so a line never flickers into view", () => {
    expect(moduleUseFor(undefined, USER, "assoc")).toBe("none");
    expect(moduleUseFor(data("full", true), undefined, "assoc")).toBe("none");
  });

  it("never answers read_only: there are two states and this is the one place that would show a third", () => {
    // A row still holding the withdrawn status reads as full on the API side; whatever arrives here,
    // the only answers this function can give are "full" and "none".
    const answers = new Set([
      moduleUseFor(data("full", true), USER, "assoc"),
      moduleUseFor(data("none", true), USER, "assoc"),
      moduleUseFor(data("read_only", true), USER, "assoc"),
    ]);
    expect([...answers].every((a) => a === "full" || a === "none")).toBe(true);
    expect(answers.has("read_only" as never)).toBe(false);
  });

  it("a module the company does not have is none for a user who was granted it earlier", () => {
    // The grant outlives the entitlement; the entitlement wins.
    expect(moduleUseFor(data("none", true), USER, "assoc")).toBe("none");
  });
});
