# Brief 15: the order of the night

Every Brief 15 builder reads this file, then `docs/briefs/b14/BUILD-RULES.md`. The rules there still hold: the slot, git, ports, reports, and "a flow that cannot be driven is a defect".

## The one acceptance condition
The owner wakes to a running demo at http://localhost:3215, on the final code, with the walkthrough already run and a one-page sheet in his hand. A section that cannot finish stops at a provable boundary, and its report says so in one plain sentence.

## The run slot: who may take it, and when
- **The orchestrator hands out the slot.** Do ALL your code and light work first, then reply "READY FOR SLOT" with your tip, and WAIT. Never poll for the slot until the orchestrator says "your turn".
- **Order:** A (timezone), then C (land the reservations), B (handover Person slice), E/F (names and menus), G (M14), then the orchestrator's final re-seed.
- **Section A lands first.** Nothing re-seeds the demo before A lands: between 00:00 and 03:00 Mogadishu, the old code's "today" is yesterday.
- **Hold the slot for at most about 60 minutes,** then release it with a single trap. Never remove the slot directory unless you created it.

## Low memory
The low-memory reaper may still stop a background run; the setting that turns it off works only when Claude Code starts. If your run is stopped, say exactly which step stopped, and stop. Do not restart it yourself.

## Models
Opus does PM and money code while Fable is out of usage (the owner approved this). Sonnet does the sheet. Every money change gets an independent Opus ledger review before it lands; the orchestrator arranges it.

## Lines
- **API:** sukaan-api `phase-0/boundaries` @ ee28fae.
- **Web:** sukaan-web `phase-0/screens` @ 5809c60.
- **Demo seed:** `spike/b13-guide-seed-2`, merged in `C:\dev\sukaan-wt\b14-hweb-api`, plus `scripts/demo/role-logins.ts` (local).
- **Reports:** `docs/briefs/b15/<name>-report.md`, uncommitted. Reply in at most 12 lines.
