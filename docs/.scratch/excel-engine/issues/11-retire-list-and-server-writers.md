# 11 — Third migration batch: the tenant lists and the four server CSVs

**What to build:** The tenants list export — duplicated between the admin and the building manager
screens — and the four server-side CSV writers (inventory items, platform payments, the global
report export, and the streaming SMS export) all go through the engine. The streaming one is the
interesting case: it must stay streaming, so the engine has to be able to write a large export
without holding it in memory.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] One tenants export, used by both screens.
- [ ] The SMS export still streams. If the chosen library cannot stream, say so in the ticket and
      leave that one writer alone rather than making a large export worse.
- [ ] Each of the four keeps its filename and content-disposition behaviour, since clients download
      by it.
