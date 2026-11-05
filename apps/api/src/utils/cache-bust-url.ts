/** Append `?v=` so browsers don't keep an overwritten Spaces object. */
export function withCacheBust(
  url: string | null | undefined,
  version?: string | number | Date | null,
): string | null {
  const src = (url ?? "").trim();
  if (!src) return null;

  const raw =
    version instanceof Date
      ? version.getTime()
      : typeof version === "number"
        ? version
        : version
          ? Date.parse(String(version)) || String(version)
          : "";
  if (!raw && raw !== 0) return src;

  const v = encodeURIComponent(String(raw));
  const hashIndex = src.indexOf("#");
  const base = hashIndex >= 0 ? src.slice(0, hashIndex) : src;
  const hash = hashIndex >= 0 ? src.slice(hashIndex) : "";

  if (/[?&]v=/.test(base)) {
    return `${base.replace(/([?&])v=[^&]*/, `$1v=${v}`)}${hash}`;
  }

  return `${base}${base.includes("?") ? "&" : "?"}v=${v}${hash}`;
}
