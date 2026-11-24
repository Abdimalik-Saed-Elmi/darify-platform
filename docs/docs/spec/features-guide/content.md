# Sukaan Features Guide, version 5: the words
#
# HOW TO EDIT THIS FILE (no technical knowledge needed)
#   * Lines that start with "#" followed by a space at the very top are notes and are ignored.
#   * Each page is a block that starts with a line like [feature], [cover], [about] or [modules].
#   * A feature page is written in this order: its heading (a line starting with "## "), the name
#     of its screenshot, the caption under the screenshot, one or two plain sentences of
#     introduction, the bullets (each starts with "- " and a **bold lead phrase**, then a colon),
#     and one coloured callout.
#   * Feature numbers are added automatically, in the order the blocks appear. The contents page
#     and the page numbers are worked out for you.
#   * "shot:" is the name of a picture in the shots folder. If the picture is missing the guide will
#     not build, so a page can never appear without a real screen behind it.
#   * "callout green:" is for why it matters, or an outcome. "callout blue:" is for a fact about the
#     product. Write it as:  callout green: Bold title | one or two sentences
#   * To take a page out of the guide, delete its block (and add one honest line to [modules]).

[cover]
logo: yes
tagline: Property Management Platform
title: Features Guide
subtitle: Property management, association management and real estate, on one platform
audience: For property companies, building managers, owners' associations and real estate teams
year: 2026

[about]
# What Sukaan Does
Sukaan is a complete, cloud-based system for property companies. It replaces spreadsheets, paper receipt books and scattered WhatsApp messages with one place to run your buildings, your owners' associations and your property sales.

### Three businesses, one system
- **Property management**: buildings, apartments, tenants and leases, monthly billing, payments with numbered receipts, owners, staff and reports.
- **Association management**: each owner's share, the budget, the levy, payments and receipts, arrears, and proof that the money adds up.
- **Real estate**: listings, offers and deposits, the title evidence chain, the double-sale check, the closing, and the handover into management.
- **One building, one record per unit**: a building is registered once and joins each business on its own dates; every unit keeps its whole story in one place.

### The monthly cycle, handled for you
- Set up your property: buildings, floors and apartments.
- Register tenants and sign them to a lease. The rent schedule is created automatically.
- Bill rent, deposits and service charges on one invoice, generated automatically each month.
- Remind tenants by SMS, WhatsApp and email, by hand or automatically before and after the due date.
- Collect payments by cash, EVC Plus, eDahab, bank or online through WaafiPay, with a numbered receipt for every payment.
- Issue each association owner's levy, record what they pay and reconcile it with the bank.
- Pay owners, suppliers and staff from your money accounts, and report with statements, collection reports and profit and loss.

### Who uses it
| Who | What they see |
| Company administrator | The full system: property, tenants, finance, staff and payroll, associations, real estate, operations, reports and settings. |
| Building manager | The same tools, limited to the buildings they are assigned to. |
| Property owner | Their own units, their statement and their maintenance requests. |
| Tenant | Their lease, invoices, payments, service bills and maintenance requests. |
| Service provider | A separate portal to bill water, electricity or waste for the units they serve. |
| Sukaan platform staff | Switch the association and real estate businesses on or off for each company. |

callout blue: Every company is separate | Each company's data, users, branding and integrations are private to that company.

# ---------------------------------------------------------------------------------------------
# PROPERTY MANAGEMENT (features 1 to 23: the wording of the version 3 guide, where unchanged)
# ---------------------------------------------------------------------------------------------

[feature]
## Dashboard — Your Business at a Glance
shot: dashboard
caption: The Sukaan dashboard
intro: The moment you sign in, the dashboard shows how your property business is doing today. No spreadsheets, no phone calls to the office.
- **Occupancy at a glance**: total units, how many are occupied, how many are vacant, and your occupancy rate.
- **Money in and out**: total collected, rent, security deposits, services, outstanding balances, expenses and net income.
- **Filter by period and building**: switch between all time, this month, this year or a custom range, for one building or all of them.
- **One-click shortcuts**: add a tenant, record a payment, create a lease, add a unit or log a maintenance request straight from the home screen.
- **Latest activity**: recent maintenance requests and expenses, so nothing slips through the cracks.
callout green: Why it matters | Owners and managers see the health of the whole portfolio in seconds, and can act on problems before they grow.

[feature]
## Buildings — Your Whole Portfolio in One Place
shot: buildings
caption: The buildings register
intro: Every property you manage lives in Sukaan, whether it is a large apartment block, a business centre or a single villa.
- **Register each building**: with its address, floors and details.
- **See the picture at once**: units, occupancy and the assigned building manager for every building.
- **Open any building**: to see its apartments, tenants and performance in one view.
- **Assign building managers**: so each team member only works on the buildings they run.
callout blue: Built for growing companies | Add as many buildings as your plan allows, and manage them all from one account.

[feature]
## Register a New Building — Seven Simple Steps
shot: building-new
caption: The Register New Building form
intro: Adding a property takes a few minutes. A step-by-step form with a progress bar walks you through everything, and you can save at any step.
- **1. Basic info**: building name, code, type (residential, commercial or mixed use), description and a cover photo.
- **2. Location**: address, city and country.
- **3. Details**: number of floors and units, year built, parking spaces, and the property manager's name, phone and email.
- **4. Amenities**: tick features such as elevator, covered parking, generator, water storage, 24/7 security, gym or swimming pool.
- **5. Gallery**: extra photos of the building.
- **6. Quick setup**: generate the building's apartments automatically, floor by floor.
- **7. Businesses**: tick which businesses the building is in (Real Estate, Association Management, Property Management). It has its own page further on in this guide.
- Mark one building as your **head office** if needed.
callout green: From empty to ready in minutes | With Quick setup, a new building and all of its apartments are ready to lease as soon as you save.

[feature]
## Apartments — Every Unit, Floor by Floor
shot: units
caption: Apartments grouped by building and floor
intro: Apartments are organised by building and floor, so your team can find any unit and see instantly whether it is rented or vacant.
- **Floor-by-floor view**: with vacant and occupied counts on every floor.
- **Add apartments**: one at a time, or in bulk with the Bulk pattern tool, which creates a whole floor or building in one step.
- **Set the details**: the rent, unit type, pricing and photos for each apartment.
- **Always current**: occupancy updates automatically from the leases, so it is never out of date.
callout green: Save hours of setup | Bulk creation turns what used to be a day of data entry into a few clicks.

[feature]
## Tenants — A Complete Record of Every Tenant
shot: tenants
caption: The tenant register
intro: Keep every tenant's details, lease, payments and history in one searchable register.
- **Register tenants**: with their contact details, unit and lease start date.
- **Move over quickly**: import tenants from Excel to leave your old system, and export to Excel at any time.
- **Find anyone**: search and filter by name, unit or status.
- **Tenant portal**: give a tenant their own login so they can see their invoices, payments and leases, and report maintenance issues themselves.
- **Full history**: open a tenant to see their leases, invoices, payments and balance.
callout blue: Better tenant relationships | Tenants can check their own balance and receipts online, which means fewer calls and disputes for your office.

[feature]
## Register a New Tenant
shot: tenant-new
caption: The Tenant Registration Form
intro: The tenant registration form captures everything you need to know about a new tenant, in one clear page.
- **Personal details**: title, full name, phone number, gender, date of birth (age is calculated automatically), nationality and email.
- **Identity**: ID type and number, plus an upload of the ID document (PDF, JPG or PNG).
- **Profile photo**: so staff can recognise the tenant.
- **References**: the name and phone number of a reference person, plus any notes.
- **Quick to start**: only the full name and phone number are required, so a tenant can be registered in under a minute and completed later.
- **What comes next**: after saving, create the tenant's lease and, if you wish, their portal login.
callout blue: Moving from another system? | Use Import Tenants on the tenant list to bring in all your tenants from an Excel file at once.

[feature]
## Tenant Profile — Everything About One Tenant
shot: tenant-profile
caption: A tenant's profile page
intro: Open any tenant to see their whole relationship with your company on a single page.
- **Money summary**: rent amount, total paid, outstanding balance and security deposit held.
- **Identity**: profile photo and ID document stored on file.
- **Contact information**: and the unit and lease they are on.
- **Portal access**: create a secure login in one click so the tenant can view leases, pay rent and receive reminders online.
- **Easy to change**: edit the tenant's details or go back to the list at any time.
callout green: One click, full picture | When a tenant calls about their balance, your staff have the answer on screen straight away.

[feature]
## Leases — Contracts Without the Paperwork
shot: leases
caption: Lease management
intro: A lease connects a tenant to an apartment. Sukaan uses it to plan rent automatically for the whole term.
- **One list**: every lease shows the tenant, unit, term, rent and status.
- **Automatic rent schedule**: generated for the full term of the lease.
- **Clear status**: track every lease as Active, Expired or Terminated.
- **Renew, terminate or archive**: and every past lease keeps its own history.
- **Owner-occupied units**: supported, where the owner lives in the unit and only pays for services.
- **Expiry reminders**: automatic reminders before a lease expires, so renewals are never missed.
callout green: Never miss a renewal | Sukaan tells you and the tenant in advance when a lease is about to end.

[feature]
## Create a Lease — Step by Step
shot: lease-new
caption: The create-lease form, with its progress rail on the left
intro: The lease form guides your staff through every detail in one scrolling page. A progress rail on the left shows which parts are complete.
- **Property**: the apartment and how often rent is billed (every 1, 3, 6 or 12 months). Only vacant apartments are offered.
- **Occupant and ownership**: the tenant, the unit owner, and whether the unit is rented or owner-occupied.
- **Lease term**: start and end dates, with quick presets such as 12 months.
- **Rent and charges**: monthly rent, payment period and discount.
- **Security deposit**: held as a guarantee, plus the estimated contract total.
- **Legal terms, attachments and notes**: the signed contract, IDs and anything else.
- **Save lease**: the unit becomes occupied and the rent schedule is created for the whole term.
callout blue: No mistakes, no double bookings | An apartment that already has an active lease cannot be leased again.

[feature]
## Invoices — Automatic, Accurate Billing
shot: invoices
caption: The invoices screen with the financial breakdown
intro: Invoices bill tenants for rent, security deposits and services (water, electricity and waste) together on one clear bill.
- **Auto-Generate Invoices**: creates the month's invoices for all tenants in one click, or on a schedule you choose.
- **Financial breakdown**: shows what was billed, paid and outstanding for rent, deposits and each service.
- **Filter and spot**: filter by billing month, status, due date or building, and spot overdue invoices instantly.
- **Clear status**: every invoice is Unpaid, Partially paid, Paid or Overdue.
- **Act from the list**: send reminders, record payments or download a PDF right from the invoice list.
callout blue: Services on the same bill | Meter readings for water and electricity become charges on the tenant's invoice automatically.

[feature]
## Invoice View — Every Detail of a Bill
shot: invoice-view
caption: An invoice with its payment status and quick actions
intro: Open any invoice to see exactly what is owed and what has been paid, then download or print it with your company branding.
- **The headline numbers**: amount due, total, amount paid and due date at the top of the page.
- **Who and what**: tenant, phone, property and unit details, with the billing period.
- **Charge by charge**: a breakdown of rent, water, electricity and waste.
- **Download or print**: a branded invoice with your logo, colours and contact details.
- **Quick Actions**: edit the invoice or go back to all invoices from one panel.
callout green: Answer questions instantly | Staff can show a tenant exactly what they owe and why, charge by charge.

[feature]
## Invoice and Receipt Design — Your Brand on Every Document
shot: pdf-design
caption: Settings, PDF documents, with a live preview
intro: This is what your tenants receive. Every invoice and receipt is a clean A4 PDF with your logo, colours and contact details.
- **Invoice**: bill-to details, property and period, a billing summary of each charge, payment instructions (such as your bank account), totals and a clear Amount Due.
- **Receipt**: the receipt number, the amount received, how it was paid, and a PAID stamp.
- **Design it yourself**: logo and size, brand colours, tagline, phone numbers, email, address, tax ID, bank details and footer text. A live preview updates as you type.
- **Send it on**: download, print, or send the PDF to the tenant by email or WhatsApp.
callout green: Look professional from day one | Branded documents build trust with tenants and owners, and make payment instructions impossible to miss.

[feature]
## Send Payment Reminders — SMS, WhatsApp and Email
shot: reminder
caption: The Send Payment Reminder window
intro: Click the bell icon on any unpaid invoice to remind the tenant. Choose one channel or all three at once.
- **Who and how much**: the window shows the tenant, their phone and email, and the outstanding amount with its due date.
- **Choose delivery channels**: SMS (through Hormuud), WhatsApp (through your linked WhatsApp number) and Email (through your company email). Each channel shows whether it is ready to send.
- **Compose the message**: a ready-made reminder is filled in with the tenant's name, amount, unit and due date. Edit it before sending if you like.
- **Attach the invoice**: add the invoice PDF to email and WhatsApp messages with one switch.
- **Always on record**: every message is logged, so you always know who was reminded and when.
callout blue: Manual or automatic | Send a reminder yourself whenever you need to, or let Automation send them for you on a schedule (see Automation).

[feature]
## Payments and Receipts — Every Dollar Accounted For
shot: payments
caption: Payments with receipt numbers, methods and owner accounts
intro: Record tenant payments in seconds. Sukaan issues a numbered receipt and splits each payment correctly between deposit, rent and services.
- **Record Payment**: against an invoice, or use Bulk Record Payment to enter many payments at once.
- **Any method**: cash, EVC Plus, eDahab, bank transfer and more.
- **A receipt for every payment**: each one gets a receipt number and can be sent to the tenant.
- **Summary cards**: total collected, rent, deposits and services collected.
- **Partial payments**: the invoice stays partially paid until it is settled.
- **Owner's share**: each payment shows the owner's net share, so owner statements are always right.
callout blue: Owners get paid correctly | Only the rent share counts as owner income. Sukaan deducts your service fee and tracks each owner's balance automatically.

[feature]
## Messages — Talk to Tenants on Any Channel
shot: messages
caption: Composing a message
intro: Send one-off messages to a tenant or any contact by email, WhatsApp or SMS, from the same screen.
- **Pick the channel**: Email, WhatsApp or SMS.
- **Choose a tenant**: their email or phone fills in automatically, or type any address or number.
- **Write and send**: a subject (for email) and your message, then send.
- **The message log**: records every email, WhatsApp and SMS: who it went to, when, who sent it, and whether it was delivered or failed.
- **Bulk SMS**: send one message to all tenants, the tenants of one building, all owners or all staff.
callout green: All your communication in one place | No more searching through personal phones. Every message to a tenant is on record.

[feature]
## Automation — Reminders That Send Themselves
shot: automation
caption: Automation settings
intro: Switch on automation and Sukaan does the routine work every month for you.
- **Monthly auto-invoices**: invoices are created automatically on the day and hour you choose.
- **Rent reminders**: before the due date, for example 7, 3 and 1 days before.
- **Overdue notices**: invoices past their due date are marked overdue, and tenants are reminded until they pay.
- **Lease expiry reminders**: for example 60, 30 and 7 days before a lease ends, to the tenant and your team.
- **Maintenance alerts**: when a repair request has had no update for too long.
- **Your choice of channels**: Email and/or SMS. Reminders are only sent during daytime hours in your time zone.
- **A job log**: shows what ran, when, and how many messages went out.
callout green: Collect rent faster | Timely, polite reminders are the easiest way to cut late payments, with no extra work for your staff.

[feature]
## Owners — Transparent Accounts for Property Owners
shot: owner-account
caption: An owner's account
intro: Many companies manage units on behalf of owners. Sukaan keeps each owner's account up to date automatically.
- **A running balance**: for every owner, with rent income in and service fees and charges out.
- **Owned units**: with their occupancy (rented or vacant) and the service fee for each unit.
- **Owner top-up**: record money an owner puts in, for example to pay for repairs.
- **Owner payout**: record money paid out to the owner from their balance.
- **Your fee, your way**: set the service fee per unit as a percentage or a fixed amount.
callout blue: Owners trust what they can see | Owners can also have their own login to see their units, statement and maintenance requests.

[feature]
## Maintenance — Track Every Repair
shot: maintenance
caption: Maintenance requests
intro: Log every problem reported in a building or unit, assign it to a staff member, and follow it until it is fixed.
- **Status and priority**: each request is Open, In progress, Completed or Cancelled, and Low, Medium, High or Urgent.
- **Assign it**: to a staff member responsible for that building.
- **Focus on what is urgent**: filter by building, status or priority.
- **Full repair cost**: expenses and supplies used for a repair are linked to the request, so you can see what each repair really cost.
- **Tenants can help**: they can report problems themselves from their portal.
callout green: Happier tenants | Nothing is forgotten, and you can show owners exactly what was repaired and what it cost.

[feature]
## Expenses — Know Where Every Dollar Goes
shot: expenses
caption: The expenses register
intro: Record all spending, such as security, cleaning, fuel and repairs, against the building it belongs to.
- **Complete records**: each expense has a category, the building (and unit if needed), an amount, a date and the money account it was paid from.
- **Summary cards**: total expenses, the filtered amount, this month's spending and the number of categories.
- **Search and filter**: by building or category.
- **Owner charges**: an expense on an owner's unit can be charged to that owner's account automatically.
- **Your own categories**: create expense categories to match how you run the business.
callout blue: Real profit, not guesses | Expenses feed straight into the Expenses report and Profit and Loss.

[feature]
## Finance — Cash, Mobile Money and Bank Accounts
shot: finance-accounts
caption: Finance accounts with live balances
intro: Finance accounts are the places your company holds money: the cash box, mobile-money wallets such as EVC Plus and eDahab, and bank accounts.
- **Every payment has a home**: each payment received goes into an account, and every expense and salary is paid from one.
- **Live balances**: for each account, always up to date.
- **Transfers between accounts**: for example banking the cash box, keep the balances right.
- **Account statement report**: every transaction in and out of an account, with the opening and closing balance.
callout green: Always reconciled | At the end of the day you know exactly how much should be in the cash box, the wallet and the bank.

[feature]
## Staff and Payroll — HR Built In
shot: staff
caption: The staff register
intro: Manage your team and pay them from the same system you use to run your buildings.
- **Staff records**: with designation, contact details and building assignments.
- **Salary structures**: with allowances and deductions.
- **Advances**: record salary advances, which are recovered from later payroll.
- **Payroll**: generate the monthly payroll for selected staff in one step, then pay it from a money account.
- **Payslips**: for every employee, ready to print or share.
callout blue: One system for everything | No separate payroll spreadsheet. Salaries show up in your expenses and profit and loss automatically.

[feature]
## Reports — Insights You Can Act On
shot: reports
caption: The reports centre
intro: Choose a report, apply filters, then print it or export it for your owners, accountant or management team.
- **Rent Collection**: paid and unpaid rent and deposits by month or year, exportable to Excel.
- **Expenses Report**: spending by category, building and month.
- **Occupancy and Vacancy**: occupancy rates and the list of vacant apartments.
- **Maintenance Cost Analysis**: repair costs by building, category and date.
- **Tenant History and Tenant Statement**: a tenant's full lease and payment record.
- **Account Statement**: every transaction in a cash box, mobile wallet or bank account.
- **Profit and Loss**: income, expenses and net profit for any period.
callout green: Ready for owners and auditors | Clear, printable statements build trust with property owners and make month-end simple.

[feature]
## Integrations — SMS, WhatsApp, Email and Online Payments
shot: integrations
caption: Settings, Integrations
intro: Connect Sukaan to the services you already use, so tenants get reminders and receipts automatically. Each company uses its own accounts.
- **SMS through Hormuud**: send text messages to tenants, owners and staff, such as rent reminders, notices and bulk announcements.
- **WhatsApp Web**: link your company WhatsApp by scanning a QR code, just like WhatsApp Web. Send messages, invoices and sign-in codes from your own number.
- **Email through Resend**: send invoices, receipts, notices and alerts by email, using your own templates.
- **WaafiPay**: let tenants pay rent online by mobile wallet.
- **Check before you go live**: each integration shows its status (Configured or Not configured) and has a test button.
- **Private to you**: credentials are stored encrypted and belong to your company only.
callout blue: Set up once, use everywhere | Once connected, the same channels power manual reminders, the message composer, automatic reminders and password-reset codes.

# ---------------------------------------------------------------------------------------------
# ASSOCIATION MANAGEMENT (features 24 to 34)
# ---------------------------------------------------------------------------------------------

[feature]
## Associations — Every Owners' Group on One Register
shot: associations
caption: The associations register
intro: When the flats of a building belong to different owners, those owners share the cost of running it. Sukaan keeps each owners' association on its own register, apart from your rental business.
- **One line per association**: its name, the flats it covers, the number of owners and the date it began.
- **Quotas at a glance**: a pill shows whether the association's quotas are complete, at 100%.
- **Open any association**: to see its flats, its owners and what they owe.
- **Register a new one**: in a single form, whenever a building's owners organise themselves.
callout blue: Built for the buildings you do not rent out | A flat can be rented through you, belong to an association, or both, and Sukaan keeps the records for each business separate.

[feature]
## Register a New Association — Shares That Always Add Up
shot: f3-02-sum-refused
caption: The form refusing shares that come to 70%, not 100%
intro: Name the association, tick its flats and give every flat its share of the building. Sukaan will not save it until the shares make a whole.
- **Name and start date**: the association's name and the day it takes effect.
- **Choose the flats**: tick the flats that belong to the association, from a list of your units.
- **How a mid-period change is shared**: choose whether a levy is split for the whole period or apportioned when an owner changes.
- **Give each flat its share**: type each flat's share as a percentage. This share decides what the flat pays and how much its vote weighs.
- **Shares must add up**: if they do not, a red message says so in Sukaan's own words, "Participation Quotas refused: The quotas add up to 70%. They must add up to exactly 100%.", and nothing is saved.
callout green: No half-finished associations | Because the shares must come to a whole, every levy that follows divides the budget exactly, with nothing missing and nothing extra.

[feature]
## Association Profile — Flats, Owners and Shares
shot: association-profile
caption: An association with its flats and their shares
intro: Open an association to see every flat it covers, who owns it, and what share each flat carries.
- **The headline figures**: number of flats, number of owners, the quota total and how a levy period is apportioned.
- **The flat roster**: each flat with its owner, the date they became its owner and the flat's share.
- **Correct it when it changes**: edit the association's details from the same page, and open its owners register in one click.
callout green: One page to start from | A new committee member can see the whole association in half a minute.

[feature]
## Owners and Their Shares — Who Holds What
shot: association-owners
caption: The association's owners and their combined shares
intro: An owner may hold one flat or several. This register groups them by person, so you see each owner once, with everything they hold.
- **One line per owner**: the flats they own and their combined share of the building.
- **Share by flat**: each owner's flats are listed with the share each one carries, so the owner can check their part.
- **Always up to date**: the owners come from your ownership records, so there is nothing to type twice.
callout blue: Owners are recorded once | The same person can own flats in your rental buildings and in an association, and is one person in Sukaan.

[feature]
## Budgets — Plan the Year's Costs
shot: association-budgets
caption: The association's budgets
intro: A budget is the amount the association needs to collect for a period: cleaning, security, generator fuel, lift service. Every levy starts from it.
- **Add a budget**: choose the period, enter the total and a short note of what it covers.
- **See them all**: every budget for the association, with its period, amount and status.
- **Cancel with a reason**: a budget made in error is cancelled, not erased, and the reason is kept.
callout green: Nobody guesses what they owe | Each owner's levy is worked out from the agreed budget and their share, so any owner can check the sum.

[feature]
## The Levy Run — Every Owner's Levy in One Click
shot: levy-run
caption: Running the levies for a month
intro: Once the budget is set, one click issues every owner's levy for the month, each in proportion to their flat's share.
- **See it before you run it**: the screen lists every flat with its share and what it will be charged.
- **Fair to the cent**: where the budget does not divide exactly, the spare cent is given to a named flat, and the screen shows which one and why.
- **Excluded flats**: if a flat is excused for a period, record it with a reason. The shortfall is shown, so the committee knows what is not being collected.
- **No double runs**: if the budget is missing or the month was already issued, the button tells you so instead of running.
callout green: A month's levies in seconds | What used to be a spreadsheet and an evening is one click, with the working shown.

[feature]
## Levy Notices — A Clear Bill for Every Owner
shot: levy-notice
caption: A levy notice, ready to print or send
intro: Each levy comes with a notice the owner can read in a minute: what is charged, for which flat, for which period, and by when.
- **A notice on every levy**: open it from the Notice button beside the levy.
- **Print or download**: a clean PDF carrying the association's name.
- **Plain figures**: the levy number, the period, the due date, the amount, what has been paid and what is outstanding.
callout blue: Every owner gets the same clear notice | Nobody has to ask what a charge is for.

[feature]
## Levy Payments and Receipts — Every Payment Recorded
shot: levy-payments
caption: Levy payments with their receipt numbers
intro: When an owner pays, record it once. Sukaan numbers the receipt and settles the oldest levy first.
- **Record a payment**: choose the owner, the amount, the date and how it was paid.
- **A numbered receipt**: print it or download it for the owner.
- **Part payments**: an owner can pay some now and the rest later, and the levy shows exactly what is left.
- **Corrections**: cancel a payment recorded in error, with a reason. It stays on record, marked cancelled.
callout green: Every dollar has a receipt | When an owner says they paid, the answer is on screen in seconds.

[feature]
## Recording a Payment — Checked Before It Is Saved
shot: f1-04a-overpayment-refused
caption: A payment larger than the levies still owed is refused
intro: Recording a payment takes four steps: the owner, the amount, how it was paid, and a final "Are you sure?". Sukaan checks the figure before anything is written.
- **Choose the owner and the amount**: pick the owner from the list, type the amount and choose the method, such as Bank transfer or Cash.
- **A last look**: a confirmation asks you to check the details, then "Yes, record payment" saves it and opens the numbered receipt.
- **Overpayment refused**: if the amount is more than the owner's open levies, a red message says "Payment exceeds what the levies still owe (488.00)", and nothing is recorded.
- **The receipt shows where it went**: the levies it settled, oldest first, with a preview ready to print.
callout green: A payment that cannot be right never gets in | The check happens before the receipt number is used, so the receipt book has no gaps and no mistakes.

[feature]
## Cancelling a Payment — Nothing Is Erased
shot: f2-03-levies-reopened
caption: The levies, with the cancelled payment's levies marked REOPENED
intro: A payment recorded by mistake is cancelled, not deleted. Sukaan keeps the payment, shows it as cancelled with the reason, and puts the levies it paid back on the books.
- **Cancel with a reason**: press Cancel payment, type why, and confirm. A message says "Payment cancelled".
- **The money goes back**: the amount comes back out of the association's bank account and the levies are owed again.
- **Marked on the levies**: each levy it had settled carries an amber REOPENED mark with the date and your note.
- **The receipt remembers**: it stays in the list, shown as Cancelled with the reason.
callout blue: The history stays whole | Auditors can see what was recorded, what was cancelled, by whom and why.

[feature]
## Arrears — Who Owes What
shot: arrears
caption: The association's arrears
intro: See at a glance which owners are behind with their levies, and by how much.
- **By owner**: each owner with the levies they have not yet paid.
- **How old is it**: a bar splits what is owed into not yet due, 1 to 30 days, 31 to 60 days and over 60 days.
- **As at any date**: choose the date, and the list shows what was owed on that day.
- **Totals that agree**: the figures come from the same levies and payments as everything else, so the list always matches the statements.
callout blue: Chase the right owner | The committee can see who owes, how much, and for which months.

[feature]
## The Statement — What Was Budgeted, Levied and Received
shot: statement
caption: The association's statement for a period
intro: A statement tells the committee the whole story of a period: what was budgeted, what was levied, what was received and what was not.
- **Choose the dates**: any period you like, from one month to a whole year.
- **Budget, levy and receipts**: the totals for the period, with the shortfall and any amount not yet issued.
- **Month by month**: each period with its budget, whether the levy was issued and for how many flats.
- **Each owner's own statement**: open it from the Owner statement button, and print either one.
callout green: Ready for the annual meeting | The committee can show and explain the year on a single page.

[feature]
## Reconciliation — Proof That the Money Adds Up
shot: reconciliation
caption: The reconciliation for a month
intro: At the end of a period, Sukaan checks three things against each other: what the bank holds, what the association's fund should hold, and what the owners owe.
- **One click**: run it for any period.
- **Every check shown**: each test has a tick or a cross, and a cross says in words what does not agree.
- **Saved as evidence**: every run is kept, so you can show that the books were checked each month.
callout green: Know the books are right | If the bank, the fund and the owners' balances agree, you can say so with proof in hand.

# ---------------------------------------------------------------------------------------------
# REAL ESTATE (features 35 to 41)
# ---------------------------------------------------------------------------------------------

[feature]
## Listings — What You Have for Sale
shot: listings
caption: The listings register
intro: Put any plot or unit up for sale, set an asking price, and watch it move from listed to sold.
- **One list**: each listing with its unit, asking price and state: Draft, Listed, Under offer, Withdrawn or Sold.
- **Possession shown**: a unit that is empty, or still let to a tenant, says so, so a buyer is never surprised.
- **Price protected**: the asking price cannot be changed while an offer is on the table.
- **Move it yourself**: withdraw a listing, or put it back on the market. The deal moves it for you once an offer is made.
callout blue: For sale does not mean out of management | A unit you manage can be listed for sale while its tenant stays, and both records agree.

[feature]
## Protected Prices — Hands Off While an Offer Is Open
shot: f4-03-price-refused
caption: Trying to re-price a listing that is under offer
intro: Once a buyer has made an offer, the asking price they are bargaining against must not move. Sukaan enforces it, so nobody can quietly change the price under a buyer.
- **Edit as usual**: open a listing and change its details, its notes or its possession.
- **The price is frozen under offer**: if you try to change it, a red message says "The asking price cannot change while an offer is being considered. Let the offer close or fall through first.", and the listing stays as it was.
- **Free again when the deal ends**: if the offer is withdrawn or falls through, the price can be changed again.
callout green: What the buyer was offered is what the buyer gets | The record of the asking price cannot be altered behind a buyer's back.

[feature]
## The Offer and the Reservation — From Interest to Commitment
shot: deal
caption: A deal in reservation, with its progress shown
intro: A deal follows the buyer from first offer, through a reserved unit, to the closing. The progress is always visible.
- **Record the offer**: choose the listing, the buyer and the price offered.
- **Reserve the unit**: once the deposit is taken, the deal moves to Reservation.
- **Progress at a glance**: Offer, Reservation and Closing, each with its date and the name of the person who moved it.
- **Walk away cleanly**: withdraw an offer, or record a deal that fell through, with the refund paid from the account you choose.
callout green: Every deal tells its own story | Dates, people and money are written down as they happen.

[feature]
## Deposits — Taking and Correcting a Deposit
shot: deposit
caption: Taking a reservation deposit
intro: A deposit is real money, so Sukaan treats it like a payment: it goes into one of your accounts, with a method and a date.
- **Take the deposit**: the agreed price, the deposit amount, the account it goes into and how it was paid.
- **Correct a mistake**: change a deposit with a reason of at least ten characters. The correction is shown, with the amounts before and after.
- **Forfeit or refund**: if a buyer walks away, keep the deposit as the seller's, or refund it from the account you choose.
- **No overdrawing**: a refund the account cannot cover is refused, with the reason.
callout green: Deposits you can trust | The deposit, every correction and every refund are on the record, with who did it and why.

[feature]
## Correcting a Deposit — Every Change Explained
shot: f6-09-deal-after-correct
caption: A deposit corrected from $7,000.00 to $6,500.00, with the reason in the history
intro: A wrong deposit is corrected openly. The old figure is not overwritten: the correction, its reason and both amounts are written into the deal's history.
- **Correct deposit**: enter the right amount and say what was wrong, in at least ten characters.
- **Confirmed before it counts**: an "Are you sure?" dialog, then a message says "Deposit corrected".
- **The money follows**: the cash and bank account is adjusted by the difference, so its balance stays true.
- **Read it later**: the history shows "Deposit corrected $7,000.00 to $6,500.00" with the reason, and who made the change.
callout green: A correction is a new line, never an eraser | Nobody can change a deposit without leaving a trail.

[feature]
## Forfeits Are Checked Too — Money Stays Where the Rules Put It
shot: f6-29-forfeit-refused-under-hold
caption: A forfeit refused because the sale is held for a possible double sale
intro: Keeping a buyer's deposit is a serious step. Sukaan applies the same double-sale check before it lets money change owner.
- **Forfeit the deposit**: when a buyer walks away, keep the deposit as owed to the seller, after an "Are you sure?".
- **Refused under a hold**: if the sale is held, a red message says "Forfeit failed: Sale refused: possible double sale" and names the hold and why, ending "Resolve the hold, with the parties, before closing."
- **Refunds from the account you choose**: a deal that falls through can refund the deposit, and the account's balance falls by the refund.
callout blue: The same rule everywhere | A held plot cannot be closed, forfeited or quietly dropped until a person has decided.

[feature]
## Title Evidence — The Chain Behind Every Plot
shot: title-chain
caption: A plot's title evidence with its completeness score
intro: Before you sell land, you need to know who owned it and how it was proved. Sukaan keeps the chain of owners and the papers behind each link.
- **The chain of owners**: each owner, the dates they held the plot and how they came by it.
- **The papers**: sale deeds, witnesses with their identity, elders' and municipal approvals, tax receipts and a survey, each attached to the link it proves.
- **A completeness score**: a grade and a score out of 100, with each check ticked or crossed, and a plain sentence for whatever is missing.
- **Where the plot is**: record its coordinates, to the accuracy your survey allows.
callout green: Know how strong the title is before you sell | A plot with a weak chain is visible at once, and you can see exactly what to collect.

[feature]
## The Double-Sale Check — Stopping One Plot Sold Twice
shot: hold
caption: A hold raised on a possible double sale
intro: When two records seem to describe the same land, Sukaan stops the sale before money changes hands, and asks a person to decide.
- **Three tests**: the same plot number, the same address, or coordinates a few metres apart.
- **The hold says why**: it names the other unit and its buyer, and shows what matched.
- **Cleared or upheld**: clear it if the plots are different, or uphold it if it is one plot sold twice, with a written reason.
- **Someone independent decides**: nobody who opened, moved or raised the deal may clear its hold. Another administrator must.
callout green: One plot, one sale | The check runs on every closing, so a mistake or a fraud is caught before the deal is final.

[feature]
## Who May Clear a Hold — Never the Person Who Ran the Deal
shot: f5-05-clear-refused
caption: The administrator who ran the deal is refused when trying to clear its hold
intro: A hold exists so that someone independent looks again. Sukaan makes sure the person deciding is not the person who made the deal.
- **Clear or uphold**: both need a written reason of at least twenty characters, and a date.
- **Refused for the deal's own people**: the message reads "Hold ... cannot be cleared by a user who raised or worked on deal .... Another user, who has not, must clear it."
- **A second administrator decides**: signed in as someone who never touched the deal, he can clear the hold, or uphold it, which blocks that sale for good.
- **The reason is kept**: on the hold and on the unit's history.
callout green: Nobody marks their own homework | The rule is built in, so it does not depend on anyone's good intentions.

[feature]
## Closing a Sale — From Agreement to Ownership
shot: closing
caption: A deal at closing, held for a possible double sale
intro: Closing is the moment the unit changes hands. Sukaan lets it happen only when everything it depends on is in order.
- **Start closing**: move a reserved deal to closing, with the date and the name of who started it.
- **Refused when it should be**: an open double-sale hold stops the close, and the screen says which hold and what to do next.
- **Closed means owned**: when a sale closes, the buyer becomes the owner and the title chain ends with them.
- **Refusals are recorded**: a refused attempt appears in the deal's history, so there is no doubt who tried what.
callout blue: Nothing closes by accident | The rules are the same for every deal and every administrator.

[feature]
## Handover — A Sold Unit Starts Its Next Life
shot: handover
caption: The Hand over unit dialog on a closed sale (Plot 19)
intro: Once a unit is sold, the new owner may want it managed. One step hands it over, and nothing is typed twice.
- **Hand over the unit**: on a closed sale, press Hand over unit, choose Property Management, an owners' association or No business yet, and the transfer date. The dialog explains that it moves the seller's ownership to the buyer, in one step, and that nothing is deleted.
- **The owner is carried across**: the buyer is recorded as the owner of the unit in the new business.
- **The sale is closed off**: the deal records that the unit was handed over, and when.
- **Seen in your buildings**: the unit now appears among your managed units, ready for a lease.
callout green: From sold to managed in one step | The buyer who becomes your client does not have to be entered again.

# ---------------------------------------------------------------------------------------------
# ONE UNIT, THREE BUSINESSES, THE SWITCHES
# ---------------------------------------------------------------------------------------------

[feature]
## The Unit's Whole Life — One Record Across All Three Businesses
shot: unit-life
caption: Plot 14: listed, sold, handed over and managed, on one timeline
intro: A unit never loses its identity. This is Plot 14: bought by a company client, sold on, and then handed over to be managed. Its whole story is one list, in plain words.
- **One timeline**: ownership began, listed, offer made, deposit taken, sold, handed over, management began, each with its date.
- **Newest first**: the latest event is at the top, so you see where the unit stands today.
- **Every business writes to it**: property management, associations and real estate each add their part, so you never ask three departments.
- **It never changes**: events are added, never edited or deleted. A mistake is corrected by a new line that says so.
- **It reads correctly always**: even if one business line is later switched off, its part of the story stays in the history.
callout green: The single best way to see what Sukaan is | Most systems manage a unit or sell it. Sukaan follows one unit through renting, owning in an association, and selling, and nothing is lost on the way.

# ---------------------------------------------------------------------------------------------
# ONE BUILDING, THREE BUSINESSES (added in version 5: the Dayax Apartments story, all from the running demo)
# ---------------------------------------------------------------------------------------------

[feature]
## Register a Building Once — The Businesses Step
shot: building-new-businesses
caption: The last step of the Register new building wizard: Businesses
intro: A building is registered one time, with its address, floors and photographs. The last step then asks which businesses it is in, so nothing about the building is ever typed a second time.
- **Tick each business**: the step says "Tick each business this building is in. A tick starts a dated attachment; clearing it ends one. Nothing is deleted." Each business has its own switch: Real Estate ("Sell the units of this building"), Association Management and Property Management ("Manage and let the units of this building").
- **Dated, never deleted**: a business is attached from a day and, later, ended on a day. The attachment stays on record.
- **A business your company has not bought is locked, not hidden**: its row carries a lock and says "This needs the Real Estate module." (or the Association Management module), so you can see what exists and ask for it.
- **Some ticks wait for the building to be saved**: Association Management shows "Available once the building is saved and has units." The title chain button says "Available once the building is saved."
- **Fees and the manager stay where they were**: "Mandate, fees and the manager are not set here: fee settings are under Owners, and the manager is assigned under Users."
callout green: One building, three businesses | The building is a single record. Real Estate, an owners' association and Property Management each take it, and leave it, on their own dates.

[feature]
## The Building Page — Where This Building Has Been
shot: building-businesses
caption: Dayax Apartments: its Businesses section, one row for each business, in date order
intro: Open a building and the Businesses section tells its whole story in three rows. This is Dayax Apartments, ten flats registered once.
- **Real Estate, ended**: "Jan 2026 – Aug 2026", 10 units, "$400,000.00 to $520,000.00" (what the company paid and what the flats sold for), marked Ended.
- **Association Management, active**: "since Jun 2026", 10 units, named "Dayax Apartments".
- **Property Management, active**: "since Sep 2026", 4 units: only the four flats whose owners asked for management.
- **Ended is a status, not a deletion**: the Real Estate row stays on the page after the flats were sold.
callout blue: Not every flat is in every business | The association covers all ten flats, Property Management only four of them, and the page shows each count.

[feature]
## The Association Page — The Building at the Top
shot: association-dayax
caption: The association's page: the building's own details at the top, then its shared parts
intro: An association does not retype its building. The page opens with the building as it was registered (its name, address, floors and photographs), and the association's own facts come below it.
- **The building at the top**: name, address, photographs, units and floors, read from the building record.
- **Shared parts, said plainly**: "The shared parts belong to the association, which means all the owners jointly." Lift, Stairs, Roof, Water pump, Generator and Guard house are listed as ticks.
- **Quotas complete**: a green badge on the heading says the shares add up, and the apportionment, "Whole period", sits beside it.
- **One click to the owners**: the Owners and Edit association buttons are on the same card.
callout green: Only the association's own facts are typed | Nothing about the building is asked for again when it joins an association.

[feature]
## Who Owns What — Said in Plain Words
shot: association-roster
caption: The unit roster and the association's details
intro: Under the building, the page lists every unit, who owns it today and the share it carries, with two plain sentences that stop a reader going wrong.
- **Each unit and its owner**: "Each unit belongs to its own owner, named here." Every row shows the unit, its floor, the owner, the date they became owner and the unit's share.
- **The seller is not an owner any more**: "An original owner who has sold the units is in the title chain, not listed here as a current owner."
- **The shares make a whole**: a total line reads "Adds up to 100%".
- **The association's details**: bylaws dated, founded, voting rule (By quota) and quorum (60.0%).
- **The committee**: further down, who holds office and from when: here Cali Nuur as Chair, Zahra Maxamed as Treasurer and Hodan Cumar as Secretary, each "in office" from 14 Jun 2026.
callout blue: Owners come from the ownership records | The people listed were made owners by the sale and the handover, so the association's roster is never typed in twice.

[feature]
## One Title Chain for the Whole Building
shot: title-chain-dayax
caption: The chain of owners for one flat: a prior owner, then "The company itself", then the buyer
intro: The papers behind a building are entered one time, for the building, and every flat carries them. The company that bought the building is an owner in the chain like any other.
- **Entered once**: the title chain is recorded on the building and Sukaan reports how many flats now have it ("10 units now have this chain").
- **"The company itself" as an owner**: the company is named as the owner for its own period, 10 Jan 2026 to 03 Aug 2026, and its name and national ID are not asked for.
- **Then each buyer**: Hodan Cumar is shown from 03 Aug 2026 as the "Current owner", acquired by Purchase.
- **The score says what is missing**: the flat reads "Partly evidenced" and names each missing paper in words, so the company knows what to collect.
callout green: The company can sell what it owns | Because the company is in the chain as an owner, selling its flats needs no workaround.

[feature]
## Hand Over Into No Business Yet
shot: handover-nobusiness
caption: The Hand over unit dialog with its choices open (Plot 19)
intro: When a flat is sold, the buyer simply becomes its owner. They do not have to join a business on that day.
- **Three choices**: "Hand over into" offers Property Management, An owners' association and "No business yet (the buyer simply becomes the owner)".
- **In one step, with nothing deleted**: the dialog says the handover ends the seller's ownership and starts the buyer's on the transfer date, and starts the role in the line you choose (or none).
- **Join later**: a flat handed over into no business can be taken in later by a Property Management or Association tick on its building, like any other flat.
- **The deal remembers**: its page reads "Handed over Aug 10, 2026 to the buyer, in no business yet".
- **A note on the dates**: in this demonstration the Dayax sales are dated August 2026, not March, because the demo company's books start on 1 August 2026 and no money may be dated before that.
callout blue: A sale is not a commitment to manage | The buyer decides whether to let the flat, share it with an association, or just own it.

[feature]
## The Proof, Part 1 — What He Owes the Association
shot: arrears-dayax
caption: The association's arrears: one owner, $333.00
intro: Faarax Yuusuf owns two flats in Dayax Apartments. The association's arrears screen shows what he owes it for November, and nobody else.
- **One owner, one amount**: "Faarax Yuusuf, 2 open levies, oldest due 05 Nov 2026", $333.00 owed, "Total, 1 owner".
- **Aged**: the bar puts the whole $333.00 under "1-30 days", and the row says "8 days" overdue.
- **Only levies are here**: the screen is the association's ledger. Rent and management fees do not appear on it.
callout blue: His share of the shared costs | $333.00 is his two flats' share of the association's November budget. Hodan Cumar, Cali Nuur and Zahra Maxamed paid theirs.

[feature]
## The Proof, Part 2 — What the Company Owes Him
shot: owner-ledger-faarax
caption: Faarax Yuusuf's owner ledger: $720.00 owed to him by the company
intro: The same person also let his two flats through the company. His owner ledger, a different book, shows what the company holds for him.
- **$720.00 to his credit**: the ledger balance on the page, built from two rents of $400.00 (Rent payments RCP-2026-00092 and RCP-2026-00093), each less a $40.00 management fee.
- **A separate book**: this ledger carries rent and fees. The $333.00 levy does not appear on it.
- **Never mixed**: the same person owes the association $333.00 and is owed $720.00 by the company, and neither figure changes the other.
- **A note on what is not built**: a trading profit and loss for real estate (what the company made on buying and selling the flats) is not in the product yet.
callout green: One person, two accounts, no confusion | Owing in one business and being owed in another is shown in two places, each correct on its own.

[feature]
## The Module Switch — How a Company Gets Each Business
shot: module-platform
caption: Sukaan platform staff switching a company's businesses on
intro: Property management is part of every company's account. Association management and real estate are switched on for the companies that choose them.
- **A switch for each business**: platform staff turn association management and real estate on, or to read-only, for each company.
- **Always with a reason**: every change asks why, and the reason is kept.
- **Read-only, not gone**: a business set to read-only still shows everything it holds, but nothing new can be entered.
- **Takes effect at once**: when a business is switched on, its menu appears for the company's administrators.
callout blue: Every company is separate | Switching a business on for one company changes nothing for any other.

[feature]
## Module Access — Who in Your Company Uses What
shot: module-company
caption: The company's own module access screen
intro: Once a business line is switched on for your company, you choose which of your people may use it.
- **A row for each person**: each member of staff, with a switch for association management and real estate.
- **Menus follow the choice**: people see the Association and Real Estate menus only if they are allowed to use them.
- **Clear when something is not available**: if your company has not been given a business line, the screen says so and tells you to contact Sukaan.
callout blue: Built for growing companies | Start with property management, and add the other businesses when you are ready, with no new system to learn.

[modules]
# Additional Modules
Sukaan also includes the following modules, available to every company on the platform:
| Module | What it gives you |
| Services | Meter readings, service bills, and a portal for water, electricity and waste providers. |
| Inventory | Supplies, stock levels and low-stock alerts, linked to maintenance jobs. |
| Shop (POS) | Sell products to tenants, on credit or paid, with a separate shop account per tenant. |
| Unit types and assignment | Unit types (studio, 2-bedroom, shop) and who is on each unit. |
| Email templates | Your own invoice, receipt and notice emails, filled in automatically. |
| Recycle bin | Deleted invoices and payments go to a recycle bin first, so mistakes can be undone. |
| Users and security | User roles, two-factor sign-in, password reset by code, and audit logs. |

Working in Sukaan, with no screen in this guide yet:
| Coming | What it will give you |
| Changing an association's membership | Adding or removing a flat, with a new schedule of shares. Works, no screen yet. |
| Association owner portal | Association owners signing in to see their own levies, receipts and statements. Planned. |
| Deal papers | Attaching the signed offer and agreement to a deal. Planned. |
| Handover with new shares or joint buyers | Handing a sold unit into an association with fresh shares, or to joint buyers. Works, no screen yet. |
| Real-estate profit and loss | Profit on buying and selling units. Not built yet. |
| A register of title chains | One list of every plot's chain with its score and current holder. Planned. |
callout green: Ready to see it live? | Contact us for a live demonstration of Sukaan using your own buildings, associations and plots.
logo
