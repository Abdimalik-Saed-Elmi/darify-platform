/**
 * Whose sign-in this server passes on to the API, which counts refused tries by address: without it everybody would be
 * counted as this server. The web server in front (Caddy) writes the address it saw LAST in x-forwarded-for; what
 * comes before it is the visitor's own word. The API believes the header only from its own machine
 * (apps/api/src/lib/request-limit.ts).
 */
export function visitorAddressHeader(headers: Headers | undefined): Record<string, string> {
  const address = headers?.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return address ? { "X-Visitor-Address": address } : {};
}
