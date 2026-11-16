# The twenty-six terms, applied

For the owner, 16 November 2026. Your 18:45 note, section 6.

**Your heading says eighteen; your table has twenty-six rows.** All twenty-six are in. Each was
checked by machine against your table, line for line: 26 of 26 match exactly.

No source file was changed. Three documents were: the glossary and the two guides.

## The count

| | |
|---|---|
| Rows in your table | **26** |
| New to the glossary | **26** — none was there before |
| Already right in the guides (the guide had used your word before you set it) | **6** |
| Changed in the guides' text (an earlier Somali choice replaced) | **14** |
| Had no Somali at all (left in English); now in the guides' own glossary page | **6** |
| Glossary, before → after | 29 → **54** (28 kept, Net income out, 26 in) |
| Screen sites that say "Net income" | **1** — see the last section |

## 1. The glossary — `docs/spec/user-guide/glossary.md`

- The 26 rows added to the one table, in your order, your Somali untouched.
- Two English cells follow the table's existing shape, where the note in brackets sits inside the
  bold as **Cancel (an invoice)** already did: **Reverse (an entry)**, **Deactivate (an account)**.
- **Net income is removed as a term.** A short section records that you superseded your own §7
  entry at 18:45 and why (one number, two names), and says neither "Net income" nor "Dakhli saafi
  ah" is to be written in any guide.
- **Hakin against Baabi'in is recorded with your reason**, beside the two choices already there
  (Baabi'in, Degan): a cancelled invoice is annulled and stays; a deactivated account can be started
  again.
- The opening paragraph's count is corrected from twenty-nine to fifty-four.

## 2. The Admin guide — `docs/spec/user-guide/admin/content.md`

Terms changed, not sentences. Line numbers are the file's, after the edit.

| Term | Was | Now | Lines |
|---|---|---|---|
| **System Start Date** | "maalinta buuggu bilaabmayo", "maalinta bilowga" | taariikhda bilowga buugaha | 32, 61, 64, 68, 92, 104, 105 |
| **Journal Entry** | "hal sadar oo buugga ku qoran" | gelin buug-xisaabeed | 66 |
| **Chart of Accounts** | "xisaabaha shirkadda", "Liiska xisaabaha shirkadda" | liiska xisaabaadka | 32, 111 |
| **Assets** | described only | *hanti* placed before the description | 95, 113, 199 |
| **Liabilities** | described only | *deyn* placed before the description | 96, 113, 200 |
| **Equity** | "waxa shirkadda u hadhay marka **Liabilities** laga jaro **Assets**" | saami: waxa milkiilaha u hadha marka deynta hantida laga jaro | 201 |
| **Net profit** | "faa'iidada" | faa'iido saafi ah | 185 |
| **Net income** → **Net profit** | the dashboard field was named **Net income** | **Net profit** | 52 |
| **Opening Balance** | "tirooyinka bilowga" | hadhaaga bilowga | 188 |
| **Balances brought forward** | "tirooyinka bilowga" | hadhaaga la soo guuriyay | 65 |
| **Tenant Receivable** | "inta kiraystayaashu weli bixin" | lacagta kiraystayaasha lagu leeyahay | 70 |
| **Deactivate** | "la joojiyay", "jooji", "lama joojin karo", "ma joojin kartid" | la hakiyay, haki, lama hakin karo, ma hakin kartid | 115, 119, 218, 220 |
| **Role** | "shaqada qofka", "shaqadaadana" | doorka qofka, doorkaagana | 135, 220 |
| **Current reading** | "tirada uu hadda marayo" | akhriska hadda | 154 |
| **Built-in** | "kuwa nidaamku la yimid", "haddii nidaamku la yimid" | kuwa nidaamka ku dhex jira; haddii ay tahay mid nidaamka ku dhex jira | 111, 116 |

Also in that file:

- **The guide's own glossary page**: the Net income line is replaced by **Net profit — Faa'iido
  saafi ah**, and the other 25 are added (lines 249, 256–280).
- **The sentence that said these terms "weli Af Soomaali looma dejin"** is removed from the glossary
  page's opening (line 235). It is no longer true.
- The file's internal note at the top (lines 18–21, never printed) now says 54 terms and records the
  Net income change.

## 3. The Manager guide — `docs/spec/user-guide/manager/content.md`

| What | Line |
|---|---|
| "**Profit and Loss**" → "**Profit & Loss**": the screen and your table both say **&** | 118 |
| Five added to its glossary page, for the terms it names: **Chart of Accounts**, **Balance Sheet**, **Profit & Loss**, **Admin**, **Manager** | 160–164 |

It never said Net income. **It was rebuilt as a test, to a scratch file, and it still prints: 11
pages, the glossary fits.** The printed guide in `docs/spec/` was not touched.

## 4. Already right — the guide had your word before you set it

| Term | What the guides already said |
|---|---|
| **Ledger Account** | "xisaab" throughout |
| **Revenue** | "dakhliga" (Admin lines 113, 183) |
| **Reverse** | "la rogaa", "la rogo" — your Rogid as a verb (lines 87, 106, 172, 217) |
| **Re-open** | "dib-u-furiddaasi" (line 106) |
| **Admin** | "Maamulaha Shirkadda" — both guides |
| **Manager** | "Maamulaha Dhismaha" — both guides |

**Six with no Somali before**, left in English as screen names and now explained on the glossary
page only: **Gross profit**, **Profit & Loss**, **Balance Sheet**, **Manual Journal**, **Tariff**,
**Consumption**. Their sentences did not need a word changed.

## 5. Where I bent your word to fit a sentence — check these

Your Somali is copied exactly in the glossary. In running sentences a term sometimes has to take the
sentence's grammar. Each one is here so you can refuse it:

| Yours | In the sentence | Line |
|---|---|---|
| Hakin — la hakiyay | *haki* (the command), *lama hakin karo*, *ma hakin kartid* | 119, 218, 220 |
| Doorka qofka | *doorkaagana* ("and your role") | 220 |
| Mid nidaamka ku dhex jira | *Kuwa* nidaamka ku dhex jira (more than one) | 111 |
| Taariikhda bilowga buugaha | lower-case inside a sentence | throughout |
| **Reverse (an entry)**, **Deactivate (an account)** | on the Admin glossary page the brackets are Somali, as **Cancel** (qaansheegad) already was: **Reverse** (gelin), **Deactivate** (xisaab) | 271, 273 |

**Line 220 applies Hakin to a person's login** ("ma hakin kartid" — you cannot deactivate yourself).
Your row says "an account". Your reason — it can be started again — holds for a login too, so I
applied it. Say if a login wants its own word.

## 6. Left alone, and why

- **"Sadar" for a journal entry, nine lines** (78, 82, 87, 102, 105, 106, 116, 169, 172). The guide
  uses *sadar* as an everyday word for an entry — "sadarkii buugga waa la rogaa". Replacing it means
  writing *gelintii*, *gelimihii*: forms of your word that you did not write. It is replaced where
  the guide *defines* Journal Entry (line 66) and nowhere else. **Yours to rule.**
- **"shaqadiisana u qoondaysaa"** (line 129): "and assign him his work". It may mean the role or the
  job; unchanged.
- **Reactivate — "soo celi"** (line 119): not in your table. Your own gloss says "dib u furi karaa";
  I did not invent a term from it.
- **"Opening Balances equity"** (line 97) is an account's name on the screen, not the term.

## 7. Three things the terms uncovered

**1. Line 52 now reads oddly, and it is the screen's fault, not the sentence's.** The field is
called **Net profit** and the same line says the figure "ma aha faa'iidada shirkadda", because it
still counts security deposits. Both are true until the arithmetic in your section 4 lands. The same
contradiction will be on the dashboard itself: the card's own footer says "everything collected,
less expenses — not profit" (`AdminDashboardView.tsx:748`). **Renaming that card to Net profit
before deposits leave income puts the word "profit" on a figure that is not profit** — the badge's
fault again, in the label. The rename and the arithmetic want to land together, or the card wants a
different name until they do.

**2. Line 52 still describes the Profitable / Review needed badge**, which you took off at 18:45 and
which is already gone in the web working tree. That is a sentence, not a term, so I left it. It is
wrong the moment the web lands.

**3. The Admin guide's glossary page no longer fits on one page.** With 45 terms it is 115 points
too long; I tested it through the builder with the Manager's captures. The Admin guide cannot be
printed yet anyway (its ten captures do not exist), but when they do, the build will refuse on this.
Either the builder lets a glossary run to a second page, or the page lists fewer terms. I changed
neither.

**And the guide is now ahead of the screen.** It says **Net profit** on the dashboard; the screen
says "Net income" until the site below is changed. The captures must be taken after that.

## 8. Where the screens say "Net income" — one site

Web, `/c/dev/sukaan-wt/b13-land-web` (HEAD `3e7b2a2`, with uncommitted work in this file). The whole
repository was searched, any case, with and without a space. Nothing was changed.

**The one place a person reads it:**

| File | Line | What |
|---|---|---|
| `app/dashboard/admin/_components/AdminDashboardView.tsx` | **746** (727 at HEAD) | `label="Net income"` — the Admin dashboard's money card |

The Building Manager's dashboard is the same component, and it hides this card (`isManager`), so the
manager never sees it.

**The API says it nowhere**: no "net income" in any spelling in `/c/dev/sukaan-wt/b15-int`.
Profit & Loss already says "Net profit" in all three of its places
(`app/dashboard/admin/accounting/profit-and-loss/page.tsx:71`, `:140`, `:197`).

**What moves with that one line** — not screens, but they will break or mislead if left:

| File | Line | What |
|---|---|---|
| `harness/baseline/admin/index.html` | 1 hit | the captured Admin dashboard; the compare gate will report a difference until re-baselined |
| `harness/baseline/manager/index.html`, `manager/financial__payments__record.html`, `manager/leases__archive.html` | 1 hit each | older captures that still carry the card |
| `harness/allowlist.json` | 215 | the Backlog 12 rule names "Net income" in its words |
| `AdminDashboardView.tsx` | 112, 365, 710, 730 | comments that name the card |
| `AdminDashboardView.tsx` 157, 159, 323, 747; `app/dashboard/admin/page.tsx` 366, 430; `app/dashboard/building_manager/page.tsx` 295, 383 | | the variable `netIncome` — code, not a screen. Renaming it is optional, but it is the Units fault in the source |

**Two documents still say it**, neither edited because neither is the glossary or a guide:

- `docs/plans/USER-GUIDE.md:160` — your own §7 table still lists Net income → Dakhli saafi ah.
- `docs/spec/features-guide/content.md:66` — "…expenses and net income."

**One near miss worth your eye:** `app/dashboard/admin/reports/building-performance/page.tsx:53`,
`:78`, `:94` and `app/dashboard/global/page.tsx:386` say **NOI** — "rent collected − expenses". It is
not the words "Net income", so it is not in the count, but it is a third name for a figure of the
same family.

Built by the terms agent (a Claude Code subagent), on Fable 5.2 (`claude-fable-5-2`).
