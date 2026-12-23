import {
  BuildingRuleError,
  COVER_TOO_LARGE,
  coverPictureOf,
  galleryPicturesOf,
  galleryPictureTooLarge,
  isCoverTooLarge,
  NO_COVER_PICTURE,
  NO_GALLERY_PICTURES,
  type BuildingPicture,
  type BuildingRecord,
} from "../domain/building";
import { assertCompanyWritable, assertMayEditBuilding, type BuildingActor, type BuildingCompanyWritability } from "./building-access";

/**
 * UPLOAD A BUILDING'S PICTURES - the application services behind POST /buildings/upload/:buildingId/image
 * (B2, the cover) and .../gallery (B3) (issue #107), on /api/v1/admin/buildings, /api/v1/manager/buildings
 * and the legacy /api/v1/admin/branches alias.
 *
 * Extracted from the Express handlers uploadBuildingImage and uploadBuildingGallery (BuildingController.ts,
 * deleted with their registrations in the same PR), with their order kept: the live Building is read (404),
 * the parts picked by field name (400 when there is none), the size limit checked, then each picture
 * stored and recorded. PICTURE STORAGE IS EXACTLY THE EXPRESS HANDLERS' (owner ruling: storage changes come
 * after cutover): the same object-store call with the same document type and metadata, the same browser URL
 * rule, a Document per picture and, for the cover, the Building's imageUrl. No audit row - the handlers
 * wrote none. No transaction: a gallery picture that fails to store after earlier ones were recorded leaves
 * those recorded and fails the call, as before.
 *
 * Permission and the Company's writability are asked here as well as in the route (building-access.ts).
 */
export type StoredPicture = { ok: true; url: string } | { ok: false; error?: string };
export interface BuildingPictureStore {
  /** Stores one picture in the Company's object store (or its fallback) and returns the URL a browser can load. */
  store(picture: BuildingPicture, companyId: string, kind: "cover" | "gallery", meta: { name: string; description: string; uploadedBy: string }): Promise<StoredPicture>;
}
export interface BuildingPictureRepository {
  /** The Building with this id in this Company that is not soft-deleted, or null. */
  findLive(companyId: string, buildingId: string): Promise<BuildingRecord | null>;
  /** A BUILDING_COVER Document for the picture (only when the uploader is known, as before). */
  recordCoverDocument(input: { companyId: string; buildingId: string; buildingName: string; url: string; picture: BuildingPicture; uploadedById: string }): Promise<void>;
  /** Sets the Building's imageUrl. */
  setCover(buildingId: string, url: string): Promise<void>;
  /** A BUILDING_GALLERY Document for the picture; its id, url and name. */
  recordGalleryDocument(input: { companyId: string; buildingId: string; buildingName: string; url: string; picture: BuildingPicture; uploadedById: string }): Promise<{ id: string; url: string; name: string }>;
}

export const UPLOAD_BUILDING_COVER = Symbol("UPLOAD_BUILDING_COVER");
export const UPLOAD_BUILDING_GALLERY = Symbol("UPLOAD_BUILDING_GALLERY");
export const BUILDING_PICTURE_STORE = Symbol("BUILDING_PICTURE_STORE");

export type UploadBuildingPicturesInput = { actor: BuildingActor; companyId: string; buildingId: string; pictures: BuildingPicture[] };

async function liveBuilding(buildings: BuildingPictureRepository, companies: BuildingCompanyWritability, input: UploadBuildingPicturesInput): Promise<BuildingRecord> {
  assertMayEditBuilding(input.actor, input.companyId, input.buildingId);
  await assertCompanyWritable(companies, input.companyId);
  const building = await buildings.findLive(input.companyId, input.buildingId);
  // The picture handlers named it a Building on every mount, the /branches alias included.
  if (!building) throw new BuildingRuleError("NOT_FOUND", "Building not found", 404);
  return building;
}

export class UploadBuildingCover {
  constructor(
    private readonly buildings: BuildingPictureRepository,
    private readonly pictures: BuildingPictureStore,
    private readonly companies: BuildingCompanyWritability,
  ) {}

  /** Returns the cover's URL. */
  async execute(input: UploadBuildingPicturesInput): Promise<string> {
    const building = await liveBuilding(this.buildings, this.companies, input);
    const picture = coverPictureOf(input.pictures);
    if (!picture) throw new BuildingRuleError("NO_PICTURE", NO_COVER_PICTURE, 400);
    if (isCoverTooLarge(picture)) throw new BuildingRuleError("PICTURE_TOO_LARGE", COVER_TOO_LARGE, 400);

    const stored = await this.pictures.store(picture, input.companyId, "cover", {
      name: `${building.name} - Cover`,
      description: `Cover image for ${building.name}`,
      uploadedBy: input.actor.userId || "system",
    });
    if (!stored.ok) throw new BuildingRuleError("PICTURE_NOT_STORED", stored.error || "Failed to upload building image", 500);

    if (input.actor.userId) {
      await this.buildings.recordCoverDocument({ companyId: input.companyId, buildingId: input.buildingId, buildingName: building.name, url: stored.url, picture, uploadedById: input.actor.userId });
    }
    await this.buildings.setCover(input.buildingId, stored.url);
    return stored.url;
  }
}

export class UploadBuildingGallery {
  constructor(
    private readonly buildings: BuildingPictureRepository,
    private readonly pictures: BuildingPictureStore,
    private readonly companies: BuildingCompanyWritability,
  ) {}

  /** Returns each recorded picture's Document id, url and name, in part order. */
  async execute(input: UploadBuildingPicturesInput): Promise<Array<{ id: string; url: string; name: string }>> {
    const building = await liveBuilding(this.buildings, this.companies, input);
    const pictures = galleryPicturesOf(input.pictures);
    if (pictures.length === 0) throw new BuildingRuleError("NO_PICTURE", NO_GALLERY_PICTURES, 400);
    if (!input.actor.userId) throw new BuildingRuleError("NO_UPLOADER", "Authenticated user is required to upload gallery images", 401);
    const tooLarge = galleryPictureTooLarge(pictures);
    if (tooLarge) throw new BuildingRuleError("PICTURE_TOO_LARGE", `Each gallery image must be 2MB or smaller (${tooLarge.originalname})`, 400);

    const uploaded: Array<{ id: string; url: string; name: string }> = [];
    for (const picture of pictures) {
      const stored = await this.pictures.store(picture, input.companyId, "gallery", {
        name: `${building.name} - Gallery`,
        description: `Gallery image for ${building.name}`,
        uploadedBy: input.actor.userId,
      });
      if (!stored.ok) throw new BuildingRuleError("PICTURE_NOT_STORED", stored.error || `Failed to upload ${picture.originalname}`, 500);
      uploaded.push(
        await this.buildings.recordGalleryDocument({ companyId: input.companyId, buildingId: input.buildingId, buildingName: building.name, url: stored.url, picture, uploadedById: input.actor.userId }),
      );
    }
    return uploaded;
  }
}
