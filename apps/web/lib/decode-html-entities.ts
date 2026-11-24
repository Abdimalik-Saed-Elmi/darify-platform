/** Decode HTML entities from legacy API-sanitized strings (e.g. &#x2F; → /). */
export function decodeHtmlEntities(
  input: string | null | undefined,
): string {
  if (!input) return "";
  let decoded = input;
  for (let i = 0; i < 3; i++) {
    const next = decoded
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#x27;/gi, "'")
      .replace(/&#39;/g, "'")
      .replace(/&#x2F;/gi, "/")
      .replace(/&#47;/g, "/");
    if (next === decoded) break;
    decoded = next;
  }
  return decoded;
}

/** Logo / file URLs used as img src — never leave slash entities in the string. */
export function safeImageSrc(
  input: string | null | undefined,
): string {
  return decodeHtmlEntities(input).trim();
}
