/**
 * Input sanitization utilities for XSS prevention
 */

/**
 * Sanitize HTML string by escaping special characters
 */
export function sanitizeHtml(html: string): string {
  if (typeof html !== 'string') {
    return '';
  }

  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#x27;',
  };

  return html.replace(/[&<>"']/g, (char) => map[char] || char);
}

/**
 * Reverse HTML entity encoding for API display fields stored before slash
 * encoding was removed, or for legacy sanitized values.
 * Repeats a few times so double-escaped values (`&amp;#x2F;`) also repair.
 */
export function decodeHtmlEntities(input: string | null | undefined): string {
  if (!input || typeof input !== 'string') {
    return '';
  }

  let decoded = input;
  for (let i = 0; i < 3; i++) {
    const next = decoded
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#x27;/gi, "'")
      .replace(/&#39;/g, "'")
      .replace(/&#x2F;/gi, '/')
      .replace(/&#47;/g, '/');
    if (next === decoded) break;
    decoded = next;
  }
  return decoded;
}

/**
 * Keys that hold URLs (logos, file links, image src). HTML-escaping these
 * turns `/` into `&#x2F;` and breaks `<img src>` / fetch.
 */
function isMediaUrlKey(key: string): boolean {
  const k = key.toLowerCase();
  return (
    k === "src" ||
    k === "url" ||
    k === "logo" ||
    k.endsWith("url") ||
    k.endsWith("logo")
  );
}

/**
 * Decode legacy slash-escaped URLs and skip HTML escaping so img src stays a
 * real URL. Still blocks javascript:/data: via sanitizeUrl.
 */
export function decodeStoredUrl(input: string | null | undefined): string | null {
  if (!input || typeof input !== "string") return null;
  const decoded = decodeHtmlEntities(input).trim();
  if (!decoded) return null;
  const safe = sanitizeUrl(decoded);
  return safe || null;
}

function sanitizeUrlField(input: string): string {
  return decodeStoredUrl(input) ?? "";
}

/**
 * Sanitize user input for safe display
 */
export function sanitizeInput(input: string | null | undefined): string {
  if (!input || typeof input !== 'string') {
    return '';
  }

  // Remove null bytes
  let sanitized = input.replace(/\0/g, '');
  
  // Trim whitespace
  sanitized = sanitized.trim();
  
  // Escape HTML
  sanitized = sanitizeHtml(sanitized);
  
  return sanitized;
}

/**
 * Keys that intentionally carry HTML (email templates / reminder bodies).
 * Escaping these turns real markup into visible `&lt;tags&gt;` in Resend HTML emails.
 */
const HTML_CONTENT_KEYS = new Set([
  "htmlBody",
  "emailBody",
  "html",
  "bodyHtml",
]);

/**
 * Strip null bytes / trim without HTML-escaping (for intentional HTML fields).
 */
function scrubHtmlField(input: string): string {
  return input.replace(/\0/g, "").trim();
}

/**
 * Sanitize object recursively.
 * Skips HTML-escaping for known email HTML fields so templates stay valid markup.
 * Logo / fileUrl / image src URLs are decoded, never slash-escaped.
 */
export function sanitizeObject<T extends Record<string, any>>(obj: T): T {
  const sanitized = { ...obj };

  for (const key in sanitized) {
    if (typeof sanitized[key] === "string") {
      sanitized[key] = (
        HTML_CONTENT_KEYS.has(key)
          ? scrubHtmlField(sanitized[key])
          : isMediaUrlKey(key)
            ? sanitizeUrlField(sanitized[key])
            : sanitizeInput(sanitized[key])
      ) as any;
    } else if (typeof sanitized[key] === "object" && sanitized[key] !== null) {
      if (Array.isArray(sanitized[key])) {
        sanitized[key] = sanitized[key].map((item: any) =>
          typeof item === "string"
            ? sanitizeInput(item)
            : item && typeof item === "object"
              ? sanitizeObject(item)
              : item,
        ) as any;
      } else {
        sanitized[key] = sanitizeObject(sanitized[key]);
      }
    }
  }

  return sanitized;
}

/**
 * Sanitize filename to prevent path traversal
 */
export function sanitizeFilename(filename: string): string {
  if (typeof filename !== 'string') {
    return 'file';
  }

  // Remove path separators and null bytes
  let sanitized = filename
    .replace(/[\/\\]/g, '')
    .replace(/\0/g, '')
    .trim();

  // Remove leading dots
  sanitized = sanitized.replace(/^\.+/, '');

  // Limit length
  if (sanitized.length > 255) {
    const ext = sanitized.substring(sanitized.lastIndexOf('.'));
    sanitized = sanitized.substring(0, 250) + ext;
  }

  // If empty after sanitization, use default
  if (!sanitized) {
    sanitized = 'file';
  }

  return sanitized;
}

/**
 * Sanitize URL to prevent javascript: and data: protocols
 */
export function sanitizeUrl(url: string): string {
  if (typeof url !== 'string') {
    return '';
  }

  const trimmed = url.trim().toLowerCase();

  // Block dangerous protocols
  const dangerousProtocols = ['javascript:', 'data:', 'vbscript:', 'file:'];
  for (const protocol of dangerousProtocols) {
    if (trimmed.startsWith(protocol)) {
      return '';
    }
  }

  // Allow http, https, and relative URLs
  if (trimmed.startsWith('http://') || 
      trimmed.startsWith('https://') || 
      trimmed.startsWith('/') ||
      trimmed.startsWith('./') ||
      trimmed.startsWith('../')) {
    return url.trim();
  }

  // If no protocol, assume relative
  if (!trimmed.includes('://')) {
    return url.trim();
  }

  return '';
}

/**
 * Sanitize SQL injection patterns (basic check)
 * Note: This is a basic check. Always use parameterized queries!
 */
export function sanitizeSql(input: string): string {
  if (typeof input !== 'string') {
    return '';
  }

  // Remove SQL comment patterns
  let sanitized = input.replace(/--/g, '');
  sanitized = sanitized.replace(/\/\*/g, '');
  sanitized = sanitized.replace(/\*\//g, '');

  // Remove semicolons (basic protection)
  sanitized = sanitized.replace(/;/g, '');

  return sanitized;
}

