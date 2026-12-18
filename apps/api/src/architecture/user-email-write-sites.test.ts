import { describe, expect, it } from "vitest";
import type { SourceFile } from "./code-check";
import { siteKey, userEmailWriteSites } from "./user-email-write-sites";
import { readSourceFiles } from "./load-repo";

/**
 * THE COUNT OF PLACES THAT CAN WRITE A LOGIN ADDRESS, AND THE PROOF THAT THE COUNT CAN COUNT.
 *
 * The owner, 23 November 2026, 22:35: *"A completeness claim is a measurement, and a regex is not a
 * measurement... to claim 'all N sites', plant an N+1th and prove the method finds it. A sweep that
 * cannot find a site you planted has not counted anything."*
 *
 * He is answering two of my misses in one day. I told him the owner's e-mail was not writable by an
 * administrator and that "exactly ONE" route writes an address. Both were wrong, and a login address
 * stayed administrator-writable a day longer than it needed to, because my sweep was a regex that
 * anchored `email:` at the start of a line - so it skipped `...(email !== undefined && { email: ... })`
 * and `data: updateData`.
 *
 * This file is the answer. The list below is the whole set, and **the plants below prove the method
 * finds a site it has not seen before** - including, by name, the two shapes that beat the regex.
 * The list may only SHRINK: a new way to write a login address fails here until somebody has read it
 * against the rule that the address is the login identity.
 */

const files = readSourceFiles();

/**
 * Every site that can write `User.email`, each with why it is allowed to.
 *
 * I WROTE THIS LIST FROM MEMORY FIRST AND THE SWEEP CAUGHT ME: eleven sites were missing and two I
 * had listed did not exist (I wrote `owner-login.controller.ts` where the write is in
 * `owner-login.service.ts`, and listed a `user-invitation.service.ts` create that is not there - it
 * writes only a password hash). That is the same fault as the regex, one layer up, and it is the
 * reason this list is checked by a test instead of being prose in a commit message.
 *
 * ALMOST EVERY ENTRY IS A CREATE, and that is the shape of the rule: an address is chosen when a
 * login is made and is not moved afterwards. The two company-facing UPDATES that used to write one
 * both dropped it on 23 November - they refuse a changed address now - and their absence is asserted
 * below rather than trusted.
 */
const ALLOWED: Record<string, string> = {
  // ---- creation: the address is chosen once, with the login ----
  "src/controller/admin/owner/OwnerController.ts | create":
    "An owner's login. `updateOwner` writes name, phone and isActive only, with ADR-026 beside it.",
  "src/controller/admin/user/CompanyUsers.Controller.ts | create":
    "A company user, by an administrator of that company.",
  "src/controller/admin/utility/UtilityCompanyUsersController.ts | create":
    "A service-provider admin.",
  "src/controller/admin/utility/UtilityCompanyController.ts | create":
    "The service-provider company's own first admin, made with the company.",
  "src/controller/admin/branch/BranchUsers.Controller.ts | create":
    "A branch user.",
  "src/areas/hr/people/infrastructure/prisma-people.ts | create":
    "An employee's login, when HRM is asked to make one. (The employee's own contact `email` is a different column on a different model.)",
  "src/areas/pm/tenants/infrastructure/tenant-handlers.ts | create":
    "A tenant's login, when one is asked for.",
  "src/areas/platform/owner-login/owner-login.service.ts | create":
    "An owner login issued by platform. NOTE: the write is in the SERVICE - I first listed the controller, which writes none.",
  "src/controller/global/company/CompanyController.ts | create":
    "A client company's first administrator, made with the company at registration.",
  "src/controller/global/user/UserController.ts | create":
    "Any user, by platform staff.",

  // ---- seeds and the demo: not reachable from any request ----
  "src/prisma/seed.ts | upsert":
    "The seed. Not reachable from a request; it is how an empty database gets its first login.",
  "src/prisma/demo-company.ts | create":
    "The demo company's people (four sites in this file). Not reachable from a request. The owner has ruled the demo should run, so this file stays.",

  // ---- an update the owner ruled on, kept deliberately ----
  "src/controller/global/user/UserController.ts | update":
    "The platform's own update, and the owner kept it on purpose (23 November, 22:35, item 4): 'A client who typed their address wrong at setup is a real support call, and removing our own ability to fix it helps nobody.' GLOBAL_ADMIN only. It lower-cases what it writes, because this route is where the mixed-case rows came from. It is to be audited with a REQUIRED reason, and to notify both the old and the new address once platform e-mail exists. (It was called 'the only remaining update' until #214 found a second one that had been hidden from this sweep - OPEN_WITH_THE_OWNER below.)",
};

/**
 * Sites that write a login address and are NOT allowed: open with the owner. Each is preserved only because Phase 2
 * preserves behaviour, and stays here until he rules. It is not on ALLOWED, and the test below keeps the two apart.
 */
const OPEN_WITH_THE_OWNER: Record<string, string> = {
  // #214 (P2-17): NOT NEW - moved. EmployeeController.ts syncEmployeeUser has rewritten a staff login's address on every
  // staff edit since before this sweep existed (`prisma.user.update({ where, data })`), and the sweep never saw it: it
  // read only `key: value` properties of the call's argument, and that call passed `data` as a SHORTHAND property (the
  // sweep reads shorthand now - PLANT 6). The port spells it `data: update`.
  "src/areas/hr/people/infrastructure/prisma-people.ts | update":
    "OPEN WITH THE OWNER, NOT ALLOWED (#214). A Company ADMIN editing a staff member who has a login writes the login's name, email (the staff member's, trimmed), role and isActive - so a Company ADMIN can move a login address, which the two company-facing user updates (CompanyUsers, UtilityCompanyUsers) stopped doing on 23 November. Preserved for parity with Express (EmployeeController.ts, syncEmployeeUser) pending his decision: refuse a changed address as CompanyUsers and UtilityCompanyUsers do, or keep it.",
};

/**
 * A planted file, on its own. NOT appended to the 675-file corpus, and the reason is worth stating:
 * `userEmailWriteSites` walks each file independently - there is no cross-file state and no import
 * resolution - so the corpus cannot change whether a site in the planted file is found. Including it
 * made every plant re-parse the whole tree, and PLANT 5, which plants five times, took 14s and blew
 * the 5s default timeout. That was a TIMEOUT reported as a failing plant, which is exactly the
 * confusion the owner warns about: "a plant that fails to apply is indistinguishable from a guard
 * that holds". So the plants are fast and the two COUNT tests below use the real corpus.
 */
const planted = (text: string): SourceFile[] => [{ path: "src/__plant__/planted-site.ts", text }];

const sitesIn = (fs: readonly SourceFile[]) =>
  userEmailWriteSites(fs).filter((s) => s.file === "src/__plant__/planted-site.ts");

describe("the sweep can count: a planted site is always found", { timeout: 120_000 }, () => {
  it("PLANT 1, THE SHAPE MY REGEX SKIPPED: `...(cond && { email })` mid-line after `&& {`", () => {
    // This is the exact write in CompanyUsers.Controller.ts that stayed open for a day.
    const hits = sitesIn(
      planted(
        "export async function plant(db: any, id: string, email?: string) {\n" +
          "  await db.user.update({ where: { id }, data: { name: 'x', ...(email !== undefined && { email: String(email).toLowerCase() }) } });\n" +
          "}\n",
      ),
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]!.certain).toBe(true);
    expect(hits[0]!.reason).toContain("email");
  });

  it("PLANT 2, THE OTHER SHAPE: a whole validated body handed over as `data`", () => {
    // `data: updateData` - no literal `email` anywhere, so no regex over source could ever see it.
    const hits = sitesIn(
      planted(
        "export async function plant(db: any, id: string, updateData: any) {\n" +
          "  await db.user.update({ where: { id }, data: updateData });\n" +
          "}\n",
      ),
    );
    expect(hits).toHaveLength(1);
    // It cannot be CERTAIN, and that is the design: "I could not tell" counts as "yes".
    expect(hits[0]!.certain).toBe(false);
    expect(hits[0]!.reason).toContain("cannot read");
  });

  it("PLANT 3: a spread of a variable", () => {
    const hits = sitesIn(
      planted(
        "export async function plant(db: any, id: string, body: any) {\n" +
          "  await db.user.update({ where: { id }, data: { ...body, isActive: true } });\n" +
          "}\n",
      ),
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]!.certain).toBe(false);
  });

  it("PLANT 4: shorthand `{ email }`, and a computed key", () => {
    expect(
      sitesIn(planted("export async function p(db: any, email: string) { await db.user.update({ data: { email } }); }\n")),
    ).toHaveLength(1);
    expect(
      sitesIn(planted("export async function p(db: any, k: string) { await db.user.update({ data: { [k]: 'x' } }); }\n")),
    ).toHaveLength(1);
  });

  it("PLANT 5: the other operations, not just `update`", () => {
    for (const op of ["create", "updateMany", "createMany", "upsert"]) {
      const hits = sitesIn(
        planted(`export async function p(db: any) { await db.user.${op}({ data: { email: 'a@b.test' } }); }\n`),
      );
      expect(hits, op).toHaveLength(1);
      expect(hits[0]!.operation, op).toBe(op);
    }
  });

  it("PLANT 6, THE SHAPE THAT HID A STAFF LOGIN'S ADDRESS (#214): shorthand `data`, `create`, `update`, and a spread argument", () => {
    // EmployeeController.ts's `prisma.user.update({ where, data })`: the sweep read only `key: value` properties of the
    // argument, so a shorthand `data` was never looked at and a real address write went uncounted.
    const shorthand = sitesIn(
      planted(
        "export async function plant(db: any, where: any, data: any) {\n" +
          "  await db.user.update({ where, data });\n" +
          "}\n",
      ),
    );
    expect(shorthand).toHaveLength(1);
    expect(shorthand[0]!.certain).toBe(false);
    expect(shorthand[0]!.reason).toContain("cannot read");
    for (const [op, args] of [["create", "{ create, update, where }"], ["upsert", "{ where, update, create }"], ["update", "{ ...args }"]] as const) {
      expect(
        sitesIn(planted(`export async function p(db: any, where: any, create: any, update: any, args: any) { await db.user.${op}(${args}); }\n`)),
        `${op}(${args})`,
      ).toHaveLength(1);
    }
    // And its control: a shorthand `where` beside a readable `data` with no address is still not a site.
    expect(sitesIn(planted("export async function p(db: any, where: any) { await db.user.update({ where, data: { name: 'x' } }); }\n"))).toHaveLength(0);
  });

  it("THE CONTROL: a write with no address is not a site, or the list would be noise", () => {
    expect(
      sitesIn(
        planted(
          "export async function p(db: any, id: string, name: string) {\n" +
            "  await db.user.update({ where: { id }, data: { name, isActive: true, phone: null } });\n" +
            "}\n",
        ),
      ),
    ).toHaveLength(0);
    // And a write to a DIFFERENT model is not a site either.
    expect(
      sitesIn(planted("export async function p(db: any) { await db.tenant.update({ data: { email: 'a@b.test' } }); }\n")),
    ).toHaveLength(0);
  });
});

describe("and the count itself", { timeout: 120_000 }, () => {
  it("every site that can write a login address is on the list, with a reason", () => {
    const sites = userEmailWriteSites(files);
    const unlisted = sites.filter((s) => !(siteKey(s) in ALLOWED) && !(siteKey(s) in OPEN_WITH_THE_OWNER));
    expect(
      unlisted,
      unlisted.length
        ? "A NEW PLACE CAN WRITE A LOGIN ADDRESS. The address is the login identity and the " +
          "destination of an invitation or a reset, so moving it is an account takeover unless " +
          "somebody has decided otherwise. Read it against that, then add it below with the reason:\n" +
          unlisted.map((s) => `  ${siteKey(s)}  (line ${s.line}) - ${s.reason}`).join("\n")
        : "",
    ).toEqual([]);
  });

  it("the list may only shrink: nothing on it is already gone", () => {
    const live = new Set(userEmailWriteSites(files).map(siteKey));
    const stale = [...Object.keys(ALLOWED), ...Object.keys(OPEN_WITH_THE_OWNER)].filter((k) => !live.has(k));
    expect(
      stale,
      stale.length
        ? "These are listed and no longer exist. A stale allowance is the W fault - a sentence in the " +
          "one place the check trusts, describing something that is not there:\n  " + stale.join("\n  ")
        : "",
    ).toEqual([]);
  });

  it("an open site is not an allowed one: no key is on both lists, and the open list is exactly what is waiting on the owner", () => {
    expect(Object.keys(OPEN_WITH_THE_OWNER).filter((k) => k in ALLOWED)).toEqual([]);
    // Shrinks when he rules (to ALLOWED if he keeps it, or off both lists when the write is gone). Never grows quietly.
    expect(Object.keys(OPEN_WITH_THE_OWNER)).toEqual(["src/areas/hr/people/infrastructure/prisma-people.ts | update"]);
  });

  it("NEITHER ROUTE THE OWNER'S ITEM WAS ABOUT CAN WRITE ONE ANY MORE", () => {
    // The two company-facing updates. Both refuse a changed address instead of writing it, and this
    // asserts the absence rather than trusting the commit message that claimed it.
    const live = new Set(userEmailWriteSites(files).map(siteKey));
    expect(live.has("src/controller/admin/user/CompanyUsers.Controller.ts | update")).toBe(false);
    expect(live.has("src/controller/admin/utility/UtilityCompanyUsersController.ts | update")).toBe(false);
  });
});
