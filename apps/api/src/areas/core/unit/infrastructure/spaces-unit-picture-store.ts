import { Injectable } from "@nestjs/common";
import { uploadFile } from "@/lib/digitalocean-spaces";
import { browserUrlForUploadedImage } from "@/utils/uploaded-image-url";
import type { UploadedPicture } from "../domain/unit";
import type { UnitPictureStore } from "../application/unit-ports";

/**
 * A Unit's pictures in the kernel's object store, exactly as uploadUnitImage and uploadUnitGallery stored them:
 * uploadFile with the Company as owner, LOGO for the cover and OTHER for a gallery picture, context "company"; with
 * no object store configured the stored link is fallback://, and the browser is given a data URL (brief 17).
 */
@Injectable()
export class SpacesUnitPictureStore implements UnitPictureStore {
  async store(file: UploadedPicture, companyId: string, category: "LOGO" | "OTHER", meta: { name: string; description: string; uploadedBy: string }) {
    const result = await uploadFile(file as Express.Multer.File, companyId, category, { ...meta, context: "company" });
    if (!result.success || !result.document) return { ok: false as const, error: result.error };
    return { ok: true as const, fileUrl: result.document.fileUrl };
  }

  browserUrl(fileUrl: string, file: UploadedPicture): string {
    return browserUrlForUploadedImage(fileUrl, file as Express.Multer.File);
  }
}
