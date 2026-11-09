# Trying Sukaan on your own machine

This page is for you to test the system and send corrections. It needs nothing from the internet:
no cloud database, no file storage account, no SMS or payment provider. Everything runs on your
own computer, with invented people, invented money and invented plots of land.

## What you need once

1. **Node.js** (version 20 or newer) and **MongoDB Server 8** installed on the machine. The demo
   starts its own copy of MongoDB on its own port and keeps its files in a folder inside the
   project, so it will not touch any database you already have.
2. The API project folder. In it, run `npm ci` once, then `npx prisma generate` once.

## The commands

| Command | What it does | How long |
|---|---|---|
| `npm run demo:reset` | Wipes the demo and builds it again from nothing, through the same code the screens use. Prints what now exists and every login. | about 3 minutes |
| `npm run demo:start` | Starts the API. Leave this window open. | 20 seconds |
| `npm run demo:walkthrough` | In a second window: walks the association and real-estate stories through the API and tells you, in plain words, what happened at each step. Run it once after each reset. | 1 minute |
| `npm run demo:stop` | Stops the demo's database when you are finished. | seconds |

Run them in that order the first time. Any time you want a clean slate, stop the API with
Ctrl+C and run `npm run demo:reset` again.

**Logins.** The password for every login is `12345678`.

- Company administrator: `ahmed@gmail.com`. This is the account to use for everything.
- A second administrator: `yusuf.admin@hamarhomes.test`. He never touches a sale, which is what
  lets him decide on a double-sale hold (nobody may clear their own).
- Platform staff: `platform.staff@sukaan.test`. The one who switches modules on and off for a
  company.
- Owner and tenant logins for the property-management company are printed by the reset.

## What the reset builds, and what you should see it print

The reset prints a line for each thing it made. Read them as a checklist.

**Property management.** A company called Hamar Homes with three buildings, forty-two flats and
shops, six owners, thirty-two tenants on leases, and three months of history: monthly rent
invoices, payments, owner statements and owner invoices, expenses, payroll, a small shop and
utilities. This is the part that already has screens.

**Modules switched on.** Two lines saying Association Management and Real Estate are active for
Hamar Homes, switched on by platform staff with a reason. A company without these would see
"this needs the Association Management module" on every association request.

**An owners' association.** Waberi Heights, twelve flats belonging to three different owners,
each flat with its share of the common costs (the quotas add up to exactly 10,000 basis points).
Then last month's budget of $2,400, a levy run that turns it into twelve levies (one per flat per
owner, numbered in sequence), a part payment of $300 from one owner applied to his oldest levies
first, that owner's statement, and the reconciliation. The reconciliation prints all four terms
on one line: **bank = fund − what owners still owe + owner credit**, and then every check it ran.
Every line should say `ok` and the status should be `MATCHED`.

**Real estate, a sale that completes.** A property of beach plots. Plot 14 has a title chain
scored 100 out of 100: a prior owner with dates, the seller as current owner, a sale deed, two
witnesses with identity numbers and identity papers, elders' and municipal approvals, a tax receipt,
and coordinates recorded to four decimal places. It is listed at $85,000, a buyer offers $82,000,
a $5,000 deposit is taken into the company's bank account, the sale closes, and the plot is handed
over into property management: the buyer becomes the owner and the plot appears among the managed
units. The reset says "CLOSED" and then "handed over".

**Real estate, a sale that is refused.** Plot 14A is a second set of papers for the same land:
same plot number, same address, eleven metres away, just as well evidenced, a different seller and
a different buyer. Its sale goes through listing, offer and deposit, and when it tries to close the
reset prints **CLOSE REFUSED** with the three reasons: same address, same coordinates, same plot.
The deal stays open in "closing", nothing is transferred, and a hold is left for someone to decide.

## What the walkthrough does, step by step

The walkthrough repeats both stories through the API, this time for the current month and for two
more plots, and narrates. Watch for these.

1. **Two people log in.** The administrator, and the second administrator who will only be needed
   at the end.
2. **The association's current month.** A budget of $2,500 is created (a budget is written once;
   a second one for the same month is refused). The levy run issues twelve levies and shows how
   much each of the three owners is charged. One owner pays $200: the walkthrough says which levies
   it was applied to, oldest first, and that it was a part payment. His statement shows last
   month's payment, this month's four levies and today's payment with a running balance. The
   reconciliation for the month is run and should again be `MATCHED` with every check `ok`.
3. **Plot 15 is sold and handed over.** The title chain is read and scored. The plot is put into
   sales inventory, listed at $90,000, a buyer offers $87,000, a $6,000 deposit is taken, closing
   starts, and the close succeeds: the chain now ends with the buyer. Then the handover into
   property management, in one transaction, and the unit's history, which lists what each line
   wrote, in order. Had the buyer had no owner login, or had any rent from before the transfer been
   unpaid, the handover would have been refused and said why.
4. **Plot 15A is sold again and refused.** The walkthrough now records a complete title chain for
   the competing papers through the API, uploading seven documents as it goes (they land in a
   folder inside the project, standing in for cloud storage), and scores it 100 out of 100. A
   buyer offers, pays a deposit, closing starts, and the close is **REFUSED** with the three
   reasons in words. The first lines of the printable hold record are shown: the deal, the buyer
   and seller with their identity numbers, the chain, the plot.
5. **Who may lift the hold.** The administrator who ran the deal tries to clear it and is refused:
   another user who has not worked on the deal must decide. The second administrator reviews the
   record and upholds the hold. The administrator tries to close once more and is refused again:
   an upheld hold blocks that sale for good, and there is no "proceed anyway".

If the walkthrough stops early it prints why, in the API's own words. The usual cause is running
it a second time after the same reset; reset and run it again.

## Property management on the screens

The web application is a separate project and was not part of this piece of work. If you have it,
point it at `http://localhost:4000` and log in as the administrator: Hamar Homes is there with its
buildings, units, tenants, leases, invoices, payments and owner ledgers. The owner statement for
property management is the **Owner Ledger** screen; there is no separate statement document to
print. After the reset you will also find Plot 14 among the managed units, owned by its buyer; after
the walkthrough, Plot 15 as well.

## What a screen cannot do yet

Please do not spend the evening looking for these.

- **Association Management and Real Estate have no web screens yet.** They exist only as the API
  the walkthrough drives. The walkthrough is the stand-in until the screens are built.
- **No owner statement document for property management.** The Owner Ledger is the statement.
- **Title documents stay on this machine.** In the demo, uploaded evidence is written to a folder
  inside the project and opened from there. In a real deployment it goes to private cloud storage
  with short-lived links; that part is built but switched off here because it needs an account.
- **No SMS, WhatsApp or e-mail, and no one-time login codes.** Reminders and notices are built but
  nothing is connected to send them.
- **Handing a plot over into an association** works in the code and its tests, but the demo only
  shows the handover into property management.
- **Association governance** (meetings, votes, reserve funds) and **money that is not a levy**
  (bank interest, refunds, an expense paid from the fund) are not built. The reconciliation would
  flag such money with no way to record it.
- **A plot added to sales inventory today cannot be handed over today.** The inventory role starts
  at the moment it is added while the handover is dated to a day, so a same-day handover is refused
  with "the sales inventory role cannot end before it began". The demo dates the role from the
  first of last month to step around this; it needs a small fix before anyone meets it on a screen.
- **The web form for coordinates does not yet send how many decimals were typed**, so a precise
  reading typed with trailing zeros could be read as less precise than it is. The API takes the
  precision explicitly and the demo passes it.

## When something looks wrong

- **"The MongoDB on this port serves another folder."** Something else is already using the demo's
  database port. The demo refuses rather than write into it. Stop the other program, or give the
  demo another port by setting `DEMO_MONGO_PORT` before the commands, and try again.
- **The walkthrough stops at the first step of the association.** It has already been run since
  the last reset. Reset and run it once more.
- **The API will not start and says the demo database is empty.** Run the reset first.

Write down the step, what the screen or the walkthrough said, and what you expected instead. A
sentence is enough. Those corrections are the most useful thing this project can receive.
