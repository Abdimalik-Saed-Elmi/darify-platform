import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Response } from "express";

/**
 * "AUDITED: WHO, WHEN" - the company's own dashboard colours (the owner, 18 November 2026, 21:10 §3,
 * items O and P).
 *
 * THE AUDIT ROW ALREADY EXISTED and is not new work: the company-profile PUT has always written one
 * through `createAuditLog`, the project's own audit writer (src/lib/audit-log-writer.ts), and a
 * colour save goes through that handler like any other profile change. What did not exist was a test
 * behind the claim - so this is the test, not a second audit mechanism. It pins, on the real handler:
 *   - WHO: the actor's id, name, e-mail and role, from the request's user;
 *   - WHEN: the row's own timestamp;
 *   - WHAT IT WAS: `oldData` carries the pair that is being replaced, so a colour can be traced back;
 *   - and that a RESET (two nulls) is audited the same way, since that is a change to the colours too.
 *
 * It also pins the two facts item P's cache key rests on, which are the API's half of that key:
 *   - a colour save MOVES `Company.updatedAt` (there is no second theme stamp to keep in step);
 *   - the accepted input is exactly two colours, so there is nowhere for a chosen foreground to be
 *     stored even if somebody sent one ("the readable foreground is computed, never chosen").
 *
 * The in-memory client stands in for the global prisma, as src/controller/admin/association/
 * building-attachment-audit.test.ts does.
 */

const h = vi.hoisted(() => ({ db: null as unknown as import("@/test-support/fake-prisma").FakePrisma }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy({}, { get: (_t, prop) => (h.db.asGlobalClient as unknown as Record<string | symbol, unknown>)[prop] }),
}));

import { FakePrisma } from "@/test-support/fake-prisma";
import { makeUpdateCompanyProfile } from "./CompanyProfileController";
import { COMPANY_SELECT_FOR_PDF } from "@/utils/pdf-settings";

const ACTOR = {
  id: "665f0000000000000000a001",
  email: "amina@dayax.test",
  role: "ADMIN",
  name: "Amina Yusuf",
};

/** Brief 15 A's time-zone guard. A colour save sends no zone, so this must never be consulted. */
let postingReads = 0;
const ports = {
  hasPostings: async () => {
    postingReads += 1;
    return false;
  },
};

let companyId: string;

function save(body: object) {
  const handler = makeUpdateCompanyProfile(ports);
  let status = 200;
  let out: { success: boolean; data?: Record<string, unknown>; code?: string; error?: string } = { success: false };
  const res = {
    status(c: number) {
      status = c;
      return res;
    },
    json(b: typeof out) {
      out = b;
      return res;
    },
  };
  const req = {
    user: { ...ACTOR, companyId },
    body,
    params: {},
    query: {},
    ip: "10.0.0.7",
    get: (header: string) => (header === "User-Agent" ? "vitest" : undefined),
  };
  return Promise.resolve(handler(req as never, res as unknown as Response)).then(() => ({ status, body: out }));
}

const audits = () => h.db.all("auditLog").filter((a) => a.entityType === "COMPANY");
const company = () => h.db.all("company").find((c) => c.id === companyId)!;

beforeEach(() => {
  postingReads = 0;
  h.db = new FakePrisma({ schema: true });
  companyId = h.db.seed("company", {
    name: "Dayax Property",
    isDeleted: false,
    // The column defaults, which mean "nobody chose" (lib/company-colours.ts, isColumnDefaultPair).
    primaryColor: "#000000",
    secondaryColor: "#FFFFFF",
  }).id as string;
});

describe("a company's dashboard colours are audited: who, when", () => {
  it("writes one audit row naming the person, the time, and the pair that was replaced", async () => {
    // The in-memory client has its own monotonic clock (FakePrisma.now), so "when" is read against
    // that clock and not against the wall: the row is stamped, and stamped after the company was.
    const seededAt = (company().createdAt as Date).getTime();
    const res = await save({ primaryColor: "#0e7490", secondaryColor: "#fbbf24" });
    expect(res.status).toBe(200);
    expect(company()).toMatchObject({ primaryColor: "#0e7490", secondaryColor: "#fbbf24" });

    expect(audits()).toHaveLength(1);
    const row = audits()[0];
    // WHO
    expect(row).toMatchObject({
      action: "UPDATE",
      entityType: "COMPANY",
      entityId: companyId,
      companyId,
      userId: ACTOR.id,
      userName: ACTOR.name,
      userEmail: ACTOR.email,
      userRole: ACTOR.role,
      ipAddress: "10.0.0.7",
      userAgent: "vitest",
    });
    // WHEN
    const at = row.timestamp as Date;
    expect(at).toBeInstanceOf(Date);
    expect(at.getTime()).toBeGreaterThan(seededAt);
    expect((row.createdAt as Date).getTime()).toBeGreaterThan(seededAt);
    // WHAT IT WAS, AND WHAT IT IS
    expect(row.oldData).toMatchObject({ primaryColor: "#000000", secondaryColor: "#FFFFFF" });
    expect(row.newData).toMatchObject({ primaryColor: "#0e7490", secondaryColor: "#fbbf24" });
    expect((row.metadata as { updatedFields: string[] }).updatedFields.sort()).toEqual([
      "primaryColor",
      "secondaryColor",
    ]);
  });

  it("audits a reset to the default against what it was, so the colour can be traced back", async () => {
    await save({ primaryColor: "#0e7490", secondaryColor: "#fbbf24" });
    const res = await save({ primaryColor: null, secondaryColor: null });
    expect(res.status).toBe(200);
    expect(company()).toMatchObject({ primaryColor: null, secondaryColor: null });

    expect(audits()).toHaveLength(2);
    expect(audits().map((a) => [(a.oldData as Record<string, unknown>).primaryColor, (a.newData as Record<string, unknown>).primaryColor])).toEqual([
      ["#000000", "#0e7490"],
      ["#0e7490", null],
    ]);
    expect(audits()[1].userId).toBe(ACTOR.id);
    // Two changes, in the order they happened: the second row is stamped after the first.
    expect((audits()[1].timestamp as Date).getTime()).toBeGreaterThan((audits()[0].timestamp as Date).getTime());
  });

  it("does not consult the time-zone lock: a colour save sends no zone", async () => {
    await save({ primaryColor: "#0e7490", secondaryColor: "#fbbf24" });
    expect(postingReads).toBe(0);
  });
});

describe("the storage item P's cache key rests on", () => {
  it("moves Company.updatedAt, which is the second half of the key", async () => {
    // "Cache key = companyId + the theme's updatedAt." The stamp is the record's own @updatedAt:
    // two hex values + updatedAt on the company record, and no second timestamp to forget to move.
    // Measured against the same clock the row was written with (the seed stamps createdAt; Prisma's
    // own @updatedAt is what the save moves, which is why a seeded row has none yet).
    const was = (company().createdAt as Date).getTime();
    expect(company().updatedAt).toBeUndefined();
    await save({ primaryColor: "#0e7490", secondaryColor: "#fbbf24" });
    const moved = company().updatedAt as Date;
    expect(moved).toBeInstanceOf(Date);
    expect(moved.getTime()).toBeGreaterThan(was);

    // And it moves AGAIN on the next colour change, so two saves are two different keys.
    await save({ primaryColor: "#7a1f3d", secondaryColor: "#2a9d8f" });
    expect((company().updatedAt as Date).getTime()).toBeGreaterThan(moved.getTime());
  });

  it("returns the moved updatedAt to the screen, which is what the save folds into the session", async () => {
    const res = await save({ primaryColor: "#0e7490", secondaryColor: "#fbbf24" });
    // app/dashboard/admin/settings/_components/DashboardColoursPanel.tsx passes this into
    // updateSession, so every other tab's key moves. Without it in the response there is nothing
    // to move it with.
    expect(res.body.data?.updatedAt).toEqual(company().updatedAt);
  });
});

/**
 * WHO MAY NAME THE COMPANY'S TWO COLOURS - a declared list, a scan, and a refusal that names the
 * site, in the shape src/architecture/money-writers.ts uses.
 *
 * WHY IT IS HERE. `src/controller/settings/ThemeColors.Controller.ts` was a SECOND writer of these
 * two columns: PUT, reset and GET handlers with their own hex validation, no contrast refusal, no
 * audit row, and - because it read `req.body.companyId` for a GLOBAL_ADMIN - a path to write
 * another company's colours. It was reachable from no route (nothing imported it, no router
 * mentioned it) and it was deleted on 19 November 2026. Nothing stopped it being written, and
 * nothing would stop the next one, so this list is what stops it: a file that names either column
 * and is not below fails, with a sentence saying what to do.
 *
 * It is a list of files, not of call sites, deliberately: it is small enough to read in one go and
 * it cannot be satisfied by a clever re-spelling.
 *
 * WHAT THE SCAN ACTUALLY MATCHES, said plainly because it is wider than the list's name suggests:
 * ANY MENTION of either column in a non-test .ts file, COMMENTS INCLUDED. That is over-inclusive,
 * and over-inclusive is the safe direction for a list whose job is that nothing arrives unnamed -
 * but it means **a file on this list is not necessarily a writer**, and two of the entries below are
 * here only for the comments that record what they deliberately no longer do. Each entry says which
 * kind it is, and that is the part to read. (The web's harness/colour-layers.mjs goes to the
 * opposite extreme and parses TypeScript so that a comment can never trip it; it is enforcing a
 * prohibition, where this is maintaining an inventory.)
 */
const COLOUR_SITES: Readonly<Record<string, string>> = {
  "src/controller/admin/setting/CompanyProfileController.ts":
    "WRITER - the company's own setting (PUT /admin/settings/company-profile). The two values, the audit row, and the updatedAt the dashboard's cache key is built from. Both values enter through colourField (src/areas/platform/company-colours.ts), which is where the shape, the lower-casing and the contrast refusal live.",
  "src/controller/global/company/CompanyController.ts":
    "WRITER - platform staff, at registration and on PUT /company/update/:id. Also the READ the platform's company list is drawn from: it returns the Company record whole, which is how the list shows each client's colour without a second route.",
  "src/controller/auth/AuthController.ts":
    "READ - the company context the dashboard is served with (login and GET /auth/profile), through COMPANY_AUTH_SELECT and formatCompanyForClient. This is the one place the dashboard reads its own theme from.",
  "src/validation/global/CompanyValidation.ts":
    "A VALIDATOR, NOT A WRITER - the schema both platform routes parse with. It used to carry its own regex, which took three-digit hex and never lower-cased, so platform staff could register a client with #fff: it stored, the client's dashboard painted the default for ever, and their settings screen told THEM their colours 'are not written as a color'. That was queue item X. Since the owner's ruling of 19 November 2026, 06:30, section 4, both fields are colourField from src/areas/platform/company-colours.ts - the same door as the company's own setting: six digits, stored lower-cased, measured for contrast.",
  "src/controller/admin/setting/PdfSettingsController.ts":
    "NEITHER READS NOR SELECTS THEM: on this list only for the comment that records why. It used to fall back to these two when no PDF colour was set, and that went on 19 November 2026 because a document colour is painted on an invoice, including the amount-due line, while the dashboard pair is refused only on the screen. It then still SELECTED the two columns into a company object nothing read - harmless, and an invitation, since the next person wanting a brand colour here would have found the pair already in scope. The select is gone too.",
  "src/utils/pdf-settings.ts":
    "NEITHER READS NOR SELECTS THEM, and this was the dangerous half: on this list only for the two comments that record it. Both the form pre-fill and the resolved document context used to fall through to the dashboard pair, and the resolver is the one that paints the amount-due line; both now go to the baseline, the shared company select no longer asks for the columns at all, and the resolver has its own red test because the three pre-fill cases could not catch it. Kept named so a change to the pair's meaning is still known to reach what a company sends out.",
  "src/prisma/demo-company.ts":
    "The demo company's own chosen pair, so the seeded dashboard is a company that HAS chosen rather than one on the default.",
};

describe("the company's two colours have one writer each, and no third", () => {
  const root = path.resolve(__dirname, "..", "..", "..", "..");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "dist") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".ts") && !/\.test\.ts$/.test(entry.name)) files.push(full);
    }
  };
  walk(path.join(root, "src"));

  // Reads every source file. It timed out at the default five seconds (7.8s) on 23 November 2026 on
  // a machine that was also running the gate, with nothing wrong: a timeout is not a finding.
  it("names every file that touches primaryColor or secondaryColor, with what it is for", { timeout: 120_000 }, () => {
    const found = files
      .filter((f) => /\b(primaryColor|secondaryColor)\b/.test(fs.readFileSync(f, "utf8")))
      .map((f) => path.relative(root, f).replace(/\\/g, "/"))
      .sort();
    const declared = Object.keys(COLOUR_SITES).sort();
    const added = found.filter((f) => !declared.includes(f));
    const gone = declared.filter((f) => !found.includes(f));
    expect(
      added,
      `${added.join(", ")} names the company's dashboard colours and is not on COLOUR_SITES in this file. ` +
        "Say what it is for and add it, in the same change. A second WRITER needs more than a line here: " +
        "the company's own setting measures contrast, refuses an unreadable pair by name, and writes an audit " +
        "row, and a writer that does none of that is how an unreadable dashboard is saved.",
    ).toEqual([]);
    expect(gone, `${gone.join(", ")} is on COLOUR_SITES and no longer names either colour. Remove the entry: the list may shrink.`).toEqual([]);
    for (const [site, basis] of Object.entries(COLOUR_SITES)) {
      expect(basis.length, site).toBeGreaterThan(40);
    }
  });

  it("has no second writer left in src/controller/settings", () => {
    expect(fs.existsSync(path.join(root, "src/controller/settings/ThemeColors.Controller.ts"))).toBe(false);
  });

  /**
   * THE PDF PATH DOES NOT EVEN ASK THE DATABASE FOR THE PAIR.
   *
   * Written because the register above CANNOT hold this, and said so without noticing: it checks
   * membership of a list by any mention, comments included, so both pdf files stay on it either way;
   * and the boundary tests assert output VALUES, which re-adding a select does not change. The state
   * after the columns were dropped from the select was therefore an entry reading "the select is
   * gone too" with nothing to notice it coming back - the next person wanting a brand colour on an
   * invoice re-adds one line, finds the pair in scope, and only the SECOND step reddens anything.
   * A reviewer predicted it; harness/plant.mjs put the line back and confirmed it: exit 1, a hole,
   * with the edit verified on disk.
   *
   * The shared select is asserted BY VALUE, which no comment can satisfy. The controller's own
   * duplicate is a source check, and THAT FILE IS CRLF, so the text is normalised before it is read -
   * for the same reason the plant tool matches newlines agnostically.
   */
  it("neither pdf select asks for the two columns", () => {
    for (const column of ["primaryColor", "secondaryColor"]) {
      expect(Object.keys(COMPANY_SELECT_FOR_PDF), `COMPANY_SELECT_FOR_PDF still asks for ${column}`).not.toContain(column);
    }
    const controller = fs
      .readFileSync(path.join(root, "src/controller/admin/setting/PdfSettingsController.ts"), "utf8")
      .replace(/\r\n/g, "\n")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(controller, "PdfSettingsController's own select asks for the dashboard pair again").not.toMatch(/primaryColor:\s*true/);
    expect(controller).not.toMatch(/secondaryColor:\s*true/);
  });
});

describe("a colour is #rrggbb, and a refusal says so", () => {
  /*
   * ADDED 19 NOVEMBER 2026, on a reviewer's finding. This schema was `z.string().trim().max(20)`:
   * any twenty characters. So the LIVE writer was weaker than the dead one deleted the same day -
   * that one at least checked hex - and a stored "red" was neither painted nor NAMED, because the
   * settings screen's own notice began by asking isHexColour on both values. Unreadable was named;
   * unparseable was invisible.
   */
  it("refuses anything that is not six hex digits, and stores nothing", async () => {
    for (const bad of ["red", "0e7490", "#fff", "#0e749", "#0e74900", "#ggghhh", "rgb(1,2,3)", "  "]) {
      const res = await save({ primaryColor: bad, secondaryColor: "#fbbf24" });
      expect(res.status, bad).toBe(400);
      expect(res.body.code, bad).toBe("VALIDATION_ERROR");
      expect(company(), bad).toMatchObject({ primaryColor: "#000000", secondaryColor: "#FFFFFF" });
    }
    // Nothing was written, and nothing was audited: a refused save is not a change.
    expect(audits()).toHaveLength(0);
  });

  it("names the reason, in the shape a person types", async () => {
    const res = await save({ primaryColor: "red", secondaryColor: "#fbbf24" });
    expect(JSON.stringify(res.body.details)).toContain(
      "A color must be written as # and six characters, for example #1A2B3C.",
    );
  });

  it("accepts either case and stores it lower-cased, so one pair has one spelling on the record", async () => {
    const res = await save({ primaryColor: "#0E7490", secondaryColor: "#FBBF24" });
    expect(res.status).toBe(200);
    expect(company()).toMatchObject({ primaryColor: "#0e7490", secondaryColor: "#fbbf24" });
  });

  it("still accepts the two nulls, which is the reset", async () => {
    const res = await save({ primaryColor: null, secondaryColor: null });
    expect(res.status).toBe(200);
    expect(company()).toMatchObject({ primaryColor: null, secondaryColor: null });
  });
});

describe("two values, nothing else", () => {
  it("stores no third colour, however it is spelled, so a foreground cannot be chosen", async () => {
    const res = await save({
      primaryColor: "#0e7490",
      secondaryColor: "#fbbf24",
      onSecondaryColor: "#ff0000",
      foregroundColor: "#ff0000",
      textColor: "#ff0000",
      tertiaryColor: "#ff0000",
    });
    expect(res.status).toBe(200);
    const row = company();
    for (const key of ["onSecondaryColor", "foregroundColor", "textColor", "tertiaryColor"]) {
      expect(row[key], key).toBeUndefined();
    }
    // And the audit says what was changed, so a rejected extra is not recorded as a change either.
    expect((audits()[0].metadata as { updatedFields: string[] }).updatedFields.sort()).toEqual([
      "primaryColor",
      "secondaryColor",
    ]);
  });
});

describe("a colour that cannot be read is refused at the API, with the reason named", () => {
  /*
   * ADDED ON THE OWNER'S RULING OF 19 NOVEMBER 2026, 06:30, SECTION 2 (item V): "The API refuses an
   * unreadable pair at the boundary." Until then this handler checked the shape and measured
   * nothing, so the refusal lived on the settings screen alone and a direct PUT stored a pair the
   * screen would have refused. The measurement is src/areas/platform/company-colours.ts, joined to
   * the web's copy by src/areas/platform/company-colours.test.ts.
   *
   * EACH CASE HERE WAS RUN AGAINST THE HANDLER AS IT STOOD BEFORE THAT CHANGE AND WAS RED: the old
   * handler answered 200 to every pair below and stored it.
   */
  const issues = (body: unknown) => JSON.stringify((body as { details?: unknown }).details);

  it("refuses a primary that white text cannot be read on, and stores nothing", async () => {
    const res = await save({ primaryColor: "#facc15", secondaryColor: "#1e293b" });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
    // WHICH COLOUR: the issue sits on the field. WHICH SURFACE, THE RATIO, WHAT IT NEEDED: the sentence.
    const details = (res.body as unknown as { details: { primaryColor?: { _errors: string[] }; secondaryColor?: unknown } }).details;
    expect(details.primaryColor?._errors).toEqual([
      "White text on your primary color (buttons and the active menu item) measures 1.53:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.",
      "Menu text on the sidebar measures 2.48:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.",
      "Your primary color as text on its own tint (links and chips) measures 1.48:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.",
    ]);
    expect(details.secondaryColor, "the secondary was readable and is not blamed").toBeUndefined();
    expect(company()).toMatchObject({ primaryColor: "#000000", secondaryColor: "#FFFFFF" });
    expect(audits(), "a refused save is not a change").toHaveLength(0);
  });

  it("refuses the near-white pair a direct PUT used to be able to store", async () => {
    // The pair src/utils/pdf-settings-colour-boundary.test.ts is about.
    const res = await save({ primaryColor: "#FFFDE0", secondaryColor: "#FFFFF0" });
    expect(res.status).toBe(400);
    expect(issues(res.body)).toContain("measures 1.03:1. It needs at least 4.50:1 to be read, so this primary color cannot be saved.");
    expect(company()).toMatchObject({ primaryColor: "#000000", secondaryColor: "#FFFFFF" });
  });

  it("refuses an unreadable primary sent alone: a colour is measured when it enters, not when its pair does", async () => {
    const res = await save({ primaryColor: "#facc15" });
    expect(res.status).toBe(400);
    expect(company().primaryColor).toBe("#000000");
  });

  it("refuses by a hair exactly where the screen does", async () => {
    // #707070 prints 4.54:1 on its own tint and is saved; #717171 prints 4.47:1 and is not.
    expect((await save({ primaryColor: "#707070", secondaryColor: "#fbbf24" })).status).toBe(200);
    const res = await save({ primaryColor: "#717171", secondaryColor: "#fbbf24" });
    expect(res.status).toBe(400);
    expect(issues(res.body)).toContain("Your primary color as text on its own tint (links and chips) measures 4.47:1.");
    expect(company().primaryColor).toBe("#707070");
  });

  it("accepts a readable pair and says nothing more than it always did", async () => {
    const res = await save({ primaryColor: "#0e7490", secondaryColor: "#fbbf24" });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(["data", "message", "success"]);
  });

  it("reports a failed GRAPHIC check and saves all the same", async () => {
    // The accent is all but the sidebar's own colour: hard to pick out, and not a reason to refuse.
    const res = await save({ primaryColor: "#00467a", secondaryColor: "#06304f" });
    expect(res.status).toBe(200);
    expect(company()).toMatchObject({ primaryColor: "#00467a", secondaryColor: "#06304f" });
    expect((res.body as unknown as { colourWarnings?: string[] }).colourWarnings).toEqual([
      "Your secondary color against the sidebar (the avatar chip and the accent rule) measures 1.16:1. It is easy to pick out from 3.00:1. It can still be saved.",
    ]);
    expect(audits()).toHaveLength(1);
  });
});
