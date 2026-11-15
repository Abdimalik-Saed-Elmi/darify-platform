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

### 3. One landed build, one window size, one signed-in user

Every capture is from the landed build, **1366×768** (the size you used yourself at 14:25), at
2× for print, signed in as the one manager, in one run. No capture in this delivery came from any
other run.

## The five screens, in the order of the work

1. **Dashboard** — where the day starts: Outstanding and Pending maintenance first, by your ruling.
2. **Register Tenant** — the person.
3. **Create Invoice** — what they owe.
4. **Record Payment** — the money.
5. **Are you sure?** — the confirmation dialog that actually moves it.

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
