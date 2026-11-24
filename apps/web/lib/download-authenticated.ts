"use client";

import { getSession } from "next-auth/react";
import { API_URL } from "./config";

/** GET download with Bearer token (e.g. CSV export). Path must start with `/api/...`. */
export async function downloadAuthenticatedFile(
  apiPathWithQuery: string,
  filenameFallback: string,
): Promise<void> {
  const session = await getSession();
  const headers = new Headers();
  const token = session?.accessToken;
  if (typeof token === "string" && token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let requestPath = apiPathWithQuery;
  if (
    typeof window !== "undefined" &&
    window.location.pathname.includes("/dashboard/building_manager") &&
    requestPath.startsWith("/api/v1/admin")
  ) {
    requestPath = `/api/v1/manager${requestPath.slice("/api/v1/admin".length)}`;
  }

  const url = `${API_URL}${requestPath}`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(text || `Download failed (${res.status})`);
  }

  const blob = await res.blob();
  const cd = res.headers.get("Content-Disposition");
  let filename = filenameFallback;
  const m = cd?.match(/filename="?([^";]+)"?/i);
  if (m?.[1]) filename = m[1];

  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}
