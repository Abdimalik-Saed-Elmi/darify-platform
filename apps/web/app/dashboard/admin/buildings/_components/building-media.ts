import type { Building, BuildingDocument } from "./types";
import type { CompanyDocumentItem } from "@/app/dashboard/global/(pages)/companies/_components/DocumentsSlider";

export function isImageFile(doc: { url: string; fileType?: string }) {
  const mime = doc.fileType?.toLowerCase() ?? "";
  if (mime.startsWith("image/")) return true;
  const url = doc.url.toLowerCase().split("?")[0];
  return /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/.test(url);
}

export function toPreviewDocument(doc: BuildingDocument): CompanyDocumentItem {
  return {
    id: doc.id,
    name: doc.name || doc.fileName,
    type: doc.type,
    status: "APPROVED",
    fileSize: doc.fileSize,
    fileType: doc.fileType,
    uploadedAt: doc.uploadedAt,
    url: doc.url,
  };
}

export function buildMediaGallery(
  building: Building,
): CompanyDocumentItem[] {
  const items: CompanyDocumentItem[] = [];
  const seen = new Set<string>();

  const push = (item: CompanyDocumentItem) => {
    if (!item.url || seen.has(item.url)) return;
    seen.add(item.url);
    items.push(item);
  };

  if (building.imageUrl) {
    push({
      id: "cover-image",
      name: `${building.name} — Cover`,
      type: "BUILDING_COVER",
      status: "APPROVED",
      url: building.imageUrl,
      fileType: "image/jpeg",
    });
  }

  for (const doc of building.documents ?? []) {
    if (
      isImageFile(doc) ||
      doc.type === "BUILDING_GALLERY" ||
      doc.type === "BUILDING_COVER"
    ) {
      push(toPreviewDocument(doc));
    }
  }

  return items;
}

export function buildDocumentList(
  building: Building,
): CompanyDocumentItem[] {
  return (building.documents ?? [])
    .filter(
      (d) =>
        d.type !== "BUILDING_GALLERY" &&
        d.type !== "BUILDING_COVER" &&
        !isImageFile(d),
    )
    .map(toPreviewDocument)
    .sort(
      (a, b) =>
        new Date(b.uploadedAt || 0).getTime() -
        new Date(a.uploadedAt || 0).getTime(),
    );
}

export function formatBuildingDate(date?: string | null) {
  if (!date) return "—";
  return new Date(date).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatFileSize(bytes?: number) {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
