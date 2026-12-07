/*
 * Issue #141 - A SCENARIO REQUEST'S MULTIPART BODY: text fields and small fixture files. PURE: no file system,
 * no network. Unblocks the building picture uploads (B2/B3, #107), which read multer's form-data, not JSON.
 *
 * A request declares its parts, in the order they are sent, instead of a `body`:
 *
 *   "multipart": [
 *     { "name": "caption", "value": "Front, from the road" },
 *     { "name": "image", "file": "building-cover.png", "contentType": "image/png" }
 *   ]
 *
 * `file` is a bare file name in fixtures/ beside this file (committed, small); `filename` - what the request
 * says the file is called - defaults to it. run.ts reads each file ONCE, builds the body ONCE per request and
 * sends those same bytes to both arms: same boundary, same part order. The boundary is derived from the parts
 * (boundaryFor), so it is also the same on every run, and the report never needs to carry it.
 */
import crypto from "crypto";

export type MultipartPart =
  | { name: string; value: string }
  | { name: string; file: string; filename?: string; contentType: string };

/** A part as sent: its bytes, and for a file its file name and content type. */
export type ResolvedPart = { name: string; value: Buffer; filename?: string; contentType?: string };

/** The directory, relative to write-comparator/, that a part's `file` names a file in. */
export const FIXTURES_DIR = "fixtures";

const safeToken = (x: unknown) => typeof x === "string" && x.length > 0 && !/["\r\n\\]/.test(x);
const BARE_FILE = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const MEDIA_TYPE = /^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/;

/** Everything wrong with a declared multipart body; empty when run.ts may build it. */
export function multipartProblems(parts: unknown): string[] {
  if (!Array.isArray(parts) || !parts.length) return ["multipart is not a non-empty array of parts"];
  return parts.flatMap((p, i) => {
    const at = `multipart[${i}]`;
    if (!p || typeof p !== "object" || Array.isArray(p)) return [`${at} is not an object`];
    const o = p as Record<string, unknown>;
    const out: string[] = [];
    if (!safeToken(o.name)) out.push(`${at}.name is not a non-empty string without quotes or line breaks`);
    const hasValue = "value" in o;
    const hasFile = "file" in o;
    if (hasValue && hasFile) return [...out, `${at} declares both value and file`];
    if (!hasValue && !hasFile) return [...out, `${at} declares neither value nor file`];
    if (hasValue) {
      if (typeof o.value !== "string") out.push(`${at}.value is not a string`);
      if ("contentType" in o || "filename" in o) out.push(`${at} is a text field and declares contentType or filename`);
      return out;
    }
    if (typeof o.file !== "string" || !BARE_FILE.test(o.file)) out.push(`${at}.file ${JSON.stringify(o.file)} is not a bare file name in the fixtures directory`);
    if ("filename" in o && !safeToken(o.filename)) out.push(`${at}.filename is not a non-empty string without quotes or line breaks`);
    if (typeof o.contentType !== "string" || !MEDIA_TYPE.test(o.contentType)) out.push(`${at}.contentType is not a type/subtype`);
    return out;
  });
}

/** A boundary both arms share, derived from the parts: the same bytes give the same boundary on every run. */
export function boundaryFor(parts: ResolvedPart[]): string {
  const h = crypto.createHash("sha256");
  for (const p of parts) {
    h.update(`${p.name}\0${p.filename ?? ""}\0${p.contentType ?? ""}\0${p.value.length}\0`);
    h.update(p.value);
  }
  return `----p2-write-comparator-${h.digest("hex").slice(0, 32)}`;
}

export const multipartContentType = (boundary: string) => `multipart/form-data; boundary=${boundary}`;

/** RFC 7578 multipart/form-data, the parts in the order given, CRLF line ends. */
export function encodeMultipart(parts: ResolvedPart[], boundary: string): Buffer {
  const chunks: Buffer[] = [];
  for (const p of parts) {
    if (p.value.includes(boundary)) throw new Error(`the boundary ${boundary} occurs inside part ${p.name}`);
    let head = `--${boundary}\r\nContent-Disposition: form-data; name="${p.name}"`;
    if (p.filename !== undefined) head += `; filename="${p.filename}"`;
    head += "\r\n";
    if (p.contentType !== undefined) head += `Content-Type: ${p.contentType}\r\n`;
    chunks.push(Buffer.from(`${head}\r\n`, "utf8"), p.value, Buffer.from("\r\n", "utf8"));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
  return Buffer.concat(chunks);
}

/**
 * The upload-byte-flipped plant (run.ts): the parts with the LAST byte of the first file part XOR 0x01 and
 * nothing else changed - a copy, the scenario's own parts untouched. The last byte, so a file's magic number
 * (fileContentValidation.ts) still passes and the change reaches the stored picture. null: no file part.
 */
export function flipLastByteOfFirstFile(parts: ResolvedPart[]): ResolvedPart[] | null {
  const i = parts.findIndex((p) => p.filename !== undefined && p.value.length > 0);
  if (i < 0) return null;
  return parts.map((p, j) => {
    if (j !== i) return p;
    const v = Buffer.from(p.value);
    v[v.length - 1] ^= 0x01;
    return { ...p, value: v };
  });
}
