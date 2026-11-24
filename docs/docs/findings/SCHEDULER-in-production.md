> **Superseded 2026-11-07 (ADR-049)** as a question about production: the deploys and the "has anyone pressed Run now" worry belong to the predecessor system; the current system has no production. **Still true of this code:** `startAutomationScheduler()` is commented out (defect O1), which is now a Phase 1 decision about this system, not a question about a live server.

# Is anything triggering automation in production?


> **Correction, 2026-11-06 (later):** The dates below come from a stale local clone, which stopped at `6c14c74`. The current `aksitsinc/server-skyproperty` remote shows that `startAutomationScheduler()` was commented out in `337d6fc` (2026-09-02). It is also commented out at `aebf690`, the last successful production deploy (2026-10-01). So if production runs that build, the scheduler is **off**, and has been since the 2026-09-30 deploy. Before that, the 2026-06-14 build had it live. See `DEPLOY-PATH.md` §6; its server commands S1 to S5 replace B1 to B5.

**Date:** 2026-11-06. **Defect:** O1 (EXISTING-DEFECTS §3), the human question in ADR-034.
**Method:** read-only reading of `Backend/`, `Frontend/` and the predecessor `c:\dev\property-management-system`, plus read-only `git log`, `git log -S` and `git show`. No database or server was touched. **Server logs aren't available locally**, so no claim below rests on them.
Every claim is labelled **[E]** (evidence: path:line or commit) or **[I]** (inference).

## Verdict

- **[E]** In the code checked in as the Sukaan baseline, nothing schedules any job. The only scheduler is commented out, and no other timer, cron, CI schedule, platform cron or secret-guarded job endpoint exists.
- **[E]** The predecessor repo's history has the scheduler **live** in every commit from the first (`f91a1c1`, 2026-05-09) to the last (`6c14c74`, 2026-08-18). The comment-out isn't in any history available locally. It appears for the first time in the Sukaan baseline `bb33179` (2026-11-06, a single squashed "Initial commit").
- **[I]** So **production may well be running the scheduler**. If the droplet's checkout is still `aksitsinc/server-skyproperty` and that remote's `main` never commented the call out, it runs every hour. This can only be settled on the droplet or in the database (see the questions at the end).

## 1. The scheduler itself

- **[E]** The call is commented out at `Backend/src/index.ts:343-344` (`// console.log(""); // startAutomationScheduler();`). The import is still live at `index.ts:28`.
- **[E]** `Backend/src/services/jobs/scheduler.ts:11-53` uses **node-cron** (`package.json`: `node-cron ^4.2.1`), not setInterval.
  - It does nothing if `AUTOMATION_DISABLED === 'true'` (`:13-16`).
  - The main tick uses `AUTOMATION_CRON`, default `'0 * * * *'` (hourly, UTC) (`:19`), and runs every job except the demo job **in sequence** (`:20-30`).
  - A second tick runs `* * * * *` for `scheduled-demo-messages`, marked "TEMP", with an in-process overlap guard (`:33-52`).
- **[E]** Jobs (`services/jobs/registry.ts:17-28`). Gates are per Company: `isActive`, not `isDeleted`, and `CompanySettings.automationEnabled` (default true, `schema.prisma:257`).

| Job | Effect | Extra gate (skipped when `companyId` is passed, that is "force") |
|---|---|---|
| `auto-generate-invoices` | Creates rent Invoices (`auto-invoice.service.ts:122-144`, `notes: 'Auto-generated from lease rent'`) and sets `CompanySettings.autoInvoiceLastRunAt` (`auto-invoice.job.ts:59-62`) | `autoInvoiceEnabled` (default **false**, `schema.prisma:268`), local day and hour, once per month (`auto-invoice.job.ts:31-53`) |
| `rent-due-reminders` | Email or SMS reminders, `NotificationDelivery.dedupeKey = invoice_due:<inv>:d<N>` | Local hour 08:00 to 20:00 (`rent-due-reminders.job.ts:46`; `invoice-reminder-rules.ts:23-24`) |
| `rent-overdue` | Sets Invoice PENDING to OVERDUE (`rent-overdue.job.ts:69-72`, which runs **before** the automationEnabled check at :77) and sends reminders `invoice_overdue:<inv>:day:<date>` | Same hour gate (:78) |
| `owner-invoice-overdue` | Sets OwnerInvoice to OVERDUE (:80-83) and sends reminders `owner_invoice_overdue:<inv>:day:<date>` | Hour gate (:89) |
| `lease-expiry-reminders` | Reminders `lease_expiring:<lease>:d<N>:u:<k>` (`lease-expiry.job.ts:14-15`) | none |
| `lease-auto-expire` | Lease ACTIVE to EXPIRED through `expireLease` (`lease.service.ts:525-543`), and heals Unit statuses | none |
| `maintenance-idle` | Alerts `maint_idle:<id>:day:<date>:u:<k>` | `maintenanceAlertsEnabled` |
| `membership-expiry` | CompanyMembership to EXPIRED, audit `MEMBERSHIP_EXPIRED`, optional `Company.isActive=false` plus audit `COMPANY_AUTO_DISABLED` (`membership.service.ts:145-209`). **Ignores `companyId`** and processes every Company | `autoDisableOnExpiry` for the disable step only |
| `scheduled-demo-messages` | Sends due `ScheduledDemoMessage` rows and sets `status` and `sentAt` | per-minute tick |

- **[E]** `executeJob` keeps the last run summary **in memory only** (`runner.ts:4,15`). No run-log model exists.

## 2. Git history

- **[E]** Sukaan `Backend/` has one commit, `bb33179` 2026-11-06, "Initial commit: Sukaan API baseline", remote `Abdimalik-Saed-Elmi/sukaan-api`. There is no history before it. `Frontend/` likewise has one commit, `09a6374`.
- **[E]** Predecessor `server-skyproperty` (remote `aksitsinc/server-skyproperty`, 31 commits, last fetched 2026-08-18 02:57 according to `.git/FETCH_HEAD`). Running `git log -S startAutomationScheduler` returns only `f91a1c1` (2026-05-09, "first commit"). That commit calls it live at `src/index.ts:339`, with cron `'0 2 * * *'` (daily at 02:00 UTC).
- **[E]** `3f5d3df` (2026-08-02, "Add messaging, email templates, job demo, auto-invoice, …") is the only later commit that touches the scheduler. It changed it to hourly and added the demo tick, and the call stayed live.
- **[E]** At predecessor HEAD `6c14c74` (2026-08-18) the call is **live** at `src/index.ts:365`. That registry has no `membership-expiry` and no `owner-invoice-overdue`. The local `dist/index.js:260` (built 2026-05-10) also calls it.
- **[E]** The membership code and the read-only lock aren't in the predecessor at all (`git log --all -S "CompanyMembership"` returns nothing). So the Sukaan baseline contains roughly three months of work, August to November, whose commits exist somewhere else.
- **[I]** The comment-out was made in that missing window, for a reason no available record states. No replacement was added in the baseline.

## 3. Every other trigger path checked

| Path | Finding |
|---|---|
| HTTP run endpoint | **[E]** `POST /api/v1/admin/automation/run/:jobName` (`routes/admin/automation/Automation.Routes.ts:10`, mounted `routes/admin/index.ts:152`), ADMIN only (`:76`), blocked when the Company is read-only (`:73`). A `companyId` (query or the caller's own) forces the run past the day and hour gates. No route takes a cron secret: searching `src/` for `CRON_SECRET`, `x-cron` or `/cron` finds nothing |
| Frontend buttons | **[E]** "Run jobs now" lists **every** job, including `membership-expiry`, on `Frontend/app/dashboard/admin/settings/automation/page.tsx:533-578` (and the utility copy, `dashboard/utility/settings/automation/page.tsx:204`). The page tells the client "Jobs run hourly (UTC cron) when automation is enabled" (`:271-273`) and "Last run summary per job (in-memory on API)" |
| Manual invoice generation | **[E]** `POST /admin/financial/invoices/auto-generate` (`Financial.Routes.ts:102`, `InvoiceController.ts:1218-1246`) calls the **same** `autoGenerateInvoicesForCompany`, with the same `notes` text, but doesn't set `autoInvoiceLastRunAt`. **No Frontend caller was found**: the "auto-generate" page actually posts to `/invoices/bulk-generate` (`admin/financial/invoices/auto-generate/_components/AutoGenerateInvoices.tsx:413-414`), which writes `notes: "Bulk-generated invoice"` by default (`bulk-invoice-generate.service.ts:671`) |
| node-cron / setInterval elsewhere | **[E]** None in `Backend/src` apart from `lib/token-blacklist.ts:22` (cache cleanup). The Frontend `setInterval`s are clocks and badge polling (for example `dashboard/admin/page.tsx:164`) |
| `vercel.json` | **[E]** `Backend/vercel.json` has builds, routes and env only, with **no `crons`**. `Frontend/` has no `vercel.json`. **[I]** If the API ran on Vercel, in-process node-cron couldn't fire at all |
| GitHub workflows | **[E]** `Backend/.github/workflows/deploy.yml` and `Frontend/.github/workflows/deploy.yml` are push and `workflow_dispatch` only, with no `schedule:`. The predecessor's `server-skyproperty/.github/workflows/deploy.yml` is identical apart from line endings. `fr-skyproperty` has no workflows |
| deploy.yml on the droplet | **[E]** SSH as root, `cd /root/server-skyproperty`, `git pull --ff-only origin main`, `bash scripts/deploy.sh`. **[E]** `scripts/deploy.sh:20-42` runs: fetch and pull, `npm ci`, validate `DATABASE_URL`, `prisma generate`, `prisma db push`, `npm run build`, `pm2 restart property-server`. It installs no crontab and uses no ecosystem file (none in the repo) and no systemd unit. The predecessor's `deploy.sh` is the same except `PM2_ID=14` |
| Which code the droplet runs | **[E]** Both repos' workflows deploy `/root/server-skyproperty` from **that checkout's own `origin`**, not from `sukaan-api`. **[I]** The droplet runs whatever `aksitsinc/server-skyproperty` `main` holds, which may not be the Sukaan baseline |
| Dockerfiles / Procfile / ecosystem | **[E]** None in `Backend/`, `Frontend/` or the predecessor |
| Package scripts | **[E]** `start: node dist/index.js`, `build: tsc && tsc-alias` (`Backend/package.json:7,10`). No job scripts. `scripts/` holds one-off migrations only |
| README / `.cursor` | **[E]** No mention of cron, pm2 or the scheduler in either README. `.cursor/skills/multi-channel-notify/SKILL.md:54` mentions "Dedupe keys for cron reminders" (a checklist item, not an operation) |
| Lazy, on-request logic | **[E]** The membership read-only lock is derived on every request (`utils/company-access.ts:26-28`), so it works without the job. **[E]** Invoice OVERDUE is recomputed whenever an invoice is recalculated (`account-ledger.service.ts:37-46`, used by `invoice.service.ts:101`, `utility-charge.service.ts:126`), so some OVERDUE flags appear without the job. **[E]** Auto-invoice and lease expiry have no lazy equivalent: Leases stay ACTIVE past their end date, although `auto-invoice.service.ts:68` stops billing them. Reminders are never sent lazily |

## 4. Traces in the database

No automation run-log model exists **[E]** (`runner.ts` keeps runs in memory). Runs leave these side effects. Collection names equal the Prisma model names, because none of these models has `@@map`.

| Trace | Written only by | What it proves |
|---|---|---|
| `Invoice.notes = "Auto-generated from lease rent"` | `auto-generate-invoices` job (cron or Run now), or a direct API call to `/invoices/auto-generate`, which has no UI caller **[E]** | Cron if `createdAt` clusters at minute 0 to 5 of `autoInvoiceHour`, on `autoInvoiceDayOfMonth`, in the Company's local time, month after month **[I]** |
| `CompanySettings.autoInvoiceLastRunAt` | the job only (`auto-invoice.job.ts:59-62`) **[E]** | Same timing test |
| `NotificationDelivery.dedupeKey` prefixes `invoice_due:`, `invoice_overdue:`, `owner_invoice_overdue:`, `lease_expiring:`, `maint_idle:` | jobs only (`recordAutomatedAttempt`, `automated-message.service.ts:75-110`; no other caller of the key builders) **[E]** | Cron if rows appear on most days at minute 0 to 5 of local hours 08 to 20 **[I]** |
| `AuditLog.action` `MEMBERSHIP_EXPIRED`, `COMPANY_AUTO_DISABLED` | `membership-expiry` job only (`membership.service.ts:174-199`) **[E]** | Any rows mean the Sukaan-era job ran, by cron or button |
| `ScheduledDemoMessage.sentAt - scheduledAt` | per-minute demo tick (or Run now) **[E]** | A lag of about 1 minute across many rows means the scheduler is live. PENDING rows with `scheduledAt` in the past mean it isn't |
| Stale state | job absence | ACTIVE Leases past `endDate`, ACTIVE or EXPIRING_SOON memberships past `endDate` |

Queries to run later (mongosh, read-only):

```js
// Q1 auto-invoices by local-agnostic UTC day/hour/minute
db.Invoice.aggregate([{$match:{notes:"Auto-generated from lease rent"}},
 {$group:{_id:{d:{$dateToString:{format:"%Y-%m-%d %H",date:"$createdAt"}},m:{$minute:"$createdAt"},c:"$companyId"},n:{$sum:1}}},{$sort:{"_id.d":-1}}])
// Q2 last auto-invoice run per company vs its configured slot
db.CompanySettings.find({},{companyId:1,automationEnabled:1,autoInvoiceEnabled:1,autoInvoiceDayOfMonth:1,autoInvoiceHour:1,autoInvoiceLastRunAt:1})
// Q3 job-sent reminders per day, per job, per minute-of-hour bucket
db.NotificationDelivery.aggregate([{$match:{dedupeKey:{$regex:"^(invoice_due|invoice_overdue|owner_invoice_overdue|lease_expiring|maint_idle):"}}},
 {$group:{_id:{job:{$arrayElemAt:[{$split:["$dedupeKey",":"]},0]},d:{$dateToString:{format:"%Y-%m-%d",date:"$createdAt"}},early:{$lt:[{$minute:"$createdAt"},6]}},n:{$sum:1}}},{$sort:{"_id.d":-1}}])
// Q4 membership job audit rows
db.AuditLog.aggregate([{$match:{action:{$in:["MEMBERSHIP_EXPIRED","COMPANY_AUTO_DISABLED"]}}},{$group:{_id:{a:"$action",d:{$dateToString:{format:"%Y-%m-%d",date:"$createdAt"}}},n:{$sum:1}}}])
// Q5 demo tick lag, and overdue unsent rows
db.ScheduledDemoMessage.aggregate([{$project:{status:1,scheduledAt:1,lagSec:{$divide:[{$subtract:["$sentAt","$scheduledAt"]},1000]}}},{$sort:{scheduledAt:-1}},{$limit:50}])
db.ScheduledDemoMessage.countDocuments({status:"PENDING",scheduledAt:{$lt:new Date(Date.now()-10*60*1000)}})
// Q6 stale state that the jobs would have cleared
db.Lease.countDocuments({isDeleted:false,status:"ACTIVE",endDate:{$ne:null,$lt:new Date()}})
db.CompanyMembership.countDocuments({status:{$in:["ACTIVE","EXPIRING_SOON"]},endDate:{$lt:new Date()}})
db.Invoice.countDocuments({isDeleted:false,status:"PENDING",balance:{$gt:0},dueDate:{$lt:new Date(Date.now()-86400000)}})
```

Q6 caveats **[I]**: `rent-overdue` would mark these Invoices OVERDUE even when `automationEnabled` is false (`rent-overdue.job.ts:69` runs before `:77`), so a large PENDING-past-due count is strong evidence the job doesn't run. The hour gates mean a missing reminder on one day proves little. Look for a daily pattern over weeks.

## 5. Logs (not available locally)

pm2 writes stdout to `~/.pm2/logs/property-server-out.log` on the droplet **[I]** (the pm2 default; `lib/logger.ts:41` writes to the console). If the scheduler runs, the log contains **[E]**:
- at boot: `Automation scheduler registered: 0 * * * * UTC` (`scheduler.ts:31`) and `TEMP job-demo scheduler registered: every minute (* * * * *) UTC` (`:52`). When disabled: `Automation scheduler disabled (AUTOMATION_DISABLED=true)` (`:14`);
- hourly: `Automation cron tick (0 * * * *): running N jobs` (`:22`). N is 8 in the baseline and 6 in predecessor HEAD;
- on failure: `Cron job <name> failed` (`:27`).

Manual runs show as a morgan request line `POST /api/v1/admin/automation/run/<job>` (`index.ts:201`).

## 6. Conclusion

**Known [E]:** the baseline code schedules nothing. No external trigger exists in any repo (no crontab install, CI schedule, Vercel cron or secret endpoint). The predecessor had the scheduler live through 2026-08-18. Jobs can be run by hand from a button that every company ADMIN sees. The membership read-only lock works without the job.
**Not known:** which commit the droplet runs, whether that commit has the call commented out, whether the droplet has a crontab or a second pm2 process, and whether the database shows cron-shaped activity.
**Side observations [E]:** `membership-expiry` on the Company ADMIN "Run jobs now" page processes **every** Company (`membership-expiry.job.ts:4-8` ignores `companyId`), the same cross-tenant problem as S1. Jobs skip only `isActive=false` Companies, so Companies made read-only by an expired membership still get invoices and reminders.

## Questions for the human (round 2)

1. On the droplet, which repository and commit is `/root/server-skyproperty` on? Please send the output of `git -C /root/server-skyproperty remote -v` and `git -C /root/server-skyproperty log -1 --format='%H %ad %s'`.
2. Does that checkout's `src/index.ts` call `startAutomationScheduler()`, or is the call commented out? When was it commented out, and why?
3. Does `pm2 logs property-server --lines 2000 | grep -i "automation"` show "Automation scheduler registered" or hourly "Automation cron tick" lines?
4. Is there a crontab (`crontab -l` for root, `/etc/cron.d/*`) or a second pm2 process that calls `/admin/automation/run/...` or the auto-generate endpoint?
5. Is `AUTOMATION_DISABLED` or `AUTOMATION_CRON` set in the production environment? (Yes/no and the cron value only. No secrets.)
6. Is any production API served from Vercel (`Backend/vercel.json`), or is the droplet the only host?
7. Does the client know that invoices and reminders run automatically, or do they generate invoices by hand (bulk-generate) and press "Run jobs now"?
8. Where are the commits between 2026-08-18 and 2026-11-06 (`aksitsinc/server-skyproperty` `main`)? Running `git log -S startAutomationScheduler` there would date the comment-out.
