import prisma from "@/lib/prisma";

export type FileUrlOwnerMap = Map<
  string,
  { ownerTenantId: string; tenantCount: number }
>;

export function normalizeFileUrl(url: string): string {
  return url.trim().toLowerCase().split("?")[0] ?? "";
}

function isPhotoDocument(doc: { type: string; name?: string | null }): boolean {
  const type = doc.type.toUpperCase();
  if (type === "PASSPORT_PHOTO") return true;
  const name = (doc.name ?? "").toLowerCase();
  return (
    name.includes("tenant photo") ||
    name.includes("profile photo") ||
    name.includes("passport_photo")
  );
}

function newer(
  a: { tenantId: string; at: number } | null,
  tenantId: string,
  at: number,
): { tenantId: string; at: number } {
  if (!a || at >= a.at) return { tenantId, at };
  return a;
}

/**
 * Per Spaces URL: how many tenants point at it, and who uploaded last.
 * Shared company keys (`companies/{type}/{companyId}.ext`) were overwritten;
 * only the latest writer still has the bytes that are in the object.
 */
export function buildFileUrlOwnerMap(
  tenants: Array<{ id: string; photoUrl: string | null; updatedAt: Date }>,
  documents: Array<{
    tenantId: string | null;
    url: string;
    uploadedAt: Date;
  }>,
): FileUrlOwnerMap {
  type Agg = {
    tenants: Set<string>;
    latestDoc: { tenantId: string; at: number } | null;
    latestPhoto: { tenantId: string; at: number } | null;
  };
  const grouped = new Map<string, Agg>();

  const ensure = (key: string): Agg => {
    let row = grouped.get(key);
    if (!row) {
      row = { tenants: new Set(), latestDoc: null, latestPhoto: null };
      grouped.set(key, row);
    }
    return row;
  };

  for (const doc of documents) {
    if (!doc.tenantId || !doc.url?.trim()) continue;
    const key = normalizeFileUrl(doc.url);
    if (!key) continue;
    const row = ensure(key);
    row.tenants.add(doc.tenantId);
    row.latestDoc = newer(row.latestDoc, doc.tenantId, doc.uploadedAt.getTime());
  }

  for (const tenant of tenants) {
    if (!tenant.photoUrl?.trim()) continue;
    const key = normalizeFileUrl(tenant.photoUrl);
    if (!key) continue;
    const row = ensure(key);
    row.tenants.add(tenant.id);
    row.latestPhoto = newer(
      row.latestPhoto,
      tenant.id,
      tenant.updatedAt.getTime(),
    );
  }

  const owners: FileUrlOwnerMap = new Map();
  for (const [key, row] of grouped) {
    const owner = row.latestDoc ?? row.latestPhoto;
    if (!owner) continue;
    owners.set(key, {
      ownerTenantId: owner.tenantId,
      tenantCount: row.tenants.size,
    });
  }
  return owners;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Dedicated Spaces object under `tenants/{tenantId}/…` — always this tenant. */
export function isTenantOwnedObjectUrl(
  url: string,
  tenantId: string,
): boolean {
  if (!tenantId.trim()) return false;
  return new RegExp(`/tenants/${escapeRegExp(tenantId)}(/|$)`, "i").test(url);
}

export function isFileUrlSafeForTenant(
  url: string | null | undefined,
  tenantId: string,
  owners: FileUrlOwnerMap,
): boolean {
  const key = url ? normalizeFileUrl(url) : "";
  if (!key) return false;
  if (isTenantOwnedObjectUrl(key, tenantId)) return true;
  const info = owners.get(key);
  if (!info) return true;
  return info.ownerTenantId === tenantId;
}

export function pickSafePhotoUrl(
  tenantId: string,
  storedPhotoUrl: string | null | undefined,
  documents: Array<{
    type: string;
    name?: string | null;
    url: string;
    uploadedAt?: Date;
  }>,
  owners: FileUrlOwnerMap,
): string | null {
  const photoDocs = documents
    .filter(
      (d) =>
        isPhotoDocument(d) &&
        isFileUrlSafeForTenant(d.url, tenantId, owners),
    )
    .sort((a, b) => {
      const aT = a.uploadedAt ? new Date(a.uploadedAt).getTime() : 0;
      const bT = b.uploadedAt ? new Date(b.uploadedAt).getTime() : 0;
      return bT - aT;
    });

  const tenantKeyed = photoDocs.find((d) =>
    isTenantOwnedObjectUrl(d.url, tenantId),
  );
  if (tenantKeyed?.url?.trim()) return tenantKeyed.url.trim();
  if (photoDocs[0]?.url?.trim()) return photoDocs[0].url.trim();
  if (
    storedPhotoUrl?.trim() &&
    isFileUrlSafeForTenant(storedPhotoUrl, tenantId, owners)
  ) {
    return storedPhotoUrl.trim();
  }
  return null;
}

export function redactUnsafeFileUrls<T extends { url: string }>(
  documents: T[],
  tenantId: string,
  owners: FileUrlOwnerMap,
): T[] {
  return documents.map((doc) => {
    if (isFileUrlSafeForTenant(doc.url, tenantId, owners)) return doc;
    return { ...doc, url: "" };
  });
}

export type TenantFileRef = {
  id: string;
  type: string;
  name: string | null;
  url: string;
  uploadedAt: Date;
};

export type CompanyFileUrlIndex = {
  owners: FileUrlOwnerMap;
  documentsByTenantId: Map<string, TenantFileRef[]>;
};

export async function loadCompanyFileUrlIndex(
  companyId: string,
): Promise<CompanyFileUrlIndex> {
  const [tenants, documents] = await Promise.all([
    prisma.tenant.findMany({
      where: { companyId, isDeleted: false },
      select: { id: true, photoUrl: true, updatedAt: true },
    }),
    prisma.document.findMany({
      where: { companyId, isDeleted: false, tenantId: { not: null } },
      select: { id: true, tenantId: true, url: true, uploadedAt: true, type: true, name: true },
    }),
  ]);

  const documentsByTenantId = new Map<string, TenantFileRef[]>();
  for (const doc of documents) {
    if (!doc.tenantId) continue;
    const list = documentsByTenantId.get(doc.tenantId) ?? [];
    list.push({
      id: doc.id,
      type: doc.type,
      name: doc.name,
      url: doc.url,
      uploadedAt: doc.uploadedAt,
    });
    documentsByTenantId.set(doc.tenantId, list);
  }

  return {
    owners: buildFileUrlOwnerMap(tenants, documents),
    documentsByTenantId,
  };
}
