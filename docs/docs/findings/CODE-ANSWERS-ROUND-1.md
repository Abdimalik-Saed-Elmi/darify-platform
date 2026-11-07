# Answers read directly from the code

**Date:** 2026-11-06
**Source:** `fr-skyproperty` and `server-skyproperty`, read directly.
**Why this exists:** five items were sitting on the "waiting for management" list that the code
answers on its own. Three of them change a planned action.

---

## 1. S6 — resolved, and it is worse than the defect report says

**`src/utils/company-access.ts:16-38` and `:40-85`**

```ts
export function deriveMembershipStatus(endDate, expiringSoonDays, storedStatus) {
  if (storedStatus === MembershipStatus.CANCELLED) {
    return MembershipStatus.CANCELLED;        // ← returns BEFORE the date check
  }
  const now = new Date();
  if (endDate < now) return MembershipStatus.EXPIRED;
  ...
}
```

and then, in `resolveCompanyAccess`, **only** `EXPIRED` sets read-only:

```ts
if (status === MembershipStatus.EXPIRED) {
  return { readOnly: true, reason: "MEMBERSHIP_EXPIRED", ... };
}
return { readOnly: false, membershipStatus: status };   // ← CANCELLED lands here
```

The `CANCELLED` short-circuit happens **before** the end-date comparison, so a cancelled
membership can never become `EXPIRED`. It is not "writable until its end date" as the defect
report states — **it is writable for ever.** A company that cancelled two years ago still has
full write access today.

**The business question I raised is answered: there is only one `CANCELLED` state**
(`MembershipStatus` is `ACTIVE | EXPIRING_SOON | EXPIRED | CANCELLED`), and no state means
"revoked immediately". So the generous reading — *cancel now, keep what you paid for until the
period ends* — is not what the code does either. Under any business intent, this is a defect.

**The fix needs no new state.** Delete the short-circuit and let `CANCELLED` fall through to the
date check:

- end date in the future → treat as active. The paid-for period is honoured, which is the
  standard and fair behaviour.
- end date passed → `EXPIRED` → read-only, like every other expiry.

**S6 is cleared for Tier 1.** It was the one item I asked to hold; it no longer needs a business
answer. Keep the status reported to the UI as `CANCELLED` so nothing on screen changes; only the
read-only decision changes.

---

## 2. The scheduler is off, and nothing in the repository turns it on

**`src/index.ts:28` imports it. `src/index.ts:344` is `// startAutomationScheduler();`** — the
only two occurrences in the entire backend. `node-cron` is in `package.json` and is never used.
`.github/workflows/deploy.yml` has no `schedule:` trigger. `scripts/deploy.sh` ends at
`pm2 restart` and creates no timer.

So within the repository there is no path by which auto-invoicing, reminders, lease expiry or
membership expiry run on their own. If they run in production, it is through something outside
the repository — an OS cron on the server calling the endpoint, or a person pressing a button.

**And this raises the stakes on S1.** With the scheduler off,
`POST /admin/automation/run/:jobName` is not a convenience — it is the **only** way automation
ever runs, so it is in active daily use. Which brings us to:

---

## 3. S1 — confirmed, and the fix must not break a live workflow

**`src/controller/admin/automation/AutomationController.ts:31-35`**

```ts
const companyId =
  typeof req.query.companyId === 'string' && req.query.companyId.trim()
    ? req.query.companyId.trim()
    : req.user?.companyId;

const summary = await executeJob(jobName, { companyId });
```

The query parameter is taken verbatim. There is no check that it matches the caller's company
and no check that the caller is a platform administrator. Any company ADMIN can generate
invoices and send tenant reminders for any other company on the platform.

**The fix:** accept `companyId` from the query **only** when the caller is `GLOBAL_ADMIN`;
otherwise force `req.user.companyId` and ignore the parameter entirely.

**The caution:** because the scheduler is off, this endpoint is how real work gets done every
month. Before deploying, confirm who calls it and how. If an operator script passes `companyId`
while signed in as a company admin, that script breaks the moment the fix ships. Find it first.

---

## 4. The placeholder-email question — fabrication was forced, and there is no pattern in code

**`prisma/schema.prisma:576`** — `email String @unique` on `User`. Not `@@unique([companyId,
email])`. The index is **global across the whole platform**.

**`src/controller/admin/owner/OwnerController.ts:228-250`** — creating an owner requires `name`,
`email`, `password`. The handler does `prisma.user.findUnique({ where: { email } })` and rejects
a duplicate with *"Email already registered"*.

Two consequences:

**(a) Staff had no choice.** An owner cannot be recorded without an email, so every owner who
does not have one has an invented address. This is not sloppiness; the schema required it.

**(b) Fact 4.1 is already answered by the schema.** Because email is globally unique, the same
real person dealing with two client companies **cannot** share an address — they already have two
separate logins with two different emails. Q0.7's answer A (a Person belongs to one Company) is
not merely the better choice; it is what the data already is. There is nothing to decide.

**No generated-email pattern exists in the code** — I searched for the usual shapes and found
none. The addresses were typed by hand, so the pattern is whatever each staff member improvised
and cannot be guessed reliably.

**Recommendation, replacing the pattern-matching approach in the answers file:** during the
Person backfill, do not try to detect placeholders. Instead **produce a report of every owner
email grouped by domain, with counts**, and have a human mark which domains are fabricated. Real
addresses cluster into gmail, hotmail, yahoo and a handful of company domains; invented ones
stand out immediately as a long tail of one-offs or a single repeated fake domain. That is more
reliable than any rule, takes ten minutes to read, and gives an exact list rather than a guess.

Until that list exists, copy emails as-is and mark the Persons for review.

---

## 5. Owner-occupier profiles — the four conditions are detectable, with one wrinkle

**`src/services/ownership-creation.service.ts:108-145`**, `ensureTenantProfileForOwner`:

```ts
if (owner.email) {
  const byEmail = await tx.tenant.findFirst({
    where: { companyId, isDeleted: false, contactEmail: owner.email },
  });
  if (byEmail) return byEmail;          // ← reuses an existing tenant
}
return tx.tenant.create({
  data: { companyId, displayName: owner.name, contactEmail: owner.email,
          contactPhone: owner.phone ?? undefined,
          notes: `Owner-occupied profile for ${owner.name}`, isActive: true },
});
```

The marker is reliable: `notes` begins with `Owner-occupied profile for`. Same `companyId`, and
`contactEmail` copied from the owner. All four conditions in ADR-024 are checkable.

**The wrinkle:** when an existing tenant already matches on email, that tenant is **returned
unchanged** and never gets the note. So some owner-occupied leases point at tenant profiles with
no label. Those correctly fail the four-condition test and go to the candidate log — which is
the conservative outcome and needs no change. Expect the candidate log to be longer than the
linked set.

Second wrinkle, already handled: an owner with no email produces a profile with no
`contactEmail`, so condition 3 fails and the pair is logged rather than linked. Correct.

---

## 6. Collection names — three call sites in the repository, and a prefix convention already exists

Literal collection names appear in exactly three places:

| File | Usage |
|---|---|
| `src/prisma/backfill-is-own-company-utility.ts:18` | `db.collection("UtilityCompany")` |
| `src/prisma/purge-company-data.ts:76` | `$runCommandRaw({ delete: "RentPayment", ... })` |
| `scripts/migrate-business-type-to-pm.ts:37` | `db.collection("Company")` |

All three are inside the repository and would be updated by the rename commit. **This does not
answer fact 4.4**, which is about tools *outside* the repository — backups, reporting, BI. The
code cannot answer that; only you can.

**Also worth noting for step 2:** the schema already carries six `@@map` entries, and two of
them already use a `platform_` prefix — `platform_email_templates` and
`platform_waafipay_transactions`, alongside `company_waafipay_settings`,
`waafipay_transactions`, `waafipay_webhook_events` and `email_templates`. A prefix convention has
already started, inconsistently. The area register in step 2 should reconcile with these six
rather than ignore them, and the existing `platform_` pair is evidence that the seventh area is
a name the codebase was already reaching for.

This does not change the Q0.6 decision — deferring the rename to Phase 1 is still right, because
the risk is the live cutover, not the code. But it does mean the rename, when it comes, is
finishing something that was begun rather than imposing something new.

---

## 7. What changes on the action list

| Item | Was | Now |
|---|---|---|
| **S6** | Held, waiting for a business answer | **Cleared for Tier 1.** Fix is to delete the short-circuit; no new state needed |
| **Fact 4.1** (anyone at two companies?) | Waiting for management | **Answered by the schema.** Global email uniqueness makes it impossible. Nothing to ask |
| **Fact 4.2** (placeholder email pattern) | Waiting for management | **Approach changed.** No pattern exists. Produce a domain-grouped report and have a human mark the fabricated domains |
| **Scheduler** | Waiting for management | **Answered for the repository.** Nothing in it schedules anything. Still ask operations whether an OS cron exists on the server |
| **Fact 4.4** (external readers of collection names) | Waiting | **Still waiting.** Three in-repo call sites named; outside the repo is unknowable from code |
| **Fact 4.3** (units with no owner) | Waiting | **Still waiting.** This is data, not code |

So: **two facts drop off the list entirely, one changes shape, two remain.**

---

## 8. One thing to check before Tier 1 ships

The S1 fix changes who may pass `companyId`. Because the scheduler is off, that endpoint is the
live mechanism for monthly invoicing. Find every caller first — an operator runbook, a saved
request, a browser bookmark, a script on someone's laptop. If any of them passes `companyId`
while signed in as a company admin rather than a platform admin, it stops working on deploy day,
which is the first of the month for somebody.
