import { MAX_UNIT_PICTURE_BYTES, pickCoverFile, pickGalleryFiles, refused, unitNotFound, UnitRuleError, type UploadedPicture } from "../domain/unit";
import { assertBuildingInScope, assertMayUseUnits, assertWritable, isScoped, type CompanyWritability, type UnitActor } from "./unit-access";
import type { UnitPictureStore, UnitRepository } from "./unit-ports";

/**
 * A UNIT'S PICTURES - the application services behind POST /units/upload/:unitId/image and .../gallery on both
 * mounts (issue #108, C2 and C3). multer reads the form-data in front of them (the composition root's chain, as
 * the Express router file ran companyDocumentsUpload and validateUploadedFileContent); these pick the parts by
 * field name and store them.
 *
 * Extracted from uploadUnitImage and uploadUnitGallery (UnitCompanyController.ts, deleted with their registrations
 * in the same PR), with their order kept: the manager's Building of the Unit (read with no Company filter, as
 * denyIfManagerUnitDenied read it), the live Unit of the Company (404), the parts (400), their size (400 over 2 MB);
 * then each picture is stored, its Document written, and (cover) the Unit's imageUrl set - no transaction, as before:
 * a gallery that fails part-way keeps the pictures already written. Nothing is removed.
 */

export const UPLOAD_UNIT_IMAGE = Symbol("UPLOAD_UNIT_IMAGE");
export const UPLOAD_UNIT_GALLERY = Symbol("UPLOAD_UNIT_GALLERY");

type Input<F> = { actor: UnitActor; companyId: string; unitId: string; files: readonly F[] };

abstract class UnitPictures {
  constructor(
    protected readonly units: UnitRepository,
    protected readonly store: UnitPictureStore,
    protected readonly companies: CompanyWritability,
  ) {}

  protected async guard(actor: UnitActor, companyId: string, unitId: string): Promise<void> {
    assertMayUseUnits(actor, companyId);
    if (isScoped(actor)) assertBuildingInScope(actor, (await this.units.buildingOfLiveUnit(unitId))?.buildingId);
    await assertWritable(this.companies, companyId);
  }
}

export class UploadUnitImage extends UnitPictures {
  /** The cover's browser URL. */
  async execute<F extends UploadedPicture>(input: Input<F>): Promise<string> {
    const { actor, companyId, unitId } = input;
    await this.guard(actor, companyId, unitId);

    const unit = await this.units.findLiveInCompany(companyId, unitId, true);
    if (!unit) throw unitNotFound();

    const file = pickCoverFile(input.files);
    if (!file) throw refused("No image file uploaded");
    if (file.size > MAX_UNIT_PICTURE_BYTES) throw refused("Unit image must be 2MB or smaller");

    const name = `${unit.unitNumber} - Main`;
    const description = `Main image for unit ${unit.unitNumber}`;
    const stored = await this.store.store(file, companyId, "LOGO", { name, description, uploadedBy: actor.userId || "system" });
    if (!stored.ok) throw new UnitRuleError("UPLOAD_FAILED", stored.error || "Failed to upload unit image", 500);

    const coverUrl = this.store.browserUrl(stored.fileUrl, file);
    if (actor.userId) {
      await this.units.recordPictureDocument({
        type: "UNIT_COVER",
        name,
        description,
        fileName: file.originalname,
        url: coverUrl,
        fileSize: file.size,
        fileType: file.mimetype,
        uploadedById: actor.userId,
        companyId,
        buildingId: unit.buildingId,
        unitId,
      });
    }
    await this.units.setCoverUrl(unitId, coverUrl);
    return coverUrl;
  }
}

export class UploadUnitGallery extends UnitPictures {
  /** Each stored picture's Document: { id, url, name }, in the order the parts came. */
  async execute<F extends UploadedPicture>(input: Input<F>): Promise<Array<{ id: string; url: string; name: string }>> {
    const { actor, companyId, unitId } = input;
    await this.guard(actor, companyId, unitId);

    const unit = await this.units.findLiveInCompany(companyId, unitId, false);
    if (!unit) throw unitNotFound();

    const files = pickGalleryFiles(input.files);
    if (files.length === 0) throw refused("No gallery files uploaded");
    if (!actor.userId) throw new UnitRuleError("UPLOAD_NEEDS_USER", "Authenticated user is required to upload gallery images", 401);
    const tooLarge = files.find((f) => f.size > MAX_UNIT_PICTURE_BYTES);
    if (tooLarge) throw refused(`Each gallery image must be 2MB or smaller (${tooLarge.originalname})`);

    const name = `${unit.unitNumber} - Gallery`;
    const description = `Gallery image for unit ${unit.unitNumber}`;
    const uploaded: Array<{ id: string; url: string; name: string }> = [];
    for (const file of files) {
      const stored = await this.store.store(file, companyId, "OTHER", { name, description, uploadedBy: actor.userId });
      if (!stored.ok) throw new UnitRuleError("UPLOAD_FAILED", stored.error || `Failed to upload ${file.originalname}`, 500);
      uploaded.push(
        await this.units.recordPictureDocument({
          type: "UNIT_GALLERY",
          name,
          description,
          fileName: file.originalname,
          url: this.store.browserUrl(stored.fileUrl, file),
          fileSize: file.size,
          fileType: file.mimetype,
          uploadedById: actor.userId,
          companyId,
          buildingId: unit.buildingId,
          unitId,
        }),
      );
    }
    return uploaded;
  }
}
