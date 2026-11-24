import { describe, expect, it } from "vitest";
import { safeCallbackUrl } from "./safe-callback-url";

/**
 * THE OPEN REDIRECT ON SIGN-IN (found 16 November 2026 by the agent converting that screen to the
 * design tokens, while reading the code for another reason entirely).
 *
 * The page assigned `callbackUrl` straight from the query string to `window.location.href`. These
 * cases are the links that worked.
 */
describe("where sign-in may send somebody", () => {
  it("refuses another site, however it is written", () => {
    for (const bad of [
      "https://evil.example/looks-like-sukaan",
      "http://evil.example",
      "//evil.example",
      "/" + String.fromCharCode(92) + "evil.example",
      "\\evil.example",
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "https://sukaan.evil.example/dashboard/global",
    ]) {
      expect(safeCallbackUrl(bad), bad).toBe("/dashboard/global");
    }
  });

  it("refuses the same tricks when they arrive encoded", () => {
    expect(safeCallbackUrl("%2F%2Fevil.example")).toBe("/dashboard/global");
    expect(safeCallbackUrl("https%3A%2F%2Fevil.example")).toBe("/dashboard/global");
    expect(safeCallbackUrl("%2Fdashboard%2Fadmin")).toBe("/dashboard/admin");
    // A malformed escape is not a path anybody is sent to.
    expect(safeCallbackUrl("%E0%A4%A")).toBe("/dashboard/global");
  });

  it("allows a path on this site, with its query and fragment", () => {
    expect(safeCallbackUrl("/dashboard/admin")).toBe("/dashboard/admin");
    expect(safeCallbackUrl("/dashboard/admin/financial/invoices?status=OVERDUE")).toBe(
      "/dashboard/admin/financial/invoices?status=OVERDUE",
    );
    expect(safeCallbackUrl("/dashboard/global/plans#history")).toBe("/dashboard/global/plans#history");
  });

  it("falls back when there is nothing, and never loops back to sign-in", () => {
    expect(safeCallbackUrl(null)).toBe("/dashboard/global");
    expect(safeCallbackUrl("")).toBe("/dashboard/global");
    expect(safeCallbackUrl("   ")).toBe("/dashboard/global");
    expect(safeCallbackUrl("/auth/sign-in?callbackUrl=/dashboard/admin")).toBe("/dashboard/global");
  });

  it("takes the caller's own fallback, so the prefetch path can ask for nothing", () => {
    expect(safeCallbackUrl("https://evil.example", "")).toBe("");
    expect(safeCallbackUrl(null, "/dashboard/admin")).toBe("/dashboard/admin");
  });
});
