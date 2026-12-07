import { Injectable } from "@nestjs/common";
import { uploadFile } from "@/lib/digitalocean-spaces";
import { browserUrlForUploadedImage } from "@/utils/uploaded-image-url";
import type { BuildingPicture } from "../domain/building";
import type { BuildingPictureStore, StoredPicture } from "../application/upload-building-pictures";

/**
 * Where a Building's pictures are kept - EXACTLY as the Express handlers kept them (owner ruling: picture
 * storage changes come after cutover). The same object-store call (src/lib/digitalocean-spaces.ts uploadFile)
 * with the same document type - LOGO for the cover, OTHER for the gallery - and the same metadata, public as
 * before (R7-AC-2: Building and Unit cover images are public by design), and the same browser URL rule
 * (src/utils/uploaded-image-url.ts): with no object store configured a small web image is kept as a data URL.
 */
@Injectable()
export class ObjectStoreBuildingPictures implements BuildingPictureStore {
  async store(picture: BuildingPicture, companyId: string, kind: "cover" | "gallery", meta: { name: string; description: string; uploadedBy: string }): Promise<StoredPicture> {
    const file = picture as unknown as Express.Multer.File;
    const uploadResult = await uploadFile(file, companyId, kind === "cover" ? "LOGO" : "OTHER", {
      name: meta.name,
      description: meta.description,
      uploadedBy: meta.uploadedBy,
      context: "company",
    });
    if (!uploadResult.success || !uploadResult.document) return { ok: false, error: uploadResult.error };
    return { ok: true, url: browserUrlForUploadedImage(uploadResult.document.fileUrl, file) };
  }
}
