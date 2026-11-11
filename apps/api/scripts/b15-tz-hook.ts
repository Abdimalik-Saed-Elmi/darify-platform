/**
 * Golden-master hook for Brief 15 A (the Company time zone): the integrated line's hook
 * (scripts/phase0-through-step9-with-8.ts), then the one-time time zone fix and the Books Start
 * Date re-label, in the order a cutover would run them. GM_BEFORE_EXERCISE=scripts/b15-tz-hook.ts
 *
 * The golden master restores a seed saved by earlier code, whose Books Start Date is stored at
 * Mogadishu's midnight (21:00Z the day before). Round 10 R10-G4(a): no reader guesses its frame, so
 * the recorded re-label runs here first; the declared difference is that stored date (21:00Z ->
 * 00:00Z on the day), and nothing else.
 */
import base from "./phase0-through-step9-with-8";
import fixZones from "./b15-fix-company-timezones";
import relabel from "./b15-relabel-books-start";

export default async function hook(client: unknown) {
  await base(client);
  await fixZones(client);
  await relabel(client);
}
