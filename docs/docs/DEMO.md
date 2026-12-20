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

These logins exist only in the demo data below. A new system has no ready-made login: its first platform
administrator is made by hand, with `npm run db:admin` in `apps/api` on a developer's machine, or as
`deploy/README.md` says on a server.

Sign in at http://localhost:3000. **The password for every login is `12345678`.**

| Role | Login | What it is for |
|---|---|---|
| Company administrator | `ahmed@gmail.com` | Everything for Hamar Homes. The account to use. |
| Second administrator | `yusuf.admin@hamarhomes.test` | Never touches a sale, which is what lets him decide on a double-sale hold (nobody may clear their own). The walkthrough uses him. |
| Platform staff | `platform.staff@sukaan.test` | Switches modules on and off for a company. |
| A property owner | `abdirahman.owner@hamarhomes.test` | Owner portal. Also `fadumo.owner@`, `mohamed.owner@`, `khadija.owner@`, `abdikarim.owner@`, `nimco.owner@` (all `hamarhomes.test`). |
| A tenant | `hodan.tenant@hamarhomes.test` | Tenant portal. Also `yusuf.tenant@` and `asha.tenant@`. Asha is the one behind on rent. |
| A building manager | `hassan.manager@hamarhomes.test` | Manager screens for two buildings. |
| A buyer (guide data only) | `sucaad.buyer@hamarhomes.test` | The buyer of Plot 19, the sale that is closed but not yet handed over. Added by the guide data; not in the plain reset. |

## The Dayax Apartments story (its own company, books from 1 January 2026)

The acceptance story of Brief 16 is told in a second demo company, **Dayax Holdings**, whose Books Start Date is 1 January 2026, so every step carries its own date: the building and its title in January, the ten sales in March (offers 2 March, deposits 5 March, closings 10 to 12 March, Real Estate ended 31 March), the association on 14 June, Property Management from 1 September, the rent and levy runs in November. The first company, Hamar Homes, is not touched by it.

Same password as every other login.

| Role | Login |
|---|---|
| Administrator of Dayax Holdings | `ahmed@dayaxholdings.test` |
| Second administrator | `yusuf.admin@dayaxholdings.test` |
| Hassan, the building manager | `hassan.manager@dayaxholdings.test` |
| The four buyers (owner logins made at hand-over) | `hodan.cumar@`, `cali.nuur@`, `zahra.maxamed@`, `faarax.yuusuf@` (all `dayaxholdings.test`) |

To build it from nothing, in the API project on branch `spike/b15-demo-seed` (each command finishes inside ten minutes on an 8 GB machine):

    bash scripts/demo/dayax.sh up
    bash scripts/demo/dayax.sh click --from 1 --to 6
    bash scripts/demo/dayax.sh click --from 7 --to 7
    bash scripts/demo/dayax.sh click --from 8 --to 11
    bash scripts/demo/dayax.sh click --from 12 --to 18
    bash scripts/demo/dayax.sh click --from 19

`bash scripts/demo/dayax.sh stop` stops it. If `up` is interrupted during the web build, build the web by hand (`npx next build` in the web project with the demo's settings), then `bash scripts/demo/dayax.sh resume` and run `scripts/demo/dayax-seed.ts` once.

## One command for the integrated screens (sukaan-web `phase-0/screens`, with the guide data)

Run in the API project (`sukaan-api`, branch `spike/b13-guide-seed-2`, which is `spike/b12-demo` with the guide data), once after each reset.
These are the ports and folders used for the guide; change them freely. `CORS_ORIGIN` must name the web address, or
every page says "Failed to fetch".

    set DEMO_MONGO_PORT=27215& set DEMO_API_PORT=4215& set DEMO_WEB_PORT=3215
    set DEMO_MONGO_DBPATH=C:\demo\mongo& set DEMO_WEB_DIR=C:\path\to\sukaan-web& set CORS_ORIGIN=http://localhost:3215
    npm run demo:reset
    npx ts-node -r tsconfig-paths/register --transpile-only scripts/demo/guide-extras.ts
    npx ts-node -r tsconfig-paths/register --transpile-only scripts/demo/guide-messages.ts
    npm run demo:start          (leave open; then in a second window)  npm run demo:walkthrough

Then open http://localhost:3215 (the guide data adds three listed plots, more association payments, a message log, and **Plot 19**: Jazeera Road block 4, sold for $55,000 with a title scored 100 out of 100, closed and not yet handed over, so **Real Estate > Deals > Plot 19 > Hand over unit** can be clicked on a fresh demo).
Everything stops with `npm run demo:stop`.

**Regenerate the Features Guide** (after the demo above is up and its screens captured by `npm run demo:click` in sukaan-web, branch `spike/b13-demo-click`):
`node docs/spec/features-guide/build.mjs` writes `docs/spec/Sukaan-Features-Guide-v4.pdf`.

## Reminders, SMS, WhatsApp and email show "Not configured"

This is by design in the demo. A company counts as configured only when it holds a real credential: an SMS provider
password (stored encrypted), an email provider API key with a sender address, or a live WhatsApp session. The demo
has none, and it holds no fake ones, so nothing can be sent: the invoice reminder screen says each channel is not
configured and the message log shows only the invented history. A real company turns them on under Settings, by
entering its own SMS provider account, its email provider key and sender, and scanning the WhatsApp code; the
reminders then use those channels.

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

The click-through (`demo:click`) has driven every flow listed under each line above, signed in as the real users, on
the integrated screens. Run 2 proved the six that were left open: recording a levy payment and its receipt; cancelling
one and the levy showing as reopened; the refusal when owners' shares do not add up to 100%; the refusal to change an
asking price while a listing is under offer; the deal's own administrator refused a hold and the second administrator
upholding it; and taking, correcting, forfeiting and refunding a deposit, then handing a unit over from a deal. Each refusal
on screen uses the API's own sentence. Buyer and seller names now show on the deal screens, and the screens carry the
Sukaan name and logo.

What nobody has yet seen work in a browser:

- **Creating a listing.** The form was seen, empty; no listing was saved through it.
- **Handing a unit over into an association** (only the handover into Property Management was clicked).
- **The module switch:** the refusal when a company is not entitled to a module, and saving a module change.
- **Read-only screens not swept:** with a module at read-only, the levies, record payment, budgets, levy runs, arrears,
  reconciliation, holds and titles screens were not opened. Three screens that were opened still show write buttons that
  are then refused (round 9, R9-30).
- **Tenant and building manager links** to the new modules, typed into the address bar (their API calls are refused; the
  web pages were not reached because the sign-in timed out).
- **The audit log with a module off:** the demo's audit log was empty, so it proves nothing either way.

Known open defects, written up in round 9 rather than worked around:

- **R9-29:** with Real Estate off, a sales deposit's journal entry still opens by its id and the trial balance still includes it,
  because deposits post into the company's own book. This is waiting for the owner's decision.
- **R9-31:** the occupancy and vacancy report fails in every state. R9-33: the admin meter-readings report fails on the demo
  data. R9-34: the manager's SMS logs page calls a route the manager API does not have.
- **R9-32 (c):** in the first three hours of a Mogadishu day, the API refuses a handover dated "today", because it checks the
  date in UTC. The screens now send the local day, but the API should check in the company's time zone.
- **R9-35:** the API's e-mail texts still say SkyProperty.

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
