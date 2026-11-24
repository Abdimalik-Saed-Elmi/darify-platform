# Track 5: the next role's user guide — the company administrator

16 November 2026. Your 17:50 note: *"the next role's user guide."*

## Which role, and why

**The company administrator (Admin).** `docs/plans/USER-GUIDE.md` names no order of roles, so it
came from the evidence: the manager's guide sends its reader to the **Admin** three times (the
books, Create Invoice, "bisha xidhida"), and your own test names *"close a month"*, which no other
role can go near.

The other candidates were the property owner, the tenant, the utility administrator and the
platform administrator. None of them is pointed at by the guide that already exists.

## What was written

`docs/spec/user-guide/admin/content.md`, in Somali, in the manager's structure: cover, the role,
ten screens with the five parts each, what he cannot do, what is not ready, the glossary.

**The builder's structure check passes**: `node docs/spec/user-guide/build.mjs --role admin --check`
reports ten missing captures and nothing else. No PDF exists and none can until the captures do.

The ten screens, in the order an administrator meets them:

| # | Screen | Why it is here |
|---|---|---|
| 1 | **Dashboard** | where he lands |
| 2 | **System Start** | nothing reaches the books until this is done |
| 3 | **Start the books on …?** | the dialog that actually starts them |
| 4 | **Balances brought forward** | step 3 of the same page: the opening balances, confirmed once |
| 5 | **Chart of Accounts** | the accounts everything is sorted under |
| 6 | **Add user** | how a manager gets a login and his buildings |
| 7 | **Create Invoice** | the screen the manager's guide hands to him |
| 8 | **Are you sure?** | cancelling an invoice, with the reason |
| 9 | **Profit & Loss** | where profit is read |
| 10 | **Balance Sheet** | what the company owns and owes |

**Not covered, and said so at the back of the guide:** Manual Journals, Account Balances, the books'
Expenses tab, Cash & Bank, Bank Deposits, Payment Methods, Properties, Units, Owners, Leases. They
are built; they are part two.

**Register Tenant, Invoices, Record Payment and its confirmation are not repeated.** The manager's
routes re-export the administrator's pages, so they are the same screens. The guide says they are
in the manager's guide. See finding 12.

## How it was verified, and what was not

Every claim was read against the code: the API at `/c/dev/sukaan-wt/b15-int` (HEAD `8cc4784`) and
the web at `/c/dev/sukaan-wt/b13-land-web` (HEAD `7087237`). Nothing was written in either.

- **Nothing was run.** No demo was started and no screen was opened. Every statement is from
  reading the source, not from watching it happen.
- **Page fit is unknown.** The builder fails a screen whose text overflows its page, and that check
  needs the captures. Create Invoice (12 field lines) and Dashboard (12) are the likeliest to fail.
- **The manager's tenant-list 500** from the first guide was not re-checked; it is not on these
  screens.

## The captures needed: ten

All from one landed build, 1366×768 at 2×, signed in as the one administrator, into
`docs/spec/user-guide/shots/admin/`.

| File | What must be on screen |
|---|---|
| `01-dashboard` | `/dashboard/admin`, **All time**, all buildings. Services Collected and Recent expenses both non-empty. No **Start here** card |
| `02-system-start` | `/dashboard/admin/accounting/system-start` **before the date is saved**, with a date picked so the **Before …** and **From … on** boxes show counts |
| `03-start-the-books` | the dialog after **Save start date** (`waitDialog: "Start the books on"`), with non-zero **Brought forward** and **Posted now** |
| `04-balances-brought-forward` | the `#balances` section in **Draft**, with non-zero Assets and Liabilities lines and the **Confirm balances** bar |
| `05-chart-of-accounts` | after the books have started, with non-zero balances and at least one company-added account |
| `06-add-user` | `/dashboard/admin/users/new`, **Role** = Manager so **Assigned buildings** shows; a demo e-mail nobody owns |
| `07-create-invoice` | tenant and unit chosen, **Rent** and one metered service ticked, a reading typed, "Ready to create". Best with a tenant whose card shows "pending service charges" |
| `08-cancel-invoice` | the dialog on an unpaid invoice with a reason typed (`waitDialog: "Are you sure?"`) |
| `09-profit-and-loss` | **This month**, with revenue and expenses |
| `10-balance-sheet` | today, showing **Balanced** |

**Two conditions on the demo before the run:**

1. **The books must not have started.** Captures 2, 3 and 4 photograph a state that exists once per
   company. The run has to go in guide order, and the seed has to leave the System Start Date unset.
2. **There must be invoices and payments dated before the day the run picks.** Otherwise capture 4
   is the "Nothing to bring forward" card and the screen the guide describes is never seen.

## Terms the glossary lacks

None was translated. Each is in English in the text, with a plain description of what it does.
Give the Somali and the descriptions become single words.

| English, as the screen says it | What the guide wrote instead |
|---|---|
| **System Start Date** | "maalinta buuggu bilaabmayo" |
| **Journal Entry** | "hal sadar oo buugga ku qoran" |
| **Chart of Accounts** / **Ledger Account** | "liiska xisaabaha shirkadda" / "xisaab" |
| **Assets** | "waxa shirkaddu leedahay" |
| **Liabilities** | "waxa shirkadda lagu leeyahay" |
| **Equity** | "waxa shirkadda u hadhay" |
| **Revenue** | "dakhliga" |
| **Net profit** | "faa'iidada" — and see finding 1: the screens also say **Net income**, which you have already set |
| **Gross profit** | left in English, not described |
| **Profit & Loss** / **Balance Sheet** | left in English as screen names |
| **Balances brought forward** / **Opening Balance** | "tirooyinka bilowga" |
| **Tenant Receivable** | "inta kiraystayaashu weli bixin" |
| **Manual Journal** | left in English |
| **Re-open** / reverse an entry | "sadarkii buugga waa la rogaa" |
| **Deactivate** (an account) | "la joojiyay" — the word you refused for a cancelled invoice; here it does mean it can be started again |
| **Role**, **Admin**, **Manager** | "shaqada qofka"; "Maamulaha Shirkadda"; "Maamulaha Dhismaha" (the last two are the manager's guide's own words) |
| **Tariff**, **Current reading**, **Consumption** | "tirada mitirku hadda marayo"; the other two left in English |
| **Built-in** | "kuwa nidaamku la yimid" |

## Findings: where the screen disagrees with what a guide would want to say

In order of how much each one matters.

**1. The dashboard's Net income counts security deposits as income.** It is the worst thing found.

- **What it does:** Net income is **Total collected** minus expenses, and Total collected is rent
  plus security deposits plus services (`dashboard-financials.service.ts`, `collected-income.service.ts:87`,
  `app/dashboard/admin/page.tsx`: `netIncome = totalIncome - periodSpend`).
- **Why it is wrong by your own words:** the glossary says a security deposit is *"la hayo, dib loo
  celiyo"*. The Profit & Loss screen says "Deposits and Owner rent are not income."
- **Two more mismatches inside the same figure:** the collections are counted by the invoice's
  billing month, not the day the money came; the expenses are counted by the day they were typed
  (`createdAt`), not `expenseDate`.
- **What the reader sees:** a green **Profitable** badge on a figure that includes money owed back
  to tenants, on the first screen, every morning. It will not match Profit & Loss.
- **What the guide does:** it states the sum as it is and sends the reader to Profit & Loss for
  profit. That is a warning on screen 1 of the guide. **The screen should change, not the guide.**

**2. Every invoice has a Delete button that can never work.**

- The invoice page shows **Delete** at the top and **Delete permanently** under Quick Actions.
- The dialog says the invoice *"will be removed from the database. This cannot be undone"*, that
  *"linked payments will be reversed"*, and makes the person type the invoice number.
- The API refuses every time, 409: *"Invoices can't be deleted. Cancel INV-… instead"*
  (`InvoiceController.ts`, `deleteInvoice`). The success message "Invoice permanently deleted" can
  never appear.
- The guide lists it under what he cannot do. The buttons and the dialog should go.

**3. The invoice that is saved can be bigger than the invoice the form showed.**

- After Create Invoice saves, `attachPendingUtilityCharges` adds any waiting service charges for
  that lease whose period ends on or before the invoice's period end.
- The form's **Invoice total**, the figure on the **Create invoice** button and the "Invoice
  created $X" message all show the amount before that.
- The only hint is a chip on the tenant card: "2 pending service charges · $Y". Nothing says they
  will be added. A deposit-only invoice receives them too.
- The guide says so in the button paragraph. The form should include them in its total.

**4. There is no month close, and your test names one.** *"Take a payment, raise an invoice,
register a tenant, close a month."* No screen, route or model closes a period; the specification
says so at 3.8.5. The guide says it is not built and tells him to print the two statements.

**5. "Temporary password" is not temporary.**

- The administrator types the new person's password. Nothing e-mails the person, and nothing makes
  them change it at first sign-in. No such flag exists in the API or the web.
- So the administrator knows every manager's password for as long as the manager does not think to
  change it, and a payment recorded under that login cannot be pinned to one person.
- An invitation flow where a person sets their own password already exists
  (`app/auth/invitation/[token]`); this form does not use it.

**6. A deleted user's e-mail can never be used again.** Read from code, not exercised: deleting sets
`isDeleted`, and Create looks the e-mail up with no such filter, on a unique field
(`CompanyUsers.Controller.ts`). The administrator gets "Email already registered" for somebody who
is not in his list. The guide had to write this as a "cannot be undone" line.

**7. Create Invoice can only find 200 tenants.** The picker loads `/admin/tenants?limit=200`, the
most recently updated first, and searches those in the browser. In a company with more, tenant 201
is "No tenants found." Add user's picker loads 500.

**8. One thing, two names, in five places.**

| The screen says | Somewhere else says |
|---|---|
| **System Start Date** | "Books Start Date" in the API's refusals ("The Books Start Date is locked", "cannot be in the future") and in the chart's own "Connected to" line |
| **Balances brought forward** | "Opening Balances" in the messages after confirming and re-opening, and on the **Review Opening Balances** link on both statements |
| **New User** (the list) | **Add user** (the page title), **Create user** (the button) |
| **Are you sure?** (recording a payment) | **Are you sure?** (cancelling an invoice) — the guide's contents page now lists the same name twice |
| **Cancel** (the red button that cancels the invoice) | **Cancel** (the button inside that dialog that means *do not cancel*) |

The guide uses what each screen says, so a reader meets both. Each is your call, as Unit and
Apartments was.

**9. Half the dashboard's filter bar is live and half waits.** Changing **Period** redraws the
figures at once; changing **Building** does nothing until **Apply**. The manager's guide says Apply
applies the period. On the administrator's dashboard that is not what happens.

**10. Cancel is offered on an invoice that cannot be cancelled.** A part-paid invoice shows the
button, asks for the reason, and only then refuses: "This Invoice has Payments."

**11. "Gone, not padlocked" is true for two modules in this web build, not three.** Association
Management and Real Estate are out of the sidebar and a typed URL goes to the dashboard
(`SidebarRoutes.tsx`, `ModuleGuard`). Property Management is always shown here; making it
switchable is tonight's track 1. The guide names the two. When track 1 lands, that sentence needs
the third.

**12. "Written once" is not yet possible.** Your section 3 says a sentence about Record Payment is
written once and appears in every guide that has the screen. The builder reads one role's file and
has no way to pull a screen from another. I did not copy four screens into a second file, because
two copies is how they drift. **The builder needs an include**; until then the administrator's guide
is not complete for his role by your own definition.

**13. Small.** The eight-character password rule is only in the form; the API's create accepts any
length.

## The by-product: where "cannot be undone" had to be written

Six of the ten screens.

| Screen | What the guide had to write | What un-record has to reach |
|---|---|---|
| **Start the books on …?** | the books cannot be switched off again; the date changes only with a reason | nothing: reason required, nothing deleted. Already the pattern |
| **Balances brought forward** | changed only by **Re-open**, with a reason, kept for ever | nothing: already the pattern |
| **Chart of Accounts** | an added account cannot be deleted and its kind cannot be changed | a wrong kind has no way back at all, with or without a reason |
| **Add user** | the e-mail is spent for ever | finding 6; and deleting a user records who and when, **not why** |
| **Create Invoice** | cannot be deleted, only cancelled with a reason | nothing since last night's ruling landed; but finding 2 still offers a delete |
| **Are you sure?** (cancel) | a cancelled invoice cannot be brought back | by design; a wrong cancellation costs a new invoice number |

Built by the Track 5 guide agent (a Claude Code subagent), on Fable 5.2 (`claude-fable-5-2`).
