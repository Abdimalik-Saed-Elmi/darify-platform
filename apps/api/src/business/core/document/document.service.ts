/**
 * Core Document service (ADR-014): a Document is the file and its metadata, linked to core things
 * only (Company, Building, Unit). Modules attach Documents through their own link rows (sales'
 * TitleEvidence, for example). The file itself is stored by `uploadFile` in src/lib/digitalocean-spaces.ts,
 * as every existing upload does; this records the row the same way the Unit upload handlers do.
 *
 * Core: imports nothing from a module.
 */
import type { Prisma } from "@prisma/client";
// ----- brief 9 AC -----
import { generateSignedUrl, PRIVATE_URL_TTL_SECONDS } from "@/lib/digitalocean-spaces";
import { AppError } from "@/utils/errors";
import logger from "@/utils/logger";
// ----- end brief 9 AC -----

type Db = Prisma.TransactionClient;

// ----- brief 9 AC -----
/**
 * Brief 9 AC (ADR-047(b) F1, R6-H-6). A Document whose object is stored private carries
 * `visibility: "PRIVATE"`; it is never served by its stored `url`, only by a short-lived signed
 * URL made when it is read (documentReadUrl). Absent or null is the legacy public-read object.
 */
export const DOCUMENT_PRIVATE = "PRIVATE" as const;
export type DocumentVisibility = typeof DOCUMENT_PRIVATE | null;

/** Document types that may only ever be stored private: title evidence (R6-H-6). */
export const PRIVATE_ONLY_TYPE_PREFIXES = ["TITLE_"] as const;
export const mustBePrivate = (type: string) => PRIVATE_ONLY_TYPE_PREFIXES.some((p) => type.startsWith(p));

/** A public Document offered where only a private one may go (title evidence). 422, with a code. */
export class DocumentNotPrivate extends AppError {
  readonly code = "DOCUMENT_NOT_PRIVATE";
  constructor(message: string) {
    super(message, 422);
  }
}
// ----- end brief 9 AC -----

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
  // ----- brief 9 AC -----
  /** "PRIVATE" when the file was uploaded with `visibility: 'private'`. Required for TITLE_* types. */
  visibility?: DocumentVisibility;
  // ----- end brief 9 AC -----
};

export async function recordDocument(db: Db, input: RecordDocumentInput) {
  // ----- brief 9 AC -----
  // Title evidence is third parties' identity documents (R6-H-6): it is never recorded public.
  if (mustBePrivate(input.type) && input.visibility !== DOCUMENT_PRIVATE) {
    throw new DocumentNotPrivate(`A ${input.type} document must be stored private (upload it with visibility 'private')`);
  }
  // ----- end brief 9 AC -----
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
      // ----- brief 9 AC -----
      // Written explicitly (null when public): Prisma on MongoDB does not match a field never written.
      visibility: input.visibility ?? null,
      // ----- end brief 9 AC -----
    },
    select: { id: true, name: true, fileName: true, type: true, url: true, fileSize: true, fileType: true, uploadedAt: true },
  });
}

// ----- brief 9 AC -----
/**
 * Refuse a Document that is not private where only a private one may go. Attaching an existing
 * public Unit document as title evidence would otherwise keep a witness's ID scan public-read
 * (CONTRACT-REVIEW 5.6(b)). Refuses rather than re-ACLs: the Document may already be linked from
 * PM screens, its URL already handed out, and a silent ACL change would break those links without
 * making the copies already sent private. Returns null when the Document is not in the Company.
 */
export async function assertCompanyDocumentPrivate(db: Db, args: { companyId: string; documentId: string; purpose: string }) {
  const doc = await db.document.findFirst({
    where: { id: args.documentId, companyId: args.companyId, isDeleted: false },
    select: { id: true, visibility: true },
  });
  if (!doc) return null;
  if (doc.visibility !== DOCUMENT_PRIVATE) {
    throw new DocumentNotPrivate(
      `This document is stored public-read, so it cannot be used as ${args.purpose}. Upload the file itself as ${args.purpose}: it is then stored private.`,
    );
  }
  return doc;
}

/**
 * The URL to hand a reader. A private Document gets a signed URL valid for `ttlSeconds` (default
 * PRIVATE_URL_TTL_SECONDS), made now; a public one keeps its stored URL. If signing fails the
 * reader gets null, never the stored URL of a private object.
 */
export async function documentReadUrl(doc: { url: string; visibility?: string | null }, ttlSeconds: number = PRIVATE_URL_TTL_SECONDS): Promise<string | null> {
  if (doc.visibility !== DOCUMENT_PRIVATE) return doc.url;
  try {
    return await generateSignedUrl(doc.url, ttlSeconds);
  } catch (error) {
    logger.error("Could not sign a private document URL", error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Sign every private Document's URL in a list read (the title chain, the Unit documents list).
 * `keepVisibility: false` drops the `visibility` field, for responses that must keep their shape.
 */
export async function signDocumentUrls<T extends { url: string; visibility?: string | null }>(docs: T[], opts: { keepVisibility?: boolean } = {}) {
  return Promise.all(
    docs.map(async (d) => {
      const url = await documentReadUrl(d);
      if (opts.keepVisibility === false) {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { visibility, ...rest } = d;
        return { ...rest, url } as Omit<T, "url" | "visibility"> & { url: string | null };
      }
      return { ...d, url } as Omit<T, "url"> & { url: string | null };
    }),
  );
}
// ----- end brief 9 AC -----

/** A Document of the Company that is not deleted, or null. */
export async function findCompanyDocument(db: Db, args: { companyId: string; documentId: string }) {
  return db.document.findFirst({
    where: { id: args.documentId, companyId: args.companyId, isDeleted: false },
    select: { id: true, name: true, type: true, url: true, unitId: true },
  });
}
