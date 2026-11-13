// Follows: app/dashboard/admin/real-estate/titles/_components/title-api.ts (route-local paths and hooks, catalogue pattern 24)
// The nine building-attachment calls of the contract (sections 3.1 to 3.3), each answered in the API's own words.
"use client";

import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { BusinessKey } from "./businesses-types";

const enc = encodeURIComponent;
const ADMIN = "/api/v1/admin";

/** Where each business keeps its building attachment. */
export const attachmentBase = (business: BusinessKey, buildingId: string): string =>
  business === "sales"
    ? `${ADMIN}/sales/buildings/${enc(buildingId)}`
    : business === "assoc"
      ? `${ADMIN}/associations/buildings/${enc(buildingId)}`
      : `${ADMIN}/pm/buildings/${enc(buildingId)}`;

export const businessKeys = {
  periods: (business: BusinessKey, buildingId: string) => ["building-businesses", business, buildingId] as const,
  persons: ["persons", "pick"] as const,
};

/** A refusal keeps its API sentence and its code (BUILDING_HAS_OPEN_SALES and the rest). */
export class AttachmentRefusal extends Error {
  code?: string;
  details?: unknown;
  constructor(message: string, code?: string, details?: unknown) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export async function postAttachment(
  business: BusinessKey,
  buildingId: string,
  body: Record<string, unknown>,
  tail = "attachment",
  method: "POST" | "PATCH" = "POST",
) {
  const res = await apiFetch(`${attachmentBase(business, buildingId)}/${tail}`, { method, body: JSON.stringify(body) });
  if (!res.success) throw new AttachmentRefusal(formatApiError(res.error) || "Request failed", res.code, res.details);
  return res;
}

/** Clearing a tick: POST .../attachment/end { effectiveTo }. */
export const endAttachment = (business: BusinessKey, buildingId: string, effectiveTo: string) =>
  postAttachment(business, buildingId, { effectiveTo }, "attachment/end");

/** The building-level title chain, entered once and written to each unit's own chain (contract 3.1, D3). */
export type TitleChainAnswer = { created: { unitId: string; chainId: string }[]; skipped: { unitId: string; reason: string }[] };
export const postTitleChain = (buildingId: string, body: Record<string, unknown>) =>
  apiFetch<TitleChainAnswer>(`${attachmentBase("sales", buildingId)}/title-chain`, { method: "POST", body: JSON.stringify(body) });

/** One evidence document, uploaded once on a created chain, attached to the building's other chains. */
export const postTitleChainEvidence = (buildingId: string, body: Record<string, unknown>) =>
  apiFetch(`${attachmentBase("sales", buildingId)}/title-chain/evidence`, { method: "POST", body: JSON.stringify(body) });

export type PersonOption = { id: string; name: string; phone?: string | null; email?: string | null };

/** GET /admin/persons?limit=50&q= (the Company's Persons; q matches name, phone, ID or passport number, email; at most 50 come back, so the picker asks again as the user types). */
export async function fetchPersons(q = ""): Promise<PersonOption[]> {
  const res = await apiFetch<PersonOption[]>(`${ADMIN}/persons?limit=50${q.trim() ? `&q=${enc(q.trim())}` : ""}`);
  if (!res.success) throw new Error(formatApiError(res.error) || "Failed to load persons");
  return res.data ?? [];
}
