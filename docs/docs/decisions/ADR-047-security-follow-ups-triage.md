# ADR-047 — Security and company-access follow-ups

**Date:** 2026-11-06
**Status:** accepted
**Answers:** round 2 Q12 (a) to (f), with additions to (a), (b) and (e).
**Amends:** ADR-034 (Tier 2 scope).

**Answer.**
- **(a) The `copyData.js` credential.** The human rotates that database user today and treats it as compromised. Rotation is necessary but not sufficient. The human also:
  - checks the repository's visibility and its full collaborator history, including people who have left;
  - reads the database's access logs for unrecognised addresses, before and after the rotation;
  - checks the same file and its neighbours for other live secrets.

  No history rewrite is needed once nothing in the history is live. *Observed 2026-11-06:* `aksitsinc/server-skyproperty` is **private**.
- **(b) F1: public-read uploads go to Tier 2.** New uploads become private and are served by signed URL. Existing objects other than logos are switched to private in one batch.
  - The fix also drops the original filename from the object key, because the key leaks content (`passport-ahmed.pdf`) into browser history, referrer headers, logs and messages.
  - **The bucket-listing check came first.** On 2026-11-06, an anonymous `GET` on the root of each bucket named in the repo config returned `403 AccessDenied` for `skynova.ams3` and `skynova-local.ams3`. `skyport-documents.fra1` (the code default) and `skylink.ams3` don't exist. Listing is not open on any bucket the repo names. **The production bucket is unconfirmed until the Q1 S7 output arrives.** If it is a different bucket, the check is repeated on it, and F1 moves to "today" if that listing is open.
- **(c) F2, R7, R9: the per-process token blacklist.** Phase 1, or Tier 2 if Q1 shows more than one API instance.
- **(d) The S2 residual risks.** R1 and R4 are narrowed after Q1. R2 (an unbounded body read) and R3 (no upstream timeout) go to Tier 2. R5 and R6 go to Phase 1.
- **(e) Memberships and the company switch.**
  - **C1.** A cancelled membership keeps access until its end date (S6). Immediate revocation stays `Company.isActive=false`.
  - **C2.** A switched-off Company stays read-only, with login allowed, until ADR-008 in Phase 1. The toggle's audit log is added then.
  - **C4.** `CompanyController.ts:513` was investigated on 2026-11-06 (`docs/findings/C4-company-isactive.md`). **If a real path omits `isActive`, it is Tier 2, not Phase 1.** A Company silently disabled is a live availability defect.
  - **C5.** A platform-staff trigger for `membership-expiry`, in Phase 1.
- **(f) F3:** the utility portal's Automation page returns 404. It goes on the Phase 1 backlog.

**Left for the human.** Ask whether anyone has pressed **Run now** since 2 September. The scheduler has been off since then (DEPLOY-PATH §6). If nobody has, no invoices have gone out for two months, and the client doesn't know.

**Amendment (2026-11-07, ADR-049).** **(a) is not superseded and stays on the owner's list** (ADR-049 U13): four database credentials are in the predecessor repository's history, and a new repository does not un-leak them. (b)'s "production bucket unconfirmed until Q1 S7" is void (V13); private new uploads stand (U9); the ACL-change script for already-public objects is dormant until a bucket this system serves holds old public objects (D9). (c)'s "Tier 2 if Q1 shows more than one instance" is void; F2/R7/R9 stay Phase 1 (U8). "Left for the human" (Run now since 2 September) is a question about the predecessor's operations and is void (V15).
