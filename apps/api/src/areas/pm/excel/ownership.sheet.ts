import type { SheetDeclaration } from "@/kernel/excel/sheet-declaration";

/**
 * THE UNIT OWNERS COLUMN DECLARATION (item Z, ticket 06).
 *
 * WHAT THE TICKET ASKED FOR AND WHAT THIS BRANCH HAS. Ticket 06 was written against a
 * building-owner record with a half-open interval - `PmBuildingOwner`, item R - and that model does
 * not exist here. What does exist is `Ownership`: the owner of a UNIT, with `startDate` and a
 * nullable `endDate`, which is the same half-open interval one level down and is the record every
 * owner-money reader in pm is keyed on. So the sheet is written against the record that exists, and
 * the difference is written down rather than discovered later.
 *
 * WHY THIS IS pm's AND NOT core's, although Ownership is a core model
 * (`src/architecture/area-register.ts`). The sheet matches an owner by the EMAIL ON THEIR LOGIN, and
 * User is platform's: core may not read platform (ADR-019), and the one core file that does -
 * `ownership.service.ts`, for the buyer's-login check - is held in `known-code-violations.ts` as
 * K-C7 with the threshold written as "exactly one new core -> platform model entry". Adding a second
 * would spend that threshold on a spreadsheet. pm may read core AND platform, the write still goes
 * through core's single Ownership writer, and nothing is weakened.
 *
 * THE SHEET IS DRIVEN BY UNITS, NOT BY OWNERSHIPS, and that is what makes it worth having. The
 * export writes one row per unit with its current owner filled in - or blank. Export the unassigned
 * units, type an email and a date beside the ones you know, upload the same file: a row you did not
 * touch names no owner and IS LEFT ALONE, neither created nor counted as a rejection. That is why
 * "Owner email" is not a required column, and the Instructions tab says so.
 *
 * WHAT IT WILL NOT DO, and each of these is a decision:
 *
 *   IT NEVER CHANGES WHO OWNS A UNIT. A unit that already has an owner on record is rejected, with
 *   the recorded owner named. `openOwnership` would otherwise END that ownership at this row's start
 *   date, close its Management Mandate and freeze the fee terms on it (ADR-025) - a change of owner,
 *   by spreadsheet, with money consequences. The form itself will not do it without a tick:
 *   `ownerBulkAssignSchema.confirmReassign` is "must be true to take Units away from their current
 *   Owner". A file has no box to tick.
 *
 *   IT DOES NOT CREATE AN OWNER LOGIN, and the reason first written here was WRONG. It said no
 *   password route works for somebody who cannot already sign in, so a login made with a password
 *   nobody knows would be irreversible. A review checked, and phase 6 had already built exactly the
 *   way out: `POST /api/v1/global/user/invite/:id` issues an invitation, `GET` and
 *   `POST /api/v1/auth/invitation/:token[/accept]` are PUBLIC because the person holding the link
 *   has no login yet, and `unguessablePassword()` in
 *   `src/areas/platform/onboarding/user-invitation.service.ts` exists for precisely this - "a
 *   password nobody is ever told, for a login created by onboarding ... the only way in is the
 *   invitation". That is the second time in this ticket I asserted a blocker without reading the
 *   code for it.
 *
 *   So creating owners is not irreversible and is not the owner's call: it is the `owners` sheet,
 *   which creates the PEOPLE, exactly as the tenants sheet creates tenants and leaves the lease to
 *   the lease screen. This sheet creates the LINK between a unit and an owner who exists, and a row
 *   naming somebody not yet on the system is refused with words that say what to do. The one real
 *   constraint found is narrower and is recorded in TO-OWNER.md: issuing the invitation is platform
 *   staff's route today, so a company's own administrator cannot send it themselves.
 *
 *   IT NEVER ENDS AN OWNERSHIP. "Owned until" is shown on the way out and never read on the way in.
 *   A sale is `transferOwnership` (brief 8 section I), which checks the seller, the buyers' logins,
 *   the shares and the dates and refuses nine different ways. A spreadsheet must not be a second
 *   door to a change of owner.
 */
export const OWNERSHIP_SHEET: SheetDeclaration = {
  key: "unit-owners",
  // The area that owns the ENTITY, which `sheet-declaration.ts` is what this field means - and
  // `area-register.ts` says Ownership is core's. The FILE lives in pm, for the reason at the top of
  // this comment; the record does not move because the sheet for it does.
  title: "Unit owners",
  area: "core",
  module: null,
  matchKey: "a unit that already has an owner on record",
  columns: [
    {
      header: "Building",
      field: "building",
      kind: "reference",
      required: true,
      // The units sheet's aliases, exactly: a person who has filled in that file should not have to
      // learn a second spelling for the same column.
      aliases: ["building name", "block", "property"],
      help: "The name of the building, exactly as you have it in the system.",
      example: "Baraka Apartments",
    },
    {
      header: "Unit number",
      field: "unitNumber",
      kind: "text",
      required: true,
      aliases: ["unit", "number", "unit no", "flat", "flat number", "apartment", "apartment number", "door"],
      help: "What is on the door. The unit has to exist already - this file gives units an owner, it does not create them.",
      example: "A-101",
    },
    {
      header: "Owner email",
      field: "ownerEmail",
      kind: "text",
      aliases: ["owner", "email", "owner e mail", "owner email address", "owner login"],
      help:
        "The email of an owner you have already added. LEAVE IT BLANK AND THE ROW IS LEFT ALONE - " +
        "nothing is created for it and it does not stop the file - so you can export every unit, " +
        "fill in the ones you know, and upload the same file back.",
      example: "owner@example.com",
    },
    {
      header: "Owned since",
      field: "startDate",
      kind: "date",
      aliases: ["since", "start date", "owned from", "from", "date acquired", "acquired"],
      help:
        "The day they became the owner. Required when you name an owner. Format the cell as a date, " +
        "or type it as 2019-04-03 (year-month-day). It can be in the past, and the date decides " +
        "which rent periods they were the owner for - so put the real one in.",
      example: "2019-04-03",
    },
    // ----- export only -----
    {
      header: "Owner name",
      field: "ownerName",
      kind: "text",
      exportOnly: true,
      help: "The owner's name as their login has it. Shown so the email can be checked against a person.",
    },
    {
      header: "Owner phone",
      field: "ownerPhone",
      kind: "text",
      exportOnly: true,
      help: "Shown on the way out only. An owner's phone number is changed on their own screen.",
    },
    {
      header: "Owned until",
      field: "endDate",
      kind: "date",
      exportOnly: true,
      help: "Blank means it has no end, which is the usual case. An import never sets it.",
    },
    {
      header: "Share",
      field: "ownerShare",
      kind: "text",
      exportOnly: true,
      help: "How much of the unit they own. 100% unless a sale recorded joint owners. An import always records the whole unit.",
    },
  ],
  excluded: [
    {
      field: "ownerShare",
      because:
        "Joint ownership is computed, not typed: ADR-042 requires a unit's concurrent shares to sum " +
        "to exactly 10000 basis points, and ADR-004 as amended requires a joint set to be a " +
        "largest-remainder split of whole parts with a designated residual holder recorded on every " +
        "row of the set. Two cells in a spreadsheet cannot carry that, and a set that does not sum " +
        "is a unit nobody owns a defined part of. The sheet records whole ownership (10000) and a " +
        "joint set is made by the sale that creates it.",
    },
    {
      field: "endDate",
      because:
        "Ending an ownership is a change of owner, and a change of owner goes through " +
        "transferOwnership (brief 8 section I), which checks the seller, each buyer's login, the " +
        "shares and the dates. A file that could end an ownership would be a second door to all of " +
        "that with none of the checks. It is shown on the way out so a round trip tells you what is " +
        "recorded.",
    },
    {
      field: "occupancyType",
      because:
        "It is a cache derived from the unit's active Lease and is never set directly - the service " +
        "comment says so in as many words. A column for it would let a file contradict the leases " +
        "it was derived from.",
    },
    {
      field: "the service fee and the additional fees",
      because:
        "The fee terms taken out of rent collected on the unit. They are money, they hang under the " +
        "Management Mandate rather than the Ownership (ADR-025), and no money comes in through " +
        "Excel in v1. Recording an owner does not invent terms: a Mandate opened for an imported " +
        "owner carries the terms the unit already had, or none.",
    },
    {
      field: "isActive and clearing an assignment",
      because:
        "Clearing an assignment soft-deletes the Ownership and withdraws its Mandate. That is a " +
        "deletion, and this file only creates - the owner's ruling. It is done on the unit's own " +
        "screen, where the person doing it can see what they are taking away.",
    },
  ],
};
