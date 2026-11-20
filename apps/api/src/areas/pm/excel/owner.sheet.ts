import type { SheetDeclaration } from "@/kernel/excel/sheet-declaration";

/**
 * THE OWNERS COLUMN DECLARATION (item Z, ticket 06, second half).
 *
 * The people. The unit owners sheet records WHICH unit belongs to whom and refuses a row naming
 * somebody who is not on the system yet; this is the sheet that puts them there. The same division
 * the tenants sheet already makes: create the people, and leave who lives where to the lease.
 *
 * I SAID THIS COULD NOT BE BUILT, AND I WAS WRONG. The first half of this ticket argued that a
 * spreadsheet must not create an owner login, because `User.password` is required, `User.email` is
 * unique across every company, and no password route works for somebody who cannot already sign in -
 * so a login made with a password nobody knows would be unusable, unfixable and would hold that
 * person's real address for good. A review checked the second claim. It is false, and had been for
 * five days: phase 6 built `POST /api/v1/global/user/invite/:id`, the PUBLIC
 * `GET`/`POST /api/v1/auth/invitation/:token[/accept]`, and `unguessablePassword()` whose own
 * comment reads "a password nobody is ever told, for a login created by onboarding ... the only way
 * in is the invitation". The mechanism I said did not exist was built for exactly this.
 *
 * SO THERE IS NO PASSWORD COLUMN AND NEVER WILL BE. An imported owner's password is
 * `unguessablePassword()`: random, never shown, never e-mailed, satisfying every rule in
 * `password-rules.ts` so the row is not a weak password waiting to be guessed. The owner sets their
 * own through the invitation. A Password column would be a password sitting in somebody's Downloads
 * folder, in the e-mail thread the file travelled in, and in every copy of that file forever.
 *
 * WHY THIS SHEET TAKES FEWER ROWS THAN THE OTHERS. Hashing one password costs about a sixth of a
 * second and cannot be parallelised, so 2000 rows would hold the request for five minutes. The
 * alternatives were one shared hash for every owner in a file, or a cheaper cost factor - both
 * security decisions taken to save typing. A smaller file is neither. `maxRows` is declared here so
 * the Instructions tab states this sheet's own limit.
 *
 * THE ONE THING STILL MISSING is not in this sheet: issuing the invitation is platform staff's
 * route (`/global/user/invite/:id`, behind GLOBAL_ADMIN), so a company's own administrator cannot
 * send it. Imported owners exist, hold their e-mail address, and wait. That is recorded in
 * TO-OWNER.md as a route to add, not as a reason to refuse the sheet.
 */
export const OWNER_SHEET: SheetDeclaration = {
  key: "owners",
  title: "Owners",
  // The entity is a User, and `area-register.ts` says User is platform's. The FILE is pm's, because
  // the owner screens already are: `src/controller/admin/owner/**` is mapped to pm.
  area: "platform",
  module: null,
  matchKey: "an email address that already belongs to a login",
  maxRows: 250,
  columns: [
    {
      header: "Full name",
      field: "name",
      kind: "text",
      required: true,
      aliases: ["name", "owner name", "fullname", "owner"],
      help: "Their name, as you would write it on a statement.",
      example: "Amina Yusuf Hassan",
    },
    {
      header: "Email",
      field: "email",
      kind: "text",
      required: true,
      aliases: ["e-mail", "email address", "owner email"],
      help:
        "Their own email address. This is what a duplicate is matched on, it is where the invitation " +
        "to set a password is sent, and it is what the unit owners sheet names them by - so it has " +
        "to be theirs and not the office's.",
      example: "amina@example.com",
    },
    {
      header: "Phone",
      field: "phone",
      kind: "text",
      aliases: ["phone number", "mobile", "tel", "contact phone"],
      help: "Optional.",
      example: "+252615000000",
    },
    // ----- export only -----
    {
      header: "Units owned",
      field: "unitsOwned",
      kind: "integer",
      exportOnly: true,
      help: "How many units they own now. Shown so a round trip tells you who has nothing against them.",
    },
    {
      header: "Status",
      field: "status",
      kind: "text",
      exportOnly: true,
      help: "Active or Inactive, as the owners screen shows it. An import always creates an active owner.",
    },
  ],
  excluded: [
    {
      field: "password",
      because:
        "A password in a spreadsheet is a password in somebody's Downloads folder, in the e-mail " +
        "the file travelled in, and in every copy of that file for good. An imported owner gets one " +
        "nobody is ever told (`unguessablePassword()`), and sets their own through the invitation " +
        "phase 6 built. There is no column for it and nothing would read one.",
    },
    {
      field: "role",
      because:
        "Every row of this file creates a property owner. A file does not get to decide what " +
        "somebody signs in as - that is the same reason the unit owners sheet refuses to promote a " +
        "tenant login it finds by email.",
    },
    {
      field: "isActive",
      because:
        "An import creates new owners, and a new owner is active; there is no sense in creating one " +
        "switched off. It is shown on the way out so a round trip tells you which of yours are " +
        "retired, and set on the owner's own screen.",
    },
    {
      field: "the units they own",
      because:
        "That is the unit owners sheet, which has its own refusals: it will not take a unit away " +
        "from the owner it already has, and it will not end an ownership. This file creates the " +
        "PEOPLE, and the two are uploaded one after the other - owners first, because the unit " +
        "owners sheet matches against them.",
    },
    {
      field: "the owner's balance and what they are owed",
      because:
        "Money, computed by pm's own services from the ledger. A balance in a migration sheet is " +
        "money arriving by spreadsheet from the other direction: somebody would reconcile against " +
        "it. The Owner Ledger is the only thing that says what an owner is owed.",
    },
  ],
};
