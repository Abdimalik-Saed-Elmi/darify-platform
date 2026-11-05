/**
 * Turn API error payloads (string or Zod-style nested field errors) into a single user-facing string.
 */
export function formatApiError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error == null) return "Request failed";

  const messages: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string" && v.trim()) messages.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object")
      Object.values(v as object).forEach(walk);
  };
  walk(error);
  if (messages.length) return [...new Set(messages)].join(" ");
  return "Request failed";
}
