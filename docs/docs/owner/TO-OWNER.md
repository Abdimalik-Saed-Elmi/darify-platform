# To the owner

Saturday 14 November 2026, 06:15. Your two things for today, answered and done. Rulings A to F are stopped where they stand (`docs/questions/b16/RULING-2026-11-14-TWO-THINGS.md`); nothing of them is landed.

## 1. Landed and done

**The demo debris: rebuilt from nothing. 25 minutes. It is clean.** I did not try to clean it, because three of the four kinds cannot be removed: **a unit's history has no delete, there is no route that deletes a person, and the lease note cannot be cleared** (an empty note means "no change" to the form). Only the map pin has a Clear control. So cleaning could not have worked, and the rebuild was the only honest answer. Done 05:36 to 06:01: reset, the first company's seed, the Dayax Holdings company, and all 26 story steps clicked, every one passing. Checked afterwards on the running demo: 0 test persons, no pin, no lease note, 0 correction entries on the flats' histories. The building page reads "Real Estate Jan 2026 – Mar 2026 ... Property Management since Sep 2026, 4 units"; Faarax owes the association $333.00 and is owed $720.00. Demo up: http://localhost:3215.

**The Features Guide: 2 to 3 hours. NOT regenerated, so do not show it.** Measured, not guessed: of the four missing features, only one (the manager's four flats) is a plain screen the capture tool can take, about 20 minutes. The other three — New person, the map pin, Change start date — are **dialogs and wizard steps, and the capture tool can only open a page and wait for a word; it cannot click into a form**. Giving it that is the 2 to 3 hours, plus writing the four pages. The v5 PDF of yesterday 06:31 stands unchanged.

- No code landed today. API `phase-0/boundaries` `5340557`, web `phase-0/screens` `980bfa1`, as last night.
- Built, not compiled and not landed: ruling F, the new building's country (API `spike/b20-country` `f21adce`, web `spike/b20-country-web` `7352217`).
- Ruling E's read is done. It does not say what we expected: see decision G below.

## 2. Decisions waiting

**G. The mandate confirmation you asked for CANNOT be given as worded. One live money path reads the mandate.**
When rent is collected, the Service Fee is taken only if the flat has an open mandate (`owner-ledger.service.ts:185` through `feeSettingsForUnit`). The rate lives elsewhere, but **the mandate decides whether the fee is taken at all**. Two gaps follow: a rent payment entered by hand on a flat outside Property Management does not check the role and would take the fee, and the fee-settings screen does not check the role either. **Checked on the rebuilt demo just now: the six flats outside Property Management carry no fee row at all, so nothing can be taken from them today.** It is a hole in the code, not a wrong figure in anyone's books.
- **Keep E deferred to Phase 1, with the sentence corrected (recommended):** six flats carry an open mandate and no role; the Service Fee on rent is taken through the mandate; until Phase 1, no rent or fee row goes on a flat outside Property Management. Cost: nothing now.
- Or close the two gaps now (the hand-entered rent payment and the fee-settings screen check the role, like a lease). Cost: not measured; by the shape of the three we did last night, half a day with a ledger review.
- If left as it is: no figure is wrong today, and it stays right only while nobody puts a fee row on an unmanaged flat.

**H. The Features Guide after today.**
- **Teach the capture tool to click, then regenerate (recommended):** 2 to 3 hours, and every future feature that lives in a dialog can then be photographed. Or take the three dialog pictures by hand (about 45 minutes, and the next guide needs it again). Or leave the guide at v5 and tell clients it is one version behind.
- If left: the client's document keeps missing four features that are built and working.

## 3. Found, not fixed

| Finding | Severity | In anyone's path today |
|---|---|---|
| A saved gallery photograph cannot be removed (DEF-1) | Medium | Yes: the first wrong upload |
| **A unit's history cannot be corrected or removed either, nor can a recorded person be deleted.** Today's rebuild was the only way to clear four trial entries. Same wall as DEF-1 | Medium | Yes, when someone makes a mistake in live data |
| Five places leave a request hanging with no answer when an error escapes. Not money | Medium | Yes, rarely |
| The scheduled jobs log a failure and raise no alarm. Switched off today; fix before switching on | Medium | No |
| A hand-made rent schedule is not checked against the role (ruling C, not yet built) | Medium | No |
| Two processes re-posting one company's supplier bills (ruling D, not yet built) | Medium | Only if the live system runs more than one process |
| The alert from the process-wide catch reaches nobody unless someone looks (ruling B, not yet built) | Medium | Yes, silently |
| The corrected start date is on each flat's history and in the audit log; the period row itself carries no mark | Low | No |
| Real Estate and Association periods have no way to correct a saved start | Low | No |
| An expense edit that moves its date onto days outside the role is not re-judged | Low | No |
| A lease made before the rule and still pending can be made active without the role check | Low | No |
| Company logo and document links do not load where no file store is set up | Low | No: never on the real system |
| Guided onboarding of a new company: decided, not built | n/a | Yes, at the first sign-up |
| Features Guide v5 lacks New person, the map pin, the manager's four flats, Change start date | Low | **Yes, today: do not show it** |
| Comparison baseline not re-captured since the new button | Low | No |

## 4. What only the owner can supply

- The e-mail footer phone, e-mail and postal address.
- The real plan limits: units and buildings per plan.
- A corrected logo file (the current one reads "SUKAAN PRORPERTY L.L.C").
- Which of three things caused the five-unit failure on the live site: older code, a plan set to 5 units, or the sixth building.
- How the live server runs the API: one process or several, and whether the process manager restarts it on exit and rotates its log. (Ruling D does not wait on this, as you said.)
