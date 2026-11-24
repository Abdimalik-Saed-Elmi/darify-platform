/**
 * WHERE SIGN-IN IS ALLOWED TO SEND SOMEBODY.
 *
 * The sign-in page read `callbackUrl` straight from the query string and assigned it to
 * `window.location.href`. So a link of the form
 *
 *     /auth/sign-in?callbackUrl=https://evil.example/looks-like-sukaan
 *
 * sent a person who had **just authenticated** to somebody else's page — an open redirect, in the one
 * place where a user is most willing to believe what they are shown and most likely to type a
 * password again. Found by the agent converting that screen to the design tokens, 16 November 2026,
 * while it was reading the code for something else entirely.
 *
 * The rule here is deliberately narrow, because a redirect allow-list that tries to be clever is how
 * the next hole gets in: **a callback is a path on this site, or it is ignored.**
 *
 *   - it must begin with a single "/" — so "//evil.example" (a protocol-relative URL, which browsers
 *     treat as another site) and "https://…" and "javascript:…" are all out;
 *   - it must not contain a backslash, because some browsers normalise "/\evil.example" to "//";
 *   - it must not be the sign-in page itself, which would loop;
 *   - anything else, including an empty or malformed value, falls back to the caller's default.
 */
const DEFAULT = "/dashboard/global";

export function safeCallbackUrl(raw: string | null | undefined, fallback: string = DEFAULT): string {
  if (!raw) return fallback;

  let value = raw.trim();
  // A value may arrive encoded once more than expected; decode once and judge what is really there.
  try {
    const decoded = decodeURIComponent(value);
    if (decoded.length) value = decoded.trim();
  } catch {
    // A malformed escape is not a path we are going to send anybody to.
    return fallback;
  }

  if (!value.startsWith("/")) return fallback; // absolute, scheme-relative, or a bare word
  if (value.startsWith("//")) return fallback; // another site, in browser terms
  if (value.includes("\\")) return fallback; // "/\evil.example" normalises to "//" in some browsers
  if (value.includes("://")) return fallback; // belt and braces
  if (value.startsWith("/auth/sign-in")) return fallback; // signing in to go to sign-in is a loop

  return value;
}
