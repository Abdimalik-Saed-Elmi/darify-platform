# The user guide: one role, five screens

Your 18:40 note: *"One role, five screens, built under every rule above, with its captures. Send me
that and nothing else."* This page is what came with it, and nothing else was built.

**The role: the building manager.** It is the clerk your brief names — the person who registers a
tenant, raises an invoice and takes the money — and it is the role with the most to say under *"what
this role cannot do, and why"*, because a manager has no books, no profit and loss and no balance
sheet. The guide is `Sukaan-User-Guide-Manager-v1.pdf`; its words are
`docs/spec/user-guide/manager/content.md`, which anyone can edit without touching code.

## The three conditions, before a single capture

### 1. The capture tool can photograph a dialog

**What was wrong, measured rather than guessed:** a dialog is `position: fixed` over an overlay that
dims the page. The tool only knew `fullPage`, which stretches the capture to the whole document
height while the dialog stays at the top of the viewport — so the picture came out a sheet of grey
with a box floating in the corner.

It now has two new steps, and both are in the manifest that made these captures:

- `waitDialog: "Are you sure?"` — waits for a dialog to be **open and settled** (a Radix dialog is a
  portal outside the page's own tree, so waiting for text on the page can pass before it is there),
  and for one of them to say what you expect.
- `shot` with `dialog: true` — the screen as the person sees it, the dialog over the dimmed page —
  or `dialog: "only"`, the box alone, cropped to itself, for a page that needs the fields big enough
  to read.

**Screen 5 of this delivery is a dialog**, and it is the one where money moves, so the fix is proved
by the deliverable rather than by a note.

### 2. The demo was rebuilt with data worth photographing

The demo was reset and reseeded on the landed build before any capture. What the manager's own
screens now show, and what is in the pictures:

| | |
|---|---|
| His buildings | **Waberi Heights** and **Hodan Towers**, named in the band at the top |
| Units | **30** units, **22** occupied (73%), **8** vacant, **22** tenants |
| Money | **$40,387.80** collected all time — rent $26,597.00, deposits $9,810.00, services $3,980.80 |
| What is owed | **Outstanding $2,598.30**, and three unpaid invoices, all three overdue |
| Repairs | **Air conditioner not cooling** (In Progress) and **Kitchen tap dripping** (Open) |
| Tenants | real names — Hodan Abdi Farah, Asha Ahmed Jama, Yusuf Omar Mohamud — not "Tenant 1" |

**No $0.00 screen is in the guide, and no pink rectangle is in any capture.**

### 3. One landed build, one window size, one signed-in user

Every capture is from the landed build, **1366×768** (the size you used yourself at 14:25), at
2× for print, signed in as the one manager, in one run. No capture in this delivery came from any
other run.

## The five screens, in the order of the work

1. **Dashboard** — where the day starts: Outstanding and Pending maintenance first, by your ruling.
2. **Register Tenant** — the person.
3. **Invoices** — where he finds what is owed.
4. **Record Payment** — the money.
5. **Are you sure?** — the confirmation dialog that actually moves it.

**Screen 3 was going to be Create Invoice, and the guide would not let me write it.** See the next
section: the screen opens for a manager and its tenant list is empty, so a manager cannot raise an
invoice. It is at the back of the guide, in the "weli ma diyaarna" list, with no capture — which is
your rule 1 working as intended.

## What the guide found, by trying to write it

**`GET /api/v1/manager/tenants` answers 500.** Every tenant list a manager opens — the Tenants
screen itself, and the tenant picker inside Create Invoice — fails. On the screen it reads
*"No tenants found."*; in the log it is:

> `Executor error during aggregate command on namespace sukaan_demo.Tenant :: The argument to $size
> must be an array, but was of type: missing`

The cause is the same trap that bit the invitation work today: the manager's visibility filter asks
for tenants with **no lease rows** (`leaseTenants: { none: … }`), and Prisma on MongoDB turns that
into `$size` over a field that is **missing** on any tenant document that has never had a lease —
which is **every tenant the moment they are registered**. So the screen that registers a tenant
quietly makes the screen that lists them fail.

I have not fixed it: it is an API change, it needs its own gate, and you asked for five screens and
nothing else. **It is the first thing I would do next**, because a manager's day starts on that
list.

## The by-product you asked for: where "cannot be undone" had to be written

> *"Every screen where the guide has to write it is a place Phase 2's un-record work has to reach.
> Write that list as you go and give it to me."*

From these five screens, two:

| Screen | What the guide had to write | What Phase 2 has to reach |
|---|---|---|
| **Create Invoice** | an invoice cannot be deleted; the only way back is **Cancel** — **and the system does not ask why** | `cancelInvoice` sets the status and the balance and takes no reason at all. The invoice stays visible, which is right; nobody will ever know what it was cancelled for |
| **Record Payment** / **Are you sure?** | a payment can be cancelled, **and a reason is required** ("Give a reason for cancelling this payment"); the record stays and the books are reversed. What cannot be undone is the **Receipt** already in the tenant's hand | **nothing — this one is already the pattern the rest should copy.** It is the shape your un-record ruling asks for, working today |

Two more, which belong on the same list:

- **Register Tenant** has no "cannot be undone" line, because a tenant *can* be removed — but that
  removal records **who and when and not why**, the hole your un-record list already names.
- Writing these five lines turned up the sharpest one by itself: **cancelling an invoice asks for no
  reason, while cancelling a payment demands one.** Two neighbouring screens, two different rules,
  and the guide would have had to teach both. You said the guide would find them more honestly than
  a code search; this is the first one it found.

## The terms I could not set myself

Your rule: *"No term is translated by guesswork… everything else comes to me in a batch."* These are
the words I needed for five screens and could not take from your nineteen. I have written the guide
**around** them — describing rather than naming — so nothing in the document is a guess. Give me the
Somali and they become single words instead of phrases.

| English, as the screen says it | What I wrote instead |
|---|---|
| **Payment** | "lacagta la qaatay" |
| **Payment method** | "sida lacagtu u timid" |
| **Cash & Bank** | "xisaabta lacagtu gashay" |
| **Due date** | "maalinta uu lacagtu dhammaanayo" |
| **Discount** | "haddii qayb laga dhimay" |
| **Correction** | "sax, oo sabab qoraal ah loo baahan yahay" |
| **Cancel** (an invoice) | "la joojiyay" |
| **Occupied** | "la kireeyay" |
| **Dashboard** | "shaashadda ugu horreysa" |
| **Period / Payment month** | "muddada / bisha" |

## One thing the guide found in the system

The screens use **two different words for the same thing**: the invoice form asks for a **Unit**, and
the manager's own quick actions say **Apartments**. The guide must use what each screen says, so a
reader meets both words for one thing. It is one label either way, and it is your call which of the
two the system should say everywhere.

## One more thing the walk found, while the demo was being rebuilt

Phase 6's acceptance walk ran on this same build and got through the new onboarding wizard without
anybody typing a password — and then stopped at the invitation link, because the link said
**`http://localhost:3000`** while the demo's web runs on 3215. The link's host comes from the API's
`FRONTEND_URL`. **If that is not set correctly in production, every invitation ever sent points at
the wrong place** — and the person it was sent to can never set a password. It is one environment
variable, and it belongs on the deployment list beside the credential rotation.

## What is in the delivery

| | |
|---|---|
| The guide | `docs/spec/Sukaan-User-Guide-Manager-v1.pdf` — 11 pages: cover, contents, the role, five screens, what he cannot do, what is not ready, the glossary |
| Its words | `docs/spec/user-guide/manager/content.md` — plain text, anyone can edit it |
| Its captures | `docs/spec/user-guide/shots/manager/` — one run, one build, 1366×768 at 2× |
| The builder | `docs/spec/user-guide/build.mjs` — a screen with no capture, or missing one of your five parts, **fails the build** |
| The capture manifest | `demo/manifest-user-guide-manager.json` in the capture tool's worktree |

**Nothing else was built.**
