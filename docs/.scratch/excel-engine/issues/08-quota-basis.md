# 08 — Quota basis

**What to build:** The basis figure that apportionment divides by, importable from a sheet — which
is how an association with 200 units actually holds it. Not money, but one step from it: every
share a tenant is later billed is computed from this number.

**Blocked by:** 07

**Status:** ready-for-agent

- [ ] Reviewed by someone who did not write it. The standing rule for anything one step from money.
- [ ] The import cannot change a basis that has already been apportioned against without the change
      being visible as such. State what it does instead.
- [ ] Largest-remainder behaviour is unchanged by this ticket. ADR-050 is the authority and this
      ticket adds no second opinion about ties.
- [ ] A basis of zero, a blank, and a negative each have a stated row reason.
- [ ] Whole-file rejection matters most here: half an imported basis is a wrong divisor, not a
      partial one.
