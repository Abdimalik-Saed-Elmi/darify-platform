# Trying Sukaan on your own machine

This page is for you to test the system and send corrections. It needs nothing from the internet:
no cloud database, no file storage account, no SMS or payment provider. Everything runs on your own
computer, with invented people, invented money and invented plots of land. Every password below is
an invented demo value and opens nothing else.

## What you need once

1. **Node.js** (version 20 or newer) and **MongoDB Server 8** installed on the machine. The demo
   starts its own copy of MongoDB on its own port and keeps its files in a folder inside the
   project, so it will not touch any database you already have.
2. The two project folders side by side: the API project (`sukaan-api`) and the web project
   (`sukaan-web`). In each, run `npm ci` once. In the API project also run `npx prisma generate` once.
   If the web project is somewhere else, set `DEMO_WEB_DIR` to its folder before the commands.

## The three commands

Run them in the API project folder.

| Command | What it does | How long |
|---|---|---|
| `npm run demo:reset` | Wipes the demo and builds it again from nothing, through the same code the screens use. Prints what now exists and every login. Stops a running demo first. | about 3 minutes |
| `npm run demo:start` | Starts the API and the web app together. Leave the window open; Ctrl+C stops both. Open **http://localhost:3000** and sign in. | 20 seconds, plus up to a minute the first time you open a page |
| `npm run demo:stop` | Stops the API, the web app and the demo's database. Works from any window. | seconds |

A fourth command, `npm run demo:walkthrough`, is for the parts that have no screens (below). Run it
in a second window while the demo is started, once after each reset.

Any time you want a clean slate: `npm run demo:reset`, then `npm run demo:start`.

## Logins

Sign in at http://localhost:3000. **The password for every login is `12345678`.**

| Role | Login | What it is for |
|---|---|---|
| Company administrator | `ahmed@gmail.com` | Everything for Hamar Homes. The account to use. |
| Second administrator | `yusuf.admin@hamarhomes.test` | Never touches a sale, which is what lets him decide on a double-sale hold (nobody may clear their own). The walkthrough uses him. |
| Platform staff | `platform.staff@sukaan.test` | Switches modules on and off for a company. |
| A property owner | `abdirahman.owner@hamarhomes.test` | Owner portal. Also `fadumo.owner@`, `mohamed.owner@`, `khadija.owner@`, `abdikarim.owner@`, `nimco.owner@` (all `hamarhomes.test`). |
| A tenant | `hodan.tenant@hamarhomes.test` | Tenant portal. Also `yusuf.tenant@` and `asha.tenant@`. Asha is the one behind on rent. |
| A building manager | `hassan.manager@hamarhomes.test` | Manager screens for two buildings. |

## One command for the integrated screens (sukaan-web `phase-0/screens`, with the guide data)

Run in the API project (`sukaan-api`, branch `spike/b12-demo` with `spike/b13-guide-seed` merged), once after each reset.
These are the ports and folders used for the guide; change them freely. `CORS_ORIGIN` must name the web address, or
every page says "Failed to fetch".

    set DEMO_MONGO_PORT=27215& set DEMO_API_PORT=4215& set DEMO_WEB_PORT=3215
    set DEMO_MONGO_DBPATH=C:\demo\mongo& set DEMO_WEB_DIR=C:\path\to\sukaan-web& set CORS_ORIGIN=http://localhost:3215
    npm run demo:reset
    npx ts-node -r tsconfig-paths/register --transpile-only scripts/demo/guide-extras.ts
    npx ts-node -r tsconfig-paths/register --transpile-only scripts/demo/guide-messages.ts
    npm run demo:start          (leave open; then in a second window)  npm run demo:walkthrough

Then open http://localhost:3215 (the guide data adds three listed plots, more association payments and a message log).
Everything stops with `npm run demo:stop`.

**Regenerate the Features Guide** (after the demo above is up and its screens captured by `npm run demo:click` in sukaan-web, branch `spike/b13-demo-click`):
`node docs/spec/features-guide/build.mjs` writes `docs/spec/Sukaan-Features-Guide-v4.pdf`.

## What is there to see, line by line

### Property Management: screens exist, click through them

Sign in as the administrator. Hamar Homes has 3 buildings, 42 units, 6 owners and 32 tenants on
leases, with three months of rent invoices, payments, owner statements and owner invoices, expenses
and payroll. Click: **Buildings**, **Units**, **Tenants**, **Leases**, **Financial** (invoices,
payments, owner invoices, owner payments), **Accounting** and **Reports**. The owner statement for
property management is the **Owner Ledger**; there is no separate statement document to print.
Sign in as an owner or the tenant to see their own portal.

After the reset, Plot 14 is among the managed units, owned by its buyer. After the walkthrough,
Plot 15 is there as well. That is the proof that a sold plot was handed over into property
management.

### Association Management: screens exist

Sign in as the administrator. The menu has an **Association** section (it appears because platform staff switched
the module on and the administrator may use it). Click: **Associations** (the register, then the association, its
owners and their shares), **Levies > Budgets**, **Levies > Levy Run** (each levy row has a **Notice** button),
**Levies > Payments** (Record Payment, receipts, cancel with a reason), **Levies > Arrears**,
**Statements > Owner Statements** and **Statements > Reconciliation** (Run reconciliation). Every page after the
first needs the association picked at the top; the demo has one, Waberi Heights Owners' Association.

### Real Estate: screens exist

The menu has a **Real Estate** section: **Listings** (seven plots in different states), **Deals** (an offer, a
reservation, two closings and two closed; open one and use Take deposit, Start closing, Close sale, Hand over
unit), **Titles** (open Plot 14 for the evidence chain and its completeness score) and **Holds** (the open
double-sale hold on Plot 14A; sign in as the second administrator to clear or uphold it). On a **unit's page**
(Property > Apartments > open Plot 14) the **History** section shows the unit's whole life across the three lines.
Platform staff switch modules on at **Company Modules**; a company administrator sets who may use them at
**Module Access**.

## What the reset builds

- **Property Management**, as above.
- **Two modules switched on** for Hamar Homes by platform staff, with a reason: Association
  Management and Real Estate. A company without them would see "this needs the Association
  Management module".
- **An owners' association**, Waberi Heights: twelve flats belonging to three owners, quotas adding
  up to exactly 10,000 basis points, last month's budget of $2,400, a levy run that makes twelve
  levies, a $300 part payment from one owner applied to his oldest levies first, his statement, and
  the reconciliation. The reconciliation prints **bank = fund - what owners still owe + owner
  credit** and every check it ran. Every line should say `ok` and the status `MATCHED`.
- **A sale that completes.** Plot 14 has a title chain scored 100 out of 100. It is listed at $85,000,
  a buyer offers $82,000, a $5,000 deposit is taken, the sale closes, and the plot is handed over
  into property management on today's date.
- **A sale that is refused.** Plot 14A is a second set of papers for the same land (same plot
  number, same address, eleven metres away). When it tries to close, the reset prints **CLOSE
  REFUSED** with three reasons. The deal stays open in "closing", nothing is transferred, and a hold
  is left for someone to decide.

## What the walkthrough does

It repeats both stories through the API for the current month and two more plots, and narrates.

1. **Two people log in:** the administrator, and the second administrator.
2. **The association's current month.** A budget of $2,500 (a second budget for the same month is
   refused), the levy run, one owner pays $200 and the walkthrough says which levies it went to,
   oldest first. His statement, and the reconciliation again `MATCHED` with every check `ok`.
3. **Plot 15 is sold and handed over,** in one transaction, with the unit's history.
4. **Plot 15A is sold again and refused,** with the printable hold record's first lines.
5. **Who may lift the hold.** The administrator who ran the deal tries to clear it and is refused. The
   second administrator reviews and upholds it. The administrator tries to close again and is
   refused: an upheld hold blocks that sale for good.

If the walkthrough stops early it prints why. The usual cause is running it twice after the same
reset; reset and run it again.

## Known behaviours: not bugs, please do not report them

- **A second set of papers made before the first sale closes holds the first sale.** If a second
  title chain is made for the same land while the first sale is still open, the first sale is held
  too. This is by design: the system errs toward refusing when it cannot tell that two chains are
  different land.
- **Nothing is sent.** No SMS, WhatsApp, e-mail or one-time login codes: reminders and notices are
  built but nothing is connected to send them.
- **Title documents stay on this machine,** in a folder inside the project. In a real deployment
  they go to private cloud storage; that part is built but switched off here because it needs an
  account.
- **Not built:** association governance (meetings, votes, reserve funds); money that is not a levy
  (bank interest, refunds, an expense paid from the fund); handing a plot over into an association
  (it works in the code and its tests, but the demo only shows the handover into property
  management); brokerage commission and instalment plans.
- **The web form for coordinates does not yet send how many decimals were typed.** No screen creates
  a title chain today, so you will not meet this here.

Fixed since the last version of this page: a plot put into sales inventory today can now be handed
over today.

## Not yet verified

Things the click-through (`demo:click`, walk manifest) could not prove on screen. They are built according to the section
reports and tests, but nobody has seen them work in a browser:

- Recording a levy payment end to end (choosing the owner, amount and method in the form), and the receipt it opens.
- Confirming the cancellation of a levy payment, and the levy showing as reopened afterwards (the dialog and its reopen
  wording were seen; the confirmation was not clicked).
- The refusal when association quotas do not add up to 100% (the screen was seen refusing a form with no unit ticked; the sum
  refusal itself was not triggered).
- The refusal of the frozen asking price on a listing that is under offer, and creating a listing (the form was seen empty).
- The refusal when the administrator who ran a deal tries to clear its hold, and the second administrator upholding it (the
  clear dialog needs a date picked; the rule text is on the hold page).
- Taking a deposit through to the money account, correcting a deposit, forfeit and fall-through refunds.
- Hand over unit, clicked on a deal (the result after a handover was seen on Plot 14; the dialog itself was not).
- The switch refusal when a company is not entitled to a module; saving a module change.
- Deal lists and detail pages show "Buyer name not available" and no unit name in the deal list: the screens read names only from
  records the Real Estate line can see, so a buyer who is not yet a recorded owner has no name on screen.
- The screens carry the SkyProperty logo and company name in the sidebar, not Sukaan's.
- Reminders, SMS, WhatsApp and email integrations show "Not configured": nothing is sent from the demo.

## When something looks wrong

- **"The MongoDB on this port serves another folder."** Something else is using the demo's database
  port. The demo refuses rather than write into it. Stop the other program, or set `DEMO_MONGO_PORT`
  to another port before the commands.
- **The web app does not start,** or the start says it was not started: the web project folder was
  not found or has no `node_modules`. Set `DEMO_WEB_DIR` and run `npm ci` there. The API still runs.
- **The first page takes a long time.** The web app compiles each page the first time you open it.
- **The walkthrough stops at the first step of the association.** It has already been run since the
  last reset. Reset and run it again.
- **The API will not start and says the demo database is empty.** Run the reset first.

## Sending your corrections

Fill in `OWNER-FEEDBACK.md`: one numbered row per thing, with what you did, what you expected and what
happened. A sentence per column is enough. Your rows are the most useful thing this project can
receive.
