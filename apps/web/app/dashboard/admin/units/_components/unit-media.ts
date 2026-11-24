import { formatAreaM2, type UnitDetail, type UnitDocument } from "./types";
import type { CompanyDocumentItem } from "@/app/dashboard/global/(pages)/companies/_components/DocumentsSlider";

export function isImageFile(doc: { url: string; fileType?: string }) {
  const mime = doc.fileType?.toLowerCase() ?? "";
  if (mime.startsWith("image/")) return true;
  const url = doc.url.toLowerCase().split("?")[0];
  return /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/.test(url);
}

export function toPreviewDocument(doc: UnitDocument): CompanyDocumentItem {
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

export function buildUnitMediaGallery(unit: UnitDetail): CompanyDocumentItem[] {
  const items: CompanyDocumentItem[] = [];
  const seen = new Set<string>();

  const push = (item: CompanyDocumentItem) => {
    if (!item.url || seen.has(item.url)) return;
    seen.add(item.url);
    items.push(item);
  };

  if (unit.imageUrl) {
    push({
      id: "cover-image",
      name: `${unit.unitNumber} — Main`,
      type: "UNIT_COVER",
      status: "APPROVED",
      url: unit.imageUrl,
      fileType: "image/jpeg",
    });
  }

  for (const doc of unit.documents ?? []) {
    if (
      isImageFile(doc) ||
      doc.type === "UNIT_GALLERY" ||
      doc.type === "UNIT_COVER"
    ) {
      push(toPreviewDocument(doc));
    }
  }

  return items;
}

export function formatUnitDate(date?: string | null) {
  if (!date) return "—";
  return new Date(date).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatSize(unit: UnitDetail): string {
  return formatAreaM2(unit) ?? "—";
}
