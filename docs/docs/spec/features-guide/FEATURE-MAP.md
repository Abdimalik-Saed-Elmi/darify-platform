# v4 feature list: the screen behind each page

Logins: `admin` = ahmed@gmail.com, `admin2` = yusuf.admin@hamarhomes.test, `platform` = platform.staff@sukaan.test (password 12345678).
Routes are under `/dashboard/admin` unless noted. "Branch" is the sukaan-web section branch that built the screen (all merged onto the integrated `phase-0/screens`). Shot names are the file names in `shots/`.
Status of phase A: routes and states are read from the section reports and branches; nothing is captured until phase B. Every row below is expected to become a real screenshot.

## Property management (v3 features carried forward, every screen re-captured)
| # | Shot | Route | State needed |
|---|---|---|---|
| 1 | dashboard | `/dashboard/admin` | Hamar Homes seed |
| 2 | buildings | `/buildings` | 3 buildings |
| 3 | building-new | `/buildings/new` | empty form |
| 4 | units | `/units` | 42 units |
| 5 | tenants | `/tenants` | 32 tenants |
| 6 | tenant-new | `/tenants/new` | empty form |
| 7 | tenant-profile | `/tenants`, open a tenant (Asha Ahmed Jama, behind on rent) | |
| 8 | leases | `/leases` | |
| 9 | lease-new | `/leases/new` | empty form |
| 10 | invoices | `/financial/invoices` | three months of invoices |
| 11 | invoice-view | open an unpaid invoice | |
| 12 | pdf-design | `/settings/pdf` | live preview showing |
| 13 | reminder | `/financial/invoices`, bell on an unpaid invoice | dialog open |
| 14 | payments | `/financial/payments` | |
| 15 | messages | `/messages` | needs sent-message rows: the guide seed adds them |
| 16 | automation | `/settings/automation` | |
| 17 | owner-account | `/owners`, open an owner | |
| 18 | maintenance | `/maintenance` | 4 requests in the seed |
| 19 | expenses | `/financial/expenses` | |
| 20 | finance-accounts | `/financial/accounts` | |
| 21 | staff | `/hrm/staff` | 5 staff |
| 22 | reports | `/reports` | |
| 23 | integrations | `/settings`, tab "Integrations" | |

## Association management (every one has a screen)
| # | Shot | Route | Branch |
|---|---|---|---|
| 24 | associations | `/associations` | s2 |
| 25 | association-new | `/associations/new`, flats ticked, shares not yet 100% | s2 |
| 26 | association-profile | `/associations/{id}` | s2 |
| 27 | association-owners | `/associations/{id}/owners` | s2 |
| 28 | association-budgets | `/associations/budgets?association={id}` | s3 |
| 29 | levy-run | `/associations/levy-runs?association={id}` | s3 |
| 30 | levy-notice | the "Notice" button on a levy row of the levy run screen (a dialog) | s3 |
| 31 | levy-payments | `/associations/payments?association={id}` | s4 |
| 32 | arrears | `/associations/arrears?association={id}` | s4 |
| 33 | statement | `/associations/statements?association={id}` | s4 |
| 34 | reconciliation | `/associations/reconciliation?association={id}`, after "Run reconciliation" | s4 |

Evidence: the s2, s3 and s4 reports each list a route and component for these rows. Levy notices DO have a screen (a dialog on the levy run, s3 row 10). Not built, so no feature page: the membership change screen (s2 report: "no screen yet"), the association owner portal (deferred, R9-5), and a prefilled link into the older owner statement report (s4 row 14, "not built, linked").

## Real estate (every one has a screen)
| # | Shot | Route | Branch |
|---|---|---|---|
| 35 | listings | `/real-estate/listings` | s5 |
| 36 | deal | `/real-estate/deals/{id}` of a deal in Reservation (the guide seed adds one) | s6 |
| 37 | deposit | `/real-estate/deals/{id}/reserve`, the deposit form | s6 |
| 38 | title-chain | `/real-estate/titles/{unitId}` (Plot 14) | s7 |
| 39 | hold | `/real-estate/holds/{id}`, the seeded open hold on Plot 14A | s7 |
| 40 | closing | `/real-estate/deals/{id}` of Plot 14A's deal: in closing, refused by the hold | s6 |
| 41 | handover | `/real-estate/deals/{id}` of Plot 14's closed deal: "Handed over ... into Property Management" | s6 |

## The unit's whole life, and the switches
| # | Shot | Route | Branch |
|---|---|---|---|
| 42 | unit-life | `/units`, open Plot 14: the History section | hist |
| 43 | module-platform | `/dashboard/global/modules`, login `platform` | s9 |
| 44 | module-company | `/module-access` | s9 |

## Additional Modules (no feature page, one honest line each; see content.md)
Membership change (works, no screen), association owner portal (planned), deal papers (planned), handover with a new share schedule or joint buyers (works, no screen), a register of title chains (planned), plus v3's seven.
