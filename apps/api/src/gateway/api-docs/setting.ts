/**
 * WHETHER THIS SERVER SHOWS ITS API DOCUMENT AT /docs.
 *
 * API_DOCS=on shows it and API_DOCS=off hides it, on any server. With the setting unset it is shown on a developer's
 * machine and hidden in production; it is hidden under the test runner too, so a test sees the same routes as
 * production unless it asks for the document.
 */
export function apiDocsOn(env: Record<string, string | undefined> = process.env): boolean {
  const setting = (env.API_DOCS ?? "").trim().toLowerCase();
  if (setting === "on") return true;
  if (setting === "off") return false;
  return env.NODE_ENV !== "production" && env.NODE_ENV !== "test";
}
