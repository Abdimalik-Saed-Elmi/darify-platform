// New file (Brief 14 C, R10-C4). Pure rules for the shared country and phone field; no analogue in the app, where the
// +252 prefix is only a placeholder or a note today (ReceiptSendDialog, ReminderDialog, RecordPaymentForm).
// A phone is stored in the full international form ("+25261...") with the code following the chosen country.

import { dialCodeFor } from "./countries";

/**
 * The phone value after the country changes. The code follows the country only while the number is empty, or holds
 * nothing but the previous country's code. A number that has been typed, and every existing number, is untouched (C4).
 */
export function phoneAfterCountryChange(phone: string, previousCountry: string | null | undefined, nextCountry: string): string {
  const trimmed = (phone ?? "").trim();
  const prevCode = dialCodeFor(previousCountry);
  if (trimmed === "" || (prevCode !== "" && trimmed === prevCode)) return dialCodeFor(nextCountry);
  return phone;
}

/**
 * Tidies what was typed into the international form when the field is left. A number already starting with "+" keeps its
 * own code. A national number with a leading 0 swaps the 0 for the country's code; digits typed with no 0 and no plus get
 * the code put in front. An empty value, or one that is only the code, becomes "" so an untouched field saves as empty.
 * Spaces, dashes and brackets are dropped.
 */
export function normalizePhone(typed: string, country: string | null | undefined): string {
  const code = dialCodeFor(country);
  const raw = (typed ?? "").trim();
  const digits = raw.replace(/[^\d]/g, "");
  if (digits === "") return "";
  if (raw.startsWith("+")) return digits === code.slice(1) ? "" : `+${digits}`;
  if (code === "") return digits;
  const national = digits.startsWith("00") ? null : digits.replace(/^0+/, "");
  if (national === null) return `+${digits.slice(2)}`;
  return national === "" ? "" : `${code}${national}`;
}
