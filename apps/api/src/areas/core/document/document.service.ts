/**
 * Core Document service (ADR-014): a Document is the file and its metadata, linked to core things
 * only (Company, Building, Unit). Modules attach Documents through their own link rows (sales'
 * TitleEvidence, for example). The file itself is stored by `uploadFile` in src/lib/digitalocean-spaces.ts,
 * as every existing upload does; this records the row the same way the Unit upload handlers do.
 *
 * Core: imports nothing from a module.
 */
import type { Prisma } from "@prisma/client";

type Db = Prisma.TransactionClient;

export type RecordDocumentInput = {
  companyId: string;
  uploadedById: string;
  name: string;
  fileName: string;
  /** The document's kind, as the upload handlers write it (UNIT_COVER, TITLE_EVIDENCE, ...). */
  type: string;
  url: string;
  fileSize: number;
  fileType: string;
  description?: string | null;
  status?: string;
  buildingId?: string | null;
  unitId?: string | null;
};

export async function recordDocument(db: Db, input: RecordDocumentInput) {
  return db.document.create({
    data: {
      name: input.name,
      fileName: input.fileName,
      description: input.description ?? null,
      type: input.type,
      url: input.url,
      fileSize: input.fileSize,
      fileType: input.fileType,
      status: input.status ?? "APPROVED",
      isRequired: false,
      uploadedById: input.uploadedById,
      companyId: input.companyId,
      buildingId: input.buildingId ?? null,
      unitId: input.unitId ?? null,
    },
    select: { id: true, name: true, fileName: true, type: true, url: true, fileSize: true, fileType: true, uploadedAt: true },
  });
}

/** A Document of the Company that is not deleted, or null. */
export async function findCompanyDocument(db: Db, args: { companyId: string; documentId: string }) {
  return db.document.findFirst({
    where: { id: args.documentId, companyId: args.companyId, isDeleted: false },
    select: { id: true, name: true, type: true, url: true, unitId: true },
  });
}
