"use client";

import { API_URL } from "./config";
import { getSession } from "next-auth/react";

/**
 * FILES IN AND OUT OF THE EXCEL ENGINE (item Z, tickets 01-04).
 *
 * WHY THIS IS NOT `apiFetch`. `lib/api-client.ts` parses every answer as JSON and returns an
 * `ApiResponse<T>`, which is right for every other call in this app and wrong for these five: three
 * of them answer with a WORKBOOK, and one of those answers with a workbook on the unhappy path - the
 * rejects file is the user's own sheet handed back with a Reason column. A helper that assumes JSON
 * cannot carry that.
 *
 * WHAT IT DELIBERATELY DOES NOT COPY. `apiFetch` reads the token from the NextAuth session and then
 * falls back to the `auth_token` cookie. This reads the session only, because the fallback exists for
 * a cookie the browser SENDS BY ITSELF on a same-site request - `credentials` is left at the default
 * for exactly that reason. Duplicating the fallback would duplicate a decision; relying on the
 * browser does not.
 *
 * EVERY REFUSAL FROM THESE ROUTES IS JSON, even the ones whose happy path is a file. So each helper
 * checks the content type before trusting what it has, and a refusal is read as `{ code, error }` and
 * thrown with the server's own sentence. The engine writes those sentences for a person to act on -
 * "Nothing was created. 3 of 40 rows cannot be used..." - and losing them to a generic "request
 * failed" would throw away the whole point of the dry run.
 */

const JSON_TYPE = /application\/json/i;

export type SheetRefusal = { code?: string; error: string };

export class SheetError extends Error {
  readonly code?: string;
  /** The dry-run style report, when the refusal carried one (the import's 422 does). */
  readonly report?: unknown;
  constructor(message: string, code?: string, report?: unknown) {
    super(message);
    this.name = "SheetError";
    this.code = code;
    this.report = report;
  }
}

async function authHeaders(): Promise<Headers> {
  const headers = new Headers();
  try {
    const session = await getSession();
    const token = (session as { accessToken?: string } | null)?.accessToken;
    if (token) headers.set("Authorization", `Bearer ${token}`);
  } catch {
    // No session to read. The cookie the browser sends by itself may still authorise the request,
    // and the server's own 401 is a better answer than a guess made here.
  }
  return headers;
}

/** Read a JSON refusal body, falling back to the status line when there is nothing to read. */
async function refusalOf(res: Response): Promise<SheetError> {
  try {
    const body = (await res.json()) as SheetRefusal & { data?: unknown };
    if (body?.error) return new SheetError(body.error, body.code, body.data);
  } catch {
    // not JSON, or empty
  }
  return new SheetError(`The server answered ${res.status}.`);
}

/**
 * Hand the browser a file. The name comes from `Content-Disposition` when the server sends one, so
 * the engine stays the one place that decides what a workbook is called.
 */
function save(blob: Blob, fallbackName: string, disposition: string | null) {
  const named = disposition?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i)?.[1];
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = named ? decodeURIComponent(named) : fallbackName;
  a.click();
  URL.revokeObjectURL(url);
}

/** GET a workbook and save it. Throws a SheetError carrying the server's sentence on a refusal. */
export async function downloadSheet(path: string, fallbackName: string): Promise<void> {
  const res = await fetch(`${API_URL}${path}`, { headers: await authHeaders() });
  if (!res.ok || JSON_TYPE.test(res.headers.get("content-type") ?? "")) {
    throw await refusalOf(res);
  }
  save(await res.blob(), fallbackName, res.headers.get("content-disposition"));
}

/** POST a file and read a JSON answer (the dry run and the import). */
export async function postSheetFile<T>(path: string, file: File): Promise<T> {
  const form = new FormData();
  form.append("file", file);
  // No Content-Type: the browser must set the multipart boundary itself.
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: await authHeaders(),
    body: form,
  });
  const body = (await res.json().catch(() => null)) as
    | { success?: boolean; data?: T; error?: string; code?: string }
    | null;
  if (!res.ok || !body?.success) {
    throw new SheetError(body?.error ?? `The server answered ${res.status}.`, body?.code, body?.data);
  }
  return body.data as T;
}

/** POST a file and save the workbook that comes back (the rejects file). */
export async function postSheetFileForDownload(
  path: string,
  file: File,
  fallbackName: string,
): Promise<void> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: await authHeaders(),
    body: form,
  });
  if (!res.ok || JSON_TYPE.test(res.headers.get("content-type") ?? "")) {
    throw await refusalOf(res);
  }
  save(await res.blob(), fallbackName, res.headers.get("content-disposition"));
}
