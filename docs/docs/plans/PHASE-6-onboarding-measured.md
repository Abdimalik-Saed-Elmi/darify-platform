# Phase 6 — the first live act is a company signing up: what is there, what is missing

Your plan: *"Guided onboarding of a new company: decided, never built. Deployment is not 'the
software is on a server'; it is 'a company can start using it'. What it must get them to, without
anyone from us typing for them: a company, its plan, its first building, its first unit, and one
person who can sign in. If it cannot do that, the deployment is a demonstration, not a go-live."*

Measured from the code on 15 November 2026, before building. **Two of the four defects the round-10
question listed are real and I will fix them; one is not a defect at all and I am saying so rather
than building to it; and one is bigger than the question thought.**

---

## 1. What exists today, exactly

| The five things a new company needs | Where it stands |
|---|---|
| **A company** | `POST /global/company` creates it, **and its super-admin login in the same transaction**, and seeds its Units of Measure. Platform staff only. It is one long form, not a sequence. |
| **Its plan** | A separate platform route, `POST /global/company/:id/assign-plan`, which creates a membership period. **The company create does not call it**, so a new company has no plan until somebody remembers. |
| **Its first building** | Nothing. The create used to make a "head office" building; that code is commented out. |
| **Its first unit** | Nothing. |
| **One person who can sign in** | The super admin exists — and **platform staff type their password, which is then emailed to them in plain text** (`CompanyController.ts:312-321`). Public self-registration is deliberately closed: `app/auth/sign-up/page.tsx` redirects to sign-in with the comment *"Public self-registration is disabled. All accounts are created by a company admin."* |

## 2. The four defects R10-F16 listed, checked one at a time

**(a) "Platform staff type the admin's password, and it is emailed in plain text." — TRUE, and it is
the one that matters.** `sendCompanyOnboardingEmails({ …, password: body.password })`. Two people
know the password before the owner of the account does, and one of them is an email provider's log.

**(b) "A phantom building audit row is written." — TRUE.** The create writes an audit row saying
*"Created default head-office building for company: X"* while every field of that building is
commented out (`:377-395`). **The audit log claims a building was created and no building exists.**
That is worse than a missing row: it is a record that is not true.

**(c) "No plan is assigned." — TRUE**, as section 1 says.

**(d) "No Entitlement row is written for a new company, contrary to ADR-027's 'every active
Company'." — NOT a defect, and I will not build to it.** The code's own rule, which came after that
question: only **two** capabilities are switched — `assoc` and `sales`
(`src/areas/platform/entitlements/catalogue.ts:21`) — and `setEntitlement` **refuses** the
capability `pm` by name: *"Property Management is not switched in Phase 0 (ADR-027)."* A company
with no Entitlement rows therefore reads as Current Use `none` for Association Management and Real
Estate, which is exactly right for a company that has not bought them, and Property Management needs
no row at all. **F16's default — "a PM Entitlement is written at creation" — cannot be carried out
by the code as it stands, and should not be.** What the wizard should do instead is *show* the two
switched modules and let platform staff turn one on, with the reason the entitlement service already
demands.

## 3. The thing the question did not know: the OTP store is in memory

The obvious way to let an admin set their own password is the one the system already has — the OTP
that `PasswordResetOtp.Controller.ts` uses. **It cannot be used for an invitation.**
`src/services/otpService.ts` keeps its codes in a module-level array (`otpStore`), so every code is
lost when the process restarts and is invisible to any second process. A six-digit code that expires
in minutes is fine for "change my password while I am sitting here". An invitation has to survive
until somebody opens their email, which may be tomorrow.

**So an invitation needs a durable record** — one new collection, `UserInvitation`: the company, the
login, the email, a **hash** of the token (never the token), when it expires, when it was used, and
who created it. That is the only schema change in this phase.

## 4. What I propose to build, in the order you set

1. **Stop emailing the password.** The onboarding email loses the `password` line. (Half an hour,
   and it is the first thing I will do.)
2. **Delete the phantom building audit row.** (Ten minutes.)
3. **The invitation**: `UserInvitation`, a platform route that issues one, two public routes that
   check a token and accept it with a password of the system's own strength rules, and the email that
   carries the link. A login created by onboarding gets an unguessable random password it is never
   told, and the invitation is the only way in. **(1 day with tests.)**
4. **The platform wizard, as a sequence**: company → plan → the two switched modules → invitation
   sent. Three of its four steps call routes that already exist, so this is a web screen, not an API
   build. **(1 day.)**
5. **The company's own first run**: when a new admin signs in and the company has no building, the
   dashboard leads with a guided card — *add your first building*, then *add your first unit*, then
   *invite your staff* — and it disappears when all three are done. It reads the counts the dashboard
   already fetches, so **no new API**. **(0.5 day.)**
6. **The acceptance test, which is your sentence**: from an empty database, with nobody from us
   typing for them, a company signs up, chooses a plan, sets its own password, signs in, adds a
   building and a unit. If that walk cannot be clicked, this phase is not done. **(0.5 day to script
   it into the demo harness.)**

**Total: ~3.5 days**, of which one is the only schema change.

## 5. The one question I cannot answer without you

**Who starts the sign-up?** Everything above assumes what the code assumes today: **platform staff
create the company** (from an enquiry, a phone call, a meeting) and the *company* does everything
after that without us typing for them. The alternative is a **public** sign-up form: anyone on the
internet creates a company, picks a plan and is in.

They are different products, and the difference is not technical:

- **Staff-created (what I will build unless you say otherwise):** no abuse surface, no spam
  companies, no payment needed before the first login, and you keep control of who is on the
  platform. "Without anyone from us typing for them" then means **their data** — buildings, units,
  staff — which is the part that actually takes an afternoon.
- **Public sign-up:** it needs email verification before anything is created, a rate limit, a trial
  with an end date, and a decision about whether a company can exist before it has paid. That is
  another two to three days, and it opens a door that cannot be half-opened.

I have not built either door until you say which one. Everything in section 4 is the same under both.
