# The sidebar's remaining headings — the owner's 08:00 note, section A

Built 15 November 2026, 08:10 to 08:35, from the owner's addition of 08:00. The demo
is running on it. Captures: `docs/demo/dayax/run8-sidebar-headings/`.

## What was built

One named extension to the navigation's section type, `heading?: string`, and one pure
function, `withSectionHeadings`, applied after the existing flag functions exactly as
`withInHouseUtilityRoutes` and `withBusinessLines` are — the pattern the file's own
allowlist entry blesses. The heading is drawn with the existing `SectionDivider`, the
same component the four business headings already use, so there is one heading style in
the sidebar and not two.

| Heading | Modules under it |
|---|---|
| FINANCE | Money & Books |
| REPORTS | Reports |
| SERVICES & SUPPLY | Services, Shop & Stock |
| HUMAN RESOURCES | Staff |
| COMMUNICATION | Communication |
| ADMINISTRATION | System |

Three properties the ruling demanded, each verified in the browser rather than asserted:

1. **A heading is a label.** `SectionDivider` renders a `<p>`; it has no handler, no
   `aria-expanded`, no href. After the change, `document.querySelectorAll('[aria-expanded="true"]')`
   on `/dashboard/admin` returns **nothing** — every group is closed and no heading is a group.
2. **The accordion is untouched.** On `/dashboard/admin/financial/payments` exactly one
   group is open, "Rent & charges", opened from the route with nothing stored.
3. **A heading is drawn only where it changes**, so Shop & Stock sits under SERVICES &
   SUPPLY without the label being repeated. Verified by `data-nav-heading`, which is set
   only on the section that draws one.

The plain rule that used to open the module list is not drawn when a heading is drawn in
its place, so the separation is made once.

**Administrator's list only.** The same map over a manager's five modules puts a heading
above every single line. "A heading with one item under it is usually noise" — five of
them over five modules is the noise, not the cure. One line to extend it.

Nothing moved: `adminRoutes`, `managerRoutes`, `propertyOwnerRoutes`, `utilityRoutes` and
`tenantRoutes` are byte-identical. No label, href, order or grouping changed.

## The two facts he asked for, measured

### Communication is a tenant and owner channel, not Human Resources

Two screens — `app/dashboard/admin/notifications` (SMS) and `app/dashboard/admin/messages`.

- SMS has four audiences (`notifications/send-sms/page.tsx:39-52`): `ALL_TENANTS` (the
  default, `:60`), `BUILDING_TENANTS`, `OWNERS`, `STAFF`.
- Messages sends EMAIL / SMS / WHATSAPP to a tenant picked from a list
  (`messages/_components/types.ts:1`, `ComposeMessageDialog.tsx:171`).
- What the log says each message was **about** — `src/constants/notification-entities.ts`
  in the API — is the decisive evidence: `INVOICE`, `PAYMENT` (a receipt), `UTILITY_BILL`,
  `UTILITY_UNIT_STATEMENT`, `OWNER_INVOICE`, `OWNER_INVOICE_PAYMENT`, `LEASE`,
  `MAINTENANCE_REQUEST`, plus two legacy rent types. **Six of the ten are money documents.**
- The senders are the money services themselves: `services/financial/invoice-reminder.service.ts:558,603`,
  `services/financial/payment-receipt.service.ts:486,538`, `services/jobs/lease-expiry.job.ts:91,105`,
  `services/jobs/maintenance-idle.job.ts:69`.

By the owner's own sentence this is not Human Resources. He left two homes — under Finance,
or on its own — so the module kept its position and carries its own heading as a **holding
state**. In a single column anything under a heading reads as belonging to it; leaving
Communication unlabelled below Staff would have asserted the one answer his rule rules out.

### Reports spans occupancy, maintenance and the shop

`SidebarRoutes.tsx:347-390`: **Property** — Rent Collection, Occupancy & Vacancy, Tenant
History, Tenant Statement, Maintenance Costs, Meter Readings. **Money** — Cash & Bank
Statement, Expenses. **Shop** — Stock Valuation. Plus Service Profit when the company runs
its own service provider (`withInHouseUtilityRoutes`).

Six of nine are property, one is the shop, two are money. His sentence resolves itself:
Reports is not a finance module and gets its own heading. Built as such.

### A better neighbour for System

None. Communication was the only candidate and the evidence above rules it out. Dropping
ADMINISTRATION saves 38px and leaves System last, where it already is.

## The measurement

Measured in the browser at 1366×768 on the built app, signed in as a full company
administrator with all three business lines, every group closed.

| | Nav content | Whole sidebar | Against 768 |
|---|---|---|---|
| Before | 837px | 963px | 195px over |
| With the headings | 1051px | **1177px** | **409px over** |

Chrome (logo plus footer) is 126px; the scrolling area at 768 is **626px**. A closed module
line is 32px, a heading 38px, Dashboard 41px.

**The arithmetic that settles it:** eleven top-level modules, Dashboard and ten headings —
the four business ones plus these six — is `352 + 41 + 380 = 773px`, **147px over 626**,
with every business line collapsed to a single line and every margin zero. With ten
headings the list cannot fit one screen however it behaves. That is structure, and it is
the owner's.

**A correction:** the 1017px reported at 06:20 was a sum of parts. Measured directly it is
963px before the headings. The conclusion is unchanged.
