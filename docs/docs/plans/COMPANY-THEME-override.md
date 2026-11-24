# The per-company colour override: what it is, and my recommendation

`PATH-TO-COMPLETE.md` section 10, deployment readiness, mine: *"`useCompanyTheme.ts` can still
override the brand per company at runtime. Decide whether that ships; if it does, it needs a rule
about who may set it."* Read 15 November 2026. **The decision is yours; this is the material for
it.**

## What exists

**On the API.** `src/controller/settings/ThemeColors.Controller.ts` lets a **GLOBAL_ADMIN or an
ADMIN** store two colours on a company — `primaryColor` and `secondaryColor`, each validated as a
six-digit hex or null. They travel in the session (`AuthOptions.ts:395-401`).

**On the web.** `hooks/useCompanyTheme.ts` reads them and, on every render, writes five CSS
variables on the document root:

```
--company-primary, --company-secondary      the company's own slots
--brand-accent, --brand-accent-strong        the DESIGN KIT's accent tokens
--brand-accent-muted                         set to the SECONDARY colour
```

**And a runtime override with no handle.** The hook also keeps a module-level
`globalOverrideColors` that a `themeColorsUpdated` window event can set for everyone on the page.
**Nothing dispatches that event** — I searched the whole web app. It is a lever with no handle.

## Three things to weigh

1. **It overrides semantic tokens, not a brand slot.** `--brand-accent*` are the kit's own roles.
   Your gold is 2.23:1 on white, which is why you ruled it may never carry text; `--ink-on-navy` is
   #A8BAC9 because you measured it on three navies. **An arbitrary company colour silently replaces
   those decisions at runtime**, and nothing re-measures anything. `--brand-accent-muted` being set
   to the *secondary* colour is the clearest symptom: a muted token given a full-strength value.
2. **The rule about who may set it does not exist yet.** Today a platform administrator can set any
   company's colours and a company administrator can set their own. Nothing says a company may not
   choose a colour that makes its own screens unreadable.
3. **It barely reaches anything today.** Only one screen reads the hook. The sidebar's section
   headings used to tint their rule with the company colour; that rule is gone with your slim
   heading, so the headings no longer use it at all. That is a side effect of this morning's work
   and I would rather you hear it from me than find it.

## What I recommend, and why

**Do not ship it as it stands** — not because per-company branding is wrong, but because of
**what** it overrides. If it ships:

- it should set **one decorative slot**, not the kit's semantic accent roles;
- **contrast should be measured when the colour is saved**, and a value that fails on the surfaces
  it will land on should be refused, with the number in the refusal — the same standard you have
  held every token in this kit to;
- **a company administrator may set their own company's colours; platform staff may not set a
  company's** without it being recorded as who, when and why, like every other change to someone
  else's data;
- and the `themeColorsUpdated` event and its module-level override should be **wired or removed**.
  A runtime override of the whole page's brand, reachable by any script on the page and set by
  nothing, is a door nobody opened on purpose.

**If it does not ship**, the smallest honest change is to stop writing `--brand-accent*` and keep
`--company-primary` / `--company-secondary` for the one screen that uses them — the colours stay
stored, nothing breaks, and the kit stays the kit.
