/**
 * Sanity check: billing month keys must be stable across server TZ.
 * Run: npx ts-node -r tsconfig-paths/register scripts/check-billing-month-tz.ts [zone]
 * Brief 15 A: the zone is a Company's own (default Africa/Mogadishu); BUSINESS_TZ is retired.
 */
import {
  businessCalendarMonthKey,
  businessMonthDateRange,
  DEFAULT_COMPANY_TIMEZONE,
} from "../src/utils/business-timezone";
import {
  calendarMonthKey,
  monthRangeKeys,
} from "../src/services/report/billing-month-attribution";

const mogadishuSep1 = new Date("2026-08-31T21:00:00.000Z");
const utcSep1 = new Date("2026-09-01T00:00:00.000Z");

const TZ = process.argv[2] || DEFAULT_COMPANY_TIMEZONE;
console.log("Company zone:", TZ);
console.log("process TZ offset minutes:", new Date().getTimezoneOffset());

console.log("\n--- monthKey for Mogadishu-stored Sep 1 (2026-08-31T21:00Z) ---");
console.log("  UTC getUTCMonth+1:", mogadishuSep1.getUTCMonth() + 1);
console.log("  server-local getMonth+1:", mogadishuSep1.getMonth() + 1);
console.log("  businessCalendarMonthKey:", businessCalendarMonthKey(mogadishuSep1, TZ));
console.log("  calendarMonthKey (billing):", calendarMonthKey(mogadishuSep1, TZ));

console.log("\n--- monthKey for UTC-stored Sep 1 (2026-09-01T00:00Z) ---");
console.log("  businessCalendarMonthKey:", businessCalendarMonthKey(utcSep1, TZ));

const sept = businessMonthDateRange(2026, 9, TZ);
console.log("\n--- Sep 2026 business range ---");
console.log("  from:", sept.from.toISOString());
console.log("  to:  ", sept.to.toISOString());
console.log(
  "  includes Mogadishu Sep1?",
  mogadishuSep1 >= sept.from && mogadishuSep1 <= sept.to,
);
console.log(
  "  includes UTC Sep1?",
  utcSep1 >= sept.from && utcSep1 <= sept.to,
);

const oldFrom = new Date(Date.UTC(2026, 8, 1, 0, 0, 0, 0));
const oldTo = new Date(Date.UTC(2026, 8, 30, 23, 59, 59, 999));
console.log("\n--- OLD UTC-server Sep range (broken) ---");
console.log("  from:", oldFrom.toISOString(), "to:", oldTo.toISOString());
console.log(
  "  includes Mogadishu Sep1?",
  mogadishuSep1 >= oldFrom && mogadishuSep1 <= oldTo,
);
console.log(
  "  includes UTC Sep1?",
  utcSep1 >= oldFrom && utcSep1 <= oldTo,
);

console.log("\n--- monthRangeKeys(sept, TZ) ---");
console.log(monthRangeKeys(sept, TZ));

const expectKey = "2026-09";
const ok =
  calendarMonthKey(mogadishuSep1, TZ) === expectKey &&
  calendarMonthKey(utcSep1, TZ) === expectKey &&
  mogadishuSep1 >= sept.from &&
  mogadishuSep1 <= sept.to &&
  !(mogadishuSep1 >= oldFrom && mogadishuSep1 <= oldTo);

console.log(ok ? "\nPASS" : "\nFAIL");
process.exit(ok ? 0 : 1);
