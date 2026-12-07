import { describe, expect, it } from "vitest";
import { UploadBuildingCover, UploadBuildingGallery, type BuildingPictureRepository, type BuildingPictureStore, type StoredPicture } from "./upload-building-pictures";
import type { BuildingCompanyWritability } from "./building-access";
import { BuildingRuleError, type BuildingPicture } from "../domain/building";

/**
 * Issue #107 (B2/B3): the picture upload rules live in the APPLICATION SERVICES, not only in the route. A job, an
 * import or a webhook calls them without passing the HTTP guard chain, so they check again: the actor is the
 * Company's administrator, or one of its managers and the Building is in that manager's scope; the Company is
 * writable; the Building is live. Then the Express handlers' order: the parts picked by field name, the size
 * limit, then each picture stored and recorded - the branches the write comparator cannot reach (a picture over
 * the limit, a refusing store, no uploader) are held here.
 */
const C = "company-1";
const admin = { userId: "u-admin", role: "ADMIN", companyId: C };
const manager = { userId: "u-mgr", role: "MANAGER", companyId: C, managerBuildingIds: ["b-1"] };
const pic = (over: Partial<BuildingPicture> = {}): BuildingPicture => ({ fieldname: "image", originalname: "front.png", mimetype: "image/png", size: 10, buffer: Buffer.from("png"), ...over });

function harness(opts: { readOnly?: string | null; missing?: boolean; refuseAt?: number; refusal?: string } = {}) {
  const order: string[] = [];
  const stored: Array<{ name: string; kind: string; meta: unknown }> = [];
  const covers: Array<{ id: string; url: string }> = [];
  const documents: Array<{ kind: string; name: string; url: string; uploadedById: string }> = [];
  const repo: BuildingPictureRepository = {
    async findLive(companyId, buildingId) {
      order.push(`find ${companyId} ${buildingId}`);
      return opts.missing ? null : { id: buildingId, name: "Waberi Heights", isActive: true };
    },
    async recordCoverDocument(input) {
      order.push("cover-document");
      documents.push({ kind: "cover", name: input.picture.originalname, url: input.url, uploadedById: input.uploadedById });
    },
    async setCover(buildingId, url) {
      order.push("set-cover");
      covers.push({ id: buildingId, url });
    },
    async recordGalleryDocument(input) {
      order.push("gallery-document");
      documents.push({ kind: "gallery", name: input.picture.originalname, url: input.url, uploadedById: input.uploadedById });
      return { id: `doc-${documents.length}`, url: input.url, name: input.picture.originalname };
    },
  };
  const store: BuildingPictureStore = {
    async store(picture, _companyId, kind, meta): Promise<StoredPicture> {
      order.push(`store ${picture.originalname}`);
      stored.push({ name: picture.originalname, kind, meta });
      if (opts.refuseAt === stored.length) return { ok: false, error: opts.refusal };
      return { ok: true, url: `data:image/png;base64,${picture.originalname}` };
    },
  };
  const writability: BuildingCompanyWritability = { async readOnlyReason() { order.push("writability"); return opts.readOnly ?? null; } };
  return { cover: new UploadBuildingCover(repo, store, writability), gallery: new UploadBuildingGallery(repo, store, writability), order, stored, covers, documents };
}

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof BuildingRuleError) return { code: e.code, status: e.statusCode, message: e.message };
    throw e;
  }
  throw new Error("expected a refusal");
};

describe("#107 UploadBuildingCover: the rules a job or an import obeys too", () => {
  it("stores the first part named image, file or logo, records its Document, THEN sets the Building's cover", async () => {
    const h = harness();
    const url = await h.cover.execute({ actor: admin, companyId: C, buildingId: "b-9", pictures: [pic({ fieldname: "caption-file", originalname: "x.png" }), pic({ fieldname: "logo", originalname: "logo.png" }), pic({ fieldname: "image" })] });
    expect(url).toBe("data:image/png;base64,logo.png");
    expect(h.stored).toEqual([{ name: "logo.png", kind: "cover", meta: { name: "Waberi Heights - Cover", description: "Cover image for Waberi Heights", uploadedBy: "u-admin" } }]);
    expect(h.order).toEqual(["writability", `find ${C} b-9`, "store logo.png", "cover-document", "set-cover"]);
    expect(h.covers).toEqual([{ id: "b-9", url }]);
  });

  it("refuses no cover part, and a cover over 5 MB, writing nothing", async () => {
    const none = harness();
    expect(await refusal(none.cover.execute({ actor: admin, companyId: C, buildingId: "b-9", pictures: [pic({ fieldname: "gallery" })] }))).toEqual({ code: "NO_PICTURE", status: 400, message: "No image file uploaded" });
    const big = harness();
    expect(await refusal(big.cover.execute({ actor: admin, companyId: C, buildingId: "b-9", pictures: [pic({ size: 5 * 1024 * 1024 + 1 })] }))).toEqual({ code: "PICTURE_TOO_LARGE", status: 400, message: "Building image must be 5MB or smaller" });
    expect(await big.cover.execute({ actor: admin, companyId: C, buildingId: "b-9", pictures: [pic({ size: 5 * 1024 * 1024 })] })).toBeTruthy();
    expect([...none.stored, ...none.documents, ...none.covers]).toEqual([]);
  });

  it("a refusing store answers 500 with its words (else the handler's), and nothing is recorded", async () => {
    const h = harness({ refuseAt: 1, refusal: "bucket says no" });
    expect(await refusal(h.cover.execute({ actor: admin, companyId: C, buildingId: "b-9", pictures: [pic()] }))).toEqual({ code: "PICTURE_NOT_STORED", status: 500, message: "bucket says no" });
    const silent = harness({ refuseAt: 1 });
    expect((await refusal(silent.cover.execute({ actor: admin, companyId: C, buildingId: "b-9", pictures: [pic()] }))).message).toBe("Failed to upload building image");
    expect([...h.documents, ...h.covers]).toEqual([]);
  });

  it("refuses another Company's actor, a role that may not edit, a manager outside his scope - before any read; a read-only Company; a Building that is not live", async () => {
    for (const actor of [{ ...admin, companyId: "company-2" }, { userId: "u-t", role: "TENANT", companyId: C }]) {
      const h = harness();
      expect((await refusal(h.cover.execute({ actor, companyId: C, buildingId: "b-1", pictures: [pic()] }))).code).toBe("NOT_PERMITTED");
      expect(h.order).toEqual([]);
    }
    const out = harness();
    expect(await refusal(out.cover.execute({ actor: manager, companyId: C, buildingId: "b-2", pictures: [pic()] }))).toEqual({ code: "BUILDING_ACCESS_DENIED", status: 403, message: "Building not in your assignments" });
    expect(out.order).toEqual([]);
    const ro = harness({ readOnly: "MEMBERSHIP_EXPIRED" });
    expect((await refusal(ro.cover.execute({ actor: admin, companyId: C, buildingId: "b-9", pictures: [pic()] }))).code).toBe("COMPANY_READ_ONLY");
    const gone = harness({ missing: true });
    expect(await refusal(gone.cover.execute({ actor: manager, companyId: C, buildingId: "b-1", pictures: [pic()] }))).toEqual({ code: "NOT_FOUND", status: 404, message: "Building not found" });
    expect(gone.stored).toEqual([]);
  });
});

describe("#107 UploadBuildingGallery", () => {
  it("stores every part named gallery or file, or starting gallery_ or document_, in part order, one Document each", async () => {
    const h = harness();
    const parts = [pic({ fieldname: "gallery", originalname: "a.png" }), pic({ fieldname: "image", originalname: "cover.png" }), pic({ fieldname: "document_1", originalname: "b.png" }), pic({ fieldname: "gallery_2", originalname: "c.png" }), pic({ fieldname: "file", originalname: "d.png" })];
    const out = await h.gallery.execute({ actor: admin, companyId: C, buildingId: "b-9", pictures: parts });
    expect(out.map((d) => d.name)).toEqual(["a.png", "b.png", "c.png", "d.png"]);
    expect(h.stored[0]).toEqual({ name: "a.png", kind: "gallery", meta: { name: "Waberi Heights - Gallery", description: "Gallery image for Waberi Heights", uploadedBy: "u-admin" } });
    expect(h.order).toEqual(["writability", `find ${C} b-9`, "store a.png", "gallery-document", "store b.png", "gallery-document", "store c.png", "gallery-document", "store d.png", "gallery-document"]);
  });

  it("refuses no gallery part, no uploader, and any picture over 2 MB - naming it - before storing any", async () => {
    const none = harness();
    expect(await refusal(none.gallery.execute({ actor: admin, companyId: C, buildingId: "b-9", pictures: [pic({ fieldname: "image" })] }))).toEqual({ code: "NO_PICTURE", status: 400, message: "No gallery files uploaded" });
    const anon = harness();
    expect(await refusal(anon.gallery.execute({ actor: { ...admin, userId: "" }, companyId: C, buildingId: "b-9", pictures: [pic({ fieldname: "gallery" })] }))).toEqual({ code: "NO_UPLOADER", status: 401, message: "Authenticated user is required to upload gallery images" });
    const big = harness();
    const parts = [pic({ fieldname: "gallery", originalname: "ok.png" }), pic({ fieldname: "gallery", originalname: "huge.png", size: 2 * 1024 * 1024 + 1 })];
    expect(await refusal(big.gallery.execute({ actor: admin, companyId: C, buildingId: "b-9", pictures: parts }))).toEqual({ code: "PICTURE_TOO_LARGE", status: 400, message: "Each gallery image must be 2MB or smaller (huge.png)" });
    expect([...none.stored, ...anon.stored, ...big.stored]).toEqual([]);
  });

  it("a store refusing the second picture leaves the first recorded and answers 500 naming the picture (no transaction, as Express)", async () => {
    const h = harness({ refuseAt: 2 });
    const parts = [pic({ fieldname: "gallery", originalname: "a.png" }), pic({ fieldname: "gallery", originalname: "b.png" })];
    expect(await refusal(h.gallery.execute({ actor: admin, companyId: C, buildingId: "b-9", pictures: parts }))).toEqual({ code: "PICTURE_NOT_STORED", status: 500, message: "Failed to upload b.png" });
    expect(h.documents.map((d) => d.name)).toEqual(["a.png"]);
  });
});
