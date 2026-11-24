# Rotating the four leaked database credentials: what it needs

> **16 November 2026, 01:10 — this is the ONE thing left on the deployment list.** In his words:
> *"it closes a door that is open today, in minutes, and it does not wait on a server, a plan or a
> date."* Everything else that was on that list is struck.
>
> **Tonight, in order, about 65 minutes of your time plus a 30-minute wait:**
>
> 1. **Step 3.4** — a root shell on the droplet, to learn whether the live API logs in as one of the
>    leaked users. **Nothing else can start until this is known.**
> 2. **Step 6** — in the Atlas web UI: the leaked users, your known-IP list written down *first*,
>    then the access logs **before** rotation.
> 3. **Step 10** — rotate, per cluster. DIFFERENT path: autogenerate and never use that user again.
>    SHARED path (the live API is that user): make a **new** user, prove the app works on it, then
>    kill the old password — the API is never left without a working credential.
> 4. **Step 11** — thirty minutes after step 10, read the access logs **again**. This is the step
>    that tells you whether anything you did not know about was using the credential.
> 5. **The fourth cluster is not yours** — its owner has to be told. Nothing there can be rotated by
>    us.
>
> **Re-checked today, 16 November 2026:** every repository we work in is still clear of a live
> credential — the docs repo and the three worktrees, excluding `node_modules`, build output and
> `copyData.js`. The only two matches left in the whole tree are the runbook's own invented test
> strings (`SqPw7777`, `SLACK888`), which exist to prove the sweep works. **So a rotation done
> tonight will not be undone by something already written down here.**

The owner's note of 15 November 2026, 11:40: *"If that is one command, do it today; if it is not,
tell me what it needs."* Answered 15 November, 11:50.

## It is not one command, and it is not mine to run

**Four `user:password@cluster` strings on four MongoDB Atlas clusters**, from the predecessor
repository's history (ADR-047(a), ADR-049 U13). The procedure already exists —
`docs/ops/DROPLET-RUNBOOK.md`, whose still-live steps are **5, 6, 10 and 11** — and its own first
page says it: *"Nobody but you runs any of this. No agent has touched the droplet, a database or a
bucket."* I have no Atlas account, no droplet, and the standing rule here is local databases only.

## What it needs, exactly

| # | What | Who | Time | Note |
|---|---|---|---|---|
| 1 | **A root shell on the droplet**, for step 3.4 | You | — | **This is the gate.** 3.4 is the only step that decides whether a leaked user is the **live app's own** user. Without it every cluster is an ABORT and step 10 does not run at all |
| 2 | **Step 5** — leak exposure: who had access, who left, a secret sweep | You | ~25 min | Read-only |
| 3 | **Step 6** — Atlas: the leaked users, your known-IP list, and the access logs **before** rotation | You, in the Atlas web UI | ~20 min | Read-only. The IP list is written **before** any log is read, so nothing is explained away afterwards |
| 4 | **Step 10** — the rotation itself | You, per cluster | ~20 min, **+30 min on the SHARED path** | Two paths. DIFFERENT: autogenerate a new password and never use that user again. SHARED (the live API logs in as the leaked user): make a **new** user, prove the app works on it, and only then kill the old password — the live API never runs without a working credential |
| 5 | **Step 11** — the access logs **after** rotation | You | 30 min after step 10 | This is what tells you whether anything you did not know about was using the credential |
| 6 | **The fourth cluster is not yours** | You | — | Its owner has to be told. Nothing can be rotated there by us |

**Two nights, not one**, by the runbook's own pre-decided rule, because step 11 must wait thirty
minutes after step 10. Steps 5, 6, 10 and 11 fit in one evening; the rest of the runbook is
superseded and must not be executed.

**The one thing in it I must not do**, and did not: step 6.2 reads the old `copyData.js` out of
the predecessor's git history to print the usernames. I am instructed never to open that file or
its history, so that block is yours too.

## What I could do, and did: make sure a rotation is not re-leaked the next day

A sweep of every repository we work in — the docs repo and the three API/web worktrees, excluding
`node_modules`, build output and `copyData.js` — for any `user:password@host` string in a MongoDB
URI.

**Result: none.** Every hit is a placeholder with no secret in it: `app:secret` and `u:p` in
`src/prisma/demo-seed-guard.test.ts` (the test that proves the demo refuses a non-local database),
and `user:password` in two documents showing the shape of a URI. The demo pins its own
`DATABASE_URL` to `127.0.0.1` and pins every provider variable empty, so a `.env` on the machine
cannot reach past it.

**So the current system holds no live credential**, and rotating the four will not be undone by
anything we are building. That is the half of this item that was mine, and it is done.

## What I cannot tell you, and will not guess

Whether any of the four is the **live app's own** user. Only step 3.4 answers that, it needs the
root shell, and guessing it wrong is the one failure the runbook is built to prevent: rotate the
app's own user on the DIFFERENT path and production loses its database at the next reconnect.
