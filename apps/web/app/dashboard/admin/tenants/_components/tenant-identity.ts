export type TenantIdentityDocument = {
  id: string;
  name: string;
  type: string;
  url: string;
  fileType?: string | null;
  uploadedAt: string;
  status: string;
};

const PHOTO_TYPES = new Set(["PASSPORT_PHOTO"]);
const ID_TYPES = new Set(["IDENTITY_CARD", "LICENSE"]);

function normalizeUrl(url: string): string {
  return url.trim().toLowerCase().split("?")[0] ?? "";
}

function haystack(doc: TenantIdentityDocument): string {
  return `${doc.name} ${doc.type}`.toLowerCase();
}

export function isImageIdentityFile(doc: {
  url: string;
  fileType?: string | null;
}): boolean {
  const mime = doc.fileType?.toLowerCase() ?? "";
  if (mime.startsWith("image/")) return true;
  const url = doc.url.toLowerCase().split("?")[0];
  return /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/.test(url);
}

export function isPdfIdentityFile(doc: {
  url: string;
  fileType?: string | null;
}): boolean {
  const mime = doc.fileType?.toLowerCase() ?? "";
  if (mime.includes("pdf")) return true;
  return doc.url.toLowerCase().split("?")[0].endsWith(".pdf");
}

/** Profile / passport-sized photo only — never an ID scan. */
export function isTenantPhotoDocument(doc: TenantIdentityDocument): boolean {
  const type = doc.type.toUpperCase();
  if (PHOTO_TYPES.has(type)) return true;
  const h = haystack(doc);
  return (
    h.includes("tenant photo") ||
    h.includes("profile photo") ||
    h.includes("passport_photo") ||
    h.includes("passport-sized") ||
    h.includes("passport sized") ||
    (h.includes("passport") && h.includes("photo"))
  );
}

/**
 * Identity card / license / national ID scan.
 * Never PASSPORT_PHOTO or anything classified as a profile photo.
 * Does not treat bare "passport" (photo) as an ID document.
 */
export function isTenantIdDocument(doc: TenantIdentityDocument): boolean {
  if (isTenantPhotoDocument(doc)) return false;
  const type = doc.type.toUpperCase();
  if (PHOTO_TYPES.has(type)) return false;
  if (ID_TYPES.has(type)) return true;
  const h = haystack(doc);
  return (
    h.includes("id document") ||
    h.includes("identity_card") ||
    h.includes("identity card") ||
    h.includes("national id") ||
    h.includes("driver license") ||
    h.includes("driver's license") ||
    h.includes("driving licence")
  );
}

function sortByNewest(
  a: TenantIdentityDocument,
  b: TenantIdentityDocument,
): number {
  return (
    new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime()
  );
}

/**
 * ID documents for a tenant. Excludes profile photos and, when photoUrl is
 * known, any row that points at the same file (legacy shared Spaces keys).
 */
export function tenantIdDocuments(
  documents: TenantIdentityDocument[] | undefined,
  photoUrl?: string | null,
): TenantIdentityDocument[] {
  if (!documents?.length) return [];
  const photoKey = photoUrl ? normalizeUrl(photoUrl) : "";
  return documents
    .filter((doc) => Boolean(doc.url?.trim()))
    .filter(isTenantIdDocument)
    .filter((doc) => {
      if (!photoKey) return true;
      return normalizeUrl(doc.url) !== photoKey;
    })
    .sort(sortByNewest);
}

export function latestTenantIdDocument(
  documents: TenantIdentityDocument[] | undefined,
  photoUrl?: string | null,
): TenantIdentityDocument | null {
  return tenantIdDocuments(documents, photoUrl)[0] ?? null;
}

function isTenantScopedFileUrl(url: string): boolean {
  return /\/tenants\//i.test(url);
}

/**
 * Legacy overwrite object only: `…/companies/{type}/{companyId}.ext`
 * (exactly two path segments after `companies/`). Unique keys like
 * `companies/{id}/{type}/{nanoid}-file.ext` must not match.
 */
export function isSharedCompanyKeyPhotoUrl(url: string): boolean {
  const path = normalizeUrl(url);
  if (!path || isTenantScopedFileUrl(path)) return false;
  return /\/companies\/[^/]+\/[^/]+\.[a-z0-9]+$/i.test(path);
}

/**
 * List-row photo: trust the API. `pickSafePhotoUrl` already returns a URL
 * only when this tenant owns the object (unique key or last shared uploader).
 */
export function usableTenantListPhotoUrl(
  photoUrl: string | null | undefined,
  _tenantId?: string | null,
): string | null {
  const url = photoUrl?.trim();
  return url || null;
}

/** Profile photo URL from tenant.photoUrl or a PASSPORT_PHOTO document. */
export function resolveTenantPhotoUrl(
  photoUrl: string | null | undefined,
  documents: TenantIdentityDocument[] | undefined,
): string | null {
  const photoDocs = (documents ?? [])
    .filter((doc) => Boolean(doc.url?.trim()))
    .filter(isTenantPhotoDocument)
    .sort(sortByNewest);
  const tenantKeyed = photoDocs.find((doc) => isTenantScopedFileUrl(doc.url));
  if (tenantKeyed?.url?.trim()) return tenantKeyed.url.trim();
  if (photoUrl?.trim()) return photoUrl.trim();
  const uniqueDoc = photoDocs.find(
    (doc) => doc.url?.trim() && !isSharedCompanyKeyPhotoUrl(doc.url),
  );
  return uniqueDoc?.url?.trim() || photoDocs[0]?.url?.trim() || null;
}

/** Map form ID type to Spaces/Document type — never PASSPORT_PHOTO. */
export function documentTypeForTenantIdType(
  idType: string | null | undefined,
): "IDENTITY_CARD" | "LICENSE" {
  const t = (idType ?? "").trim().toLowerCase();
  if (t === "driver license" || t === "driver's license" || t === "license") {
    return "LICENSE";
  }
  return "IDENTITY_CARD";
}
