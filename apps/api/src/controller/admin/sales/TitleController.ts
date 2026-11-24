/**
 * Title evidence chain and double-sale holds, over HTTP (Brief 8 section H). Mounted under
 * /admin/sales/title behind the sales module switch (src/routes/admin/sales/Title.Routes.ts).
 * Handlers follow the existing pattern (OwnershipController): company from the login, zod at the
 * edge, `{ success, data }` / `{ success: false, error }`. The work is in src/areas/sales/**.
 */
import type { Request as ExpressRequest, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { AppError } from "@/utils/errors";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { uploadFile } from "@/lib/digitalocean-spaces";
import { findPersonIdByLogin } from "@/areas/core/person.service";
import { BuildingNotFoundError } from "@/areas/core/building-role.service";
import { addEvidenceForBuilding, createTitleChainsForBuilding } from "@/areas/sales/building-title-chain.service";
import { recordDocument } from "@/areas/core/document/document.service";
// ----- brief 9 AC -----
import { assertCompanyDocumentPrivate, DOCUMENT_PRIVATE, DocumentNotPrivate } from "@/areas/core/document/document.service";
// ----- end brief 9 AC -----
import {
  addTitleEvidence,
  addTitleLink,
  companySelfOwner,
  createTitleChain,
  isCompanySelfRef,
  loadTitleChainView,
  titleChainCompleteness,
  updateTitleChainLocation,
} from "@/areas/sales/title/title-chain.service";
import { COMPLETENESS_WEIGHTS } from "@/areas/sales/title/title-completeness";
import { MATCH_THRESHOLDS } from "@/areas/sales/title/title-match-rules";
import { assertNoDoubleSale, DoubleSaleBlocked, findDoubleSaleHits, renderHoldText, resolveDoubleSaleHold } from "@/areas/sales/double-sale";
import { salesRecordScope } from "@/areas/sales/record-scope"; // brief 9 SA: layer 4
import { AccessRefused, accessRefusalBody } from "@/areas/platform/access/access-refusal"; // brief 9 integration: layer 4
import {
  buildingTitleChainSchema,
  buildingTitleEvidenceSchema,
  holdListSchema,
  holdResolveSchema,
  titleChainCreateSchema,
  titleChainUpdateSchema,
  titleEvidenceCreateSchema,
  titleLinkCreateSchema,
} from "@/validation/admin/sales/TitleValidation";

interface Request extends ExpressRequest {
  user?: { id: string; email: string; role: string; companyId?: string; name?: string; buildingIds?: string[] };
  file?: Express.Multer.File;
}

type Db = Parameters<typeof createTitleChain>[0];
const db = prisma as unknown as Db;

function fail(res: Response, error: unknown, what: string) {
  // brief 16 SA: the building-level calls name a Building.
  if (error instanceof BuildingNotFoundError) return res.status(404).json({ success: false, error: error.message, code: "BUILDING_NOT_FOUND" });
  if (error instanceof DoubleSaleBlocked) {
    return res.status(409).json({ success: false, code: error.code, error: error.message, data: { hold: error.hold, holds: error.holds } });
  }
  // ----- brief 9 AC -----
  if (error instanceof DocumentNotPrivate) return res.status(error.statusCode).json({ success: false, code: error.code, error: error.message });
  // ----- end brief 9 AC -----
  // brief 9 integration: layer 4 is SW's refusal (RECORD_NOT_IN_SCOPE, 404), answered in SW's one shape.
  if (error instanceof AccessRefused) return res.status(error.statusCode).json(accessRefusalBody(error));
  // brief 9 SA: a refusal with a stable code (layer 4, self-clearance) carries it.
  if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, error: error.message, ...((error as { code?: unknown }).code ? { code: (error as { code?: unknown }).code } : {}) });
  logger.error(`Error: ${what}:`, error);
  return res.status(500).json({ success: false, error: `Failed to ${what}` });
}

const actor = async (req: Request) => {
  const userId = req.user?.id ?? null;
  return { userId, personId: userId ? await findPersonIdByLogin(db, userId) : null };
};

/** Multipart bodies carry nested objects as JSON strings. */
function body(req: Request): Record<string, unknown> {
  const b = { ...(req.body ?? {}) } as Record<string, unknown>;
  for (const k of ["person", "owner", "address"]) {
    if (typeof b[k] === "string" && (b[k] as string).trim().startsWith("{")) {
      try {
        b[k] = JSON.parse(b[k] as string);
      } catch {
        /* left as is: zod reports it */
      }
    }
  }
  return b;
}

async function chainResponse(companyId: string, where: { titleChainId?: string; unitId?: string }) {
  const view = await loadTitleChainView(db, { companyId, ...where });
  return view ? { ...view, completeness: titleChainCompleteness(view) } : null;
}

/** POST /sales/title/units/:unitId/chain */
export const createChainForUnit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = titleChainCreateSchema.safeParse(body(req));
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const who = await actor(req);
    const chain = await prisma.$transaction((tx) =>
      createTitleChain(tx as unknown as Db, { companyId, unitId: req.params.unitId, ...parsed.data, byUserId: who.userId, byPersonId: who.personId, scope: salesRecordScope(req.user, companyId) }),
    );
    return res.status(201).json({ success: true, data: await chainResponse(companyId, { titleChainId: chain.id }) });
  } catch (error) {
    return fail(res, error, "create the title chain");
  }
};

/** GET /sales/title/units/:unitId/chain */
export const getChainForUnit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await chainResponse(companyId, { unitId: req.params.unitId });
    if (!data) return res.status(404).json({ success: false, error: "This Unit has no title chain", data: { completeness: titleChainCompleteness(null) } });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "load the title chain");
  }
};

/** GET /sales/title/chains/:chainId */
export const getChain = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const data = await chainResponse(companyId, { titleChainId: req.params.chainId });
    if (!data) return res.status(404).json({ success: false, error: "Title chain not found" });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "load the title chain");
  }
};

/** PATCH /sales/title/chains/:chainId */
export const updateChain = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = titleChainUpdateSchema.safeParse(body(req));
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const who = await actor(req);
    await prisma.$transaction((tx) =>
      updateTitleChainLocation(tx as unknown as Db, { companyId, titleChainId: req.params.chainId, ...parsed.data, byUserId: who.userId, byPersonId: who.personId, scope: salesRecordScope(req.user, companyId) }),
    );
    return res.status(200).json({ success: true, data: await chainResponse(companyId, { titleChainId: req.params.chainId }) });
  } catch (error) {
    return fail(res, error, "update the title chain");
  }
};

/** POST /sales/title/chains/:chainId/links */
export const addLink = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = titleLinkCreateSchema.safeParse(body(req));
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const who = await actor(req);
    // brief 16 P3-A: the Company's own Person is recorded on first need BEFORE the transaction, so two
    // requests at once meet on a plain duplicate key (and the loser reads the winner's row) rather
    // than on a write conflict that would fail one of them. Inside the transaction it is then a read.
    if (isCompanySelfRef(parsed.data.owner)) await companySelfOwner(db, companyId);
    const link = await prisma.$transaction((tx) =>
      addTitleLink(tx as unknown as Db, { companyId, titleChainId: req.params.chainId, ...parsed.data, byUserId: who.userId, byPersonId: who.personId, scope: salesRecordScope(req.user, companyId) }),
    );
    return res.status(201).json({ success: true, data: link });
  } catch (error) {
    return fail(res, error, "add the owner to the title chain");
  }
};

/**
 * POST /sales/title/chains/:chainId/evidence. JSON with an existing `documentId`, or multipart with
 * the file in `file`: the file goes to Spaces through `uploadFile`, and its core Document row is
 * recorded through the core Document service, linked to the chain's Unit.
 */
export const addEvidence = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = titleEvidenceCreateSchema.safeParse(body(req));
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const who = await actor(req);
    if (req.file && !who.userId) return res.status(401).json({ success: false, error: "Authenticated user is required to upload evidence" });
    const chain = await prisma.titleChain.findFirst({ where: { id: req.params.chainId, companyId }, select: { id: true, unitId: true } });
    if (!chain) return res.status(404).json({ success: false, error: "Title chain not found" });

    // ----- brief 9 AC -----
    // An existing Document offered as evidence must already be private (refused, not re-ACLed:
    // see assertCompanyDocumentPrivate). A Document not in the Company falls through to the
    // service's own 404, unchanged.
    if (parsed.data.documentId && !req.file) {
      await assertCompanyDocumentPrivate(db, { companyId, documentId: parsed.data.documentId, purpose: "title evidence" });
    }
    // ----- end brief 9 AC -----

    let upload: { url: string; file: Express.Multer.File; /* brief 9 AC */ private: boolean } | null = null;
    if (req.file) {
      const isIdentity = parsed.data.kind === "WITNESS" || parsed.data.kind === "IDENTITY_DOCUMENT";
      // ----- brief 9 AC -----
      // R6-H-6 / ADR-047(b): title evidence is stored private, with no filename in its key or
      // object metadata, and served only through a signed URL made at read time.
      const result = await uploadFile(req.file, companyId, isIdentity ? "IDENTITY_CARD" : "OTHER", {
        name: req.file.originalname,
        description: `Title evidence (${parsed.data.kind})`,
        uploadedBy: who.userId!,
        context: "unit",
        companyId,
        visibility: "private",
      });
      // ----- end brief 9 AC -----
      if (!result.success || !result.document) return res.status(400).json({ success: false, error: result.error || "Failed to upload the evidence document" });
      upload = { url: result.document.fileUrl, file: req.file, /* brief 9 AC */ private: result.document.visibility === "private" };
    }

    const evidence = await prisma.$transaction(async (tx) => {
      let documentId = parsed.data.documentId ?? null;
      if (upload) {
        const doc = await recordDocument(tx as unknown as Db, {
          companyId,
          uploadedById: who.userId!,
          name: upload.file.originalname,
          fileName: upload.file.originalname,
          description: `Title evidence (${parsed.data.kind})`,
          type: `TITLE_${parsed.data.kind}`,
          url: upload.url,
          fileSize: upload.file.size,
          fileType: upload.file.mimetype,
          unitId: chain.unitId,
          // ----- brief 9 AC -----
          // From the upload's own result: recordDocument refuses a TITLE_* row that is not private.
          visibility: upload.private ? DOCUMENT_PRIVATE : null,
          // ----- end brief 9 AC -----
        });
        documentId = doc.id;
      }
      return addTitleEvidence(tx as unknown as Db, {
        companyId,
        titleChainId: chain.id,
        ...parsed.data,
        documentId,
        byUserId: who.userId,
        byPersonId: who.personId,
      });
    });
    return res.status(201).json({ success: true, data: evidence });
  } catch (error) {
    return fail(res, error, "add the title evidence");
  }
};

/** GET /sales/title/chains/:chainId/completeness: the score, every check, and what is missing. */
export const getCompleteness = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const view = await loadTitleChainView(db, { companyId, titleChainId: req.params.chainId });
    if (!view) return res.status(404).json({ success: false, error: "Title chain not found" });
    return res.status(200).json({ success: true, data: { titleChainId: view.chain.id, unitId: view.chain.unitId, ...titleChainCompleteness(view) } });
  } catch (error) {
    return fail(res, error, "score the title chain");
  }
};

/** GET /sales/title/rules: the weights and thresholds in force, so a screen can show them. */
export const getRules = async (_req: Request, res: Response) =>
  res.status(200).json({ success: true, data: { completenessWeights: COMPLETENESS_WEIGHTS, matchThresholds: MATCH_THRESHOLDS } });

/** GET /sales/title/deals/:dealId/double-sale: what a close would match, without raising a hold. */
export const previewDoubleSale = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const check = await findDoubleSaleHits(db, { companyId, dealId: req.params.dealId });
    const holds = await prisma.doubleSaleHold.findMany({ where: { companyId, dealId: req.params.dealId }, orderBy: { raisedAt: "asc" } });
    return res.status(200).json({ success: true, data: { matches: check.matches, record: check.record, holds, wouldBlock: check.matches.length > 0 || holds.some((h) => h.status === "OPEN" || h.resolution === "UPHELD") } });
  } catch (error) {
    return fail(res, error, "check the deal for a double sale");
  }
};

/** POST /sales/title/deals/:dealId/double-sale: the closing check itself. 200 when clear, 409 with the hold when not. */
export const checkDoubleSale = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const who = await actor(req);
    const clear = await assertNoDoubleSale(db, { companyId, dealId: req.params.dealId }, { byUserId: who.userId, byPersonId: who.personId });
    return res.status(200).json({ success: true, data: clear });
  } catch (error) {
    return fail(res, error, "check the deal for a double sale");
  }
};

/** GET /sales/title/holds?status=OPEN&unitId=&dealId= */
export const listHolds = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = holdListSchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const rows = await prisma.doubleSaleHold.findMany({ where: { companyId, ...parsed.data }, orderBy: { raisedAt: "desc" } });
    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    return fail(res, error, "list the holds");
  }
};

/** GET /sales/title/holds/:holdId */
export const getHold = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const hold = await prisma.doubleSaleHold.findFirst({ where: { id: req.params.holdId, companyId } });
    if (!hold) return res.status(404).json({ success: false, error: "Hold not found" });
    return res.status(200).json({ success: true, data: hold });
  } catch (error) {
    return fail(res, error, "load the hold");
  }
};

/** GET /sales/title/holds/:holdId/print: plain text to print; ?format=json gives { text, record }. */
export const printHold = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const hold = await prisma.doubleSaleHold.findFirst({ where: { id: req.params.holdId, companyId } });
    if (!hold) return res.status(404).json({ success: false, error: "Hold not found" });
    const text = renderHoldText(hold);
    if (req.query.format === "json") return res.status(200).json({ success: true, data: { text, record: hold.record } });
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", `inline; filename="double-sale-hold-${hold.id}.txt"`);
    return res.status(200).send(text);
  } catch (error) {
    return fail(res, error, "print the hold");
  }
};

/** POST /sales/title/holds/:holdId/resolve: { outcome: CLEARED | UPHELD, note, resolvedOn } */
export const resolveHold = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = holdResolveSchema.safeParse(body(req));
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const who = await actor(req);
    if (!who.userId) return res.status(401).json({ success: false, error: "A resolution must be made by a signed-in user" });
    const hold = await prisma.$transaction((tx) =>
      resolveDoubleSaleHold(tx as unknown as Db, {
        companyId,
        holdId: req.params.holdId,
        outcome: parsed.data.outcome,
        note: parsed.data.note,
        resolvedOn: parsed.data.resolvedOn,
        // Brief 9 SA (review A3 H-6): the resolver is the signed-in user; their Person is found
        // from their own login by the service, never taken from the body.
        resolvedByUserId: who.userId!,
        scope: salesRecordScope(req.user, companyId),
      }),
    );
    return res.status(200).json({ success: true, data: hold });
  } catch (error) {
    return fail(res, error, "resolve the hold");
  }
};

// ----- brief 16 SA: the building-level title chain (contract 3.1, ruling D3) -----
// One transaction over every Unit of the Building, through the same service functions as the
// per-unit calls above. No audit row: like those calls, what happened is written to each Unit's history.
const BULK_TX = { maxWait: 10_000, timeout: 60_000 };

/** POST /sales/buildings/:buildingId/title-chain: the chain and its owners, written to each Unit that has no chain. */
export const createBuildingTitleChains = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = buildingTitleChainSchema.safeParse(body(req));
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const { links, ...chain } = parsed.data;
    const who = await actor(req);
    // brief 16 P3-A: as in addLink, the Company's own Person is recorded before the transaction.
    if ((links ?? []).some((l) => isCompanySelfRef(l.owner))) await companySelfOwner(db, companyId);
    const data = await prisma.$transaction(
      (tx) =>
        createTitleChainsForBuilding(tx as unknown as Db, {
          companyId,
          buildingId: req.params.buildingId,
          chain,
          links: links ?? [],
          byUserId: who.userId,
          byPersonId: who.personId,
          scope: salesRecordScope(req.user, companyId),
        }),
      BULK_TX,
    );
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "write the building's title chain");
  }
};

/** POST /sales/buildings/:buildingId/title-chain/evidence: one existing private document, on each chain that lacks it. */
export const addBuildingTitleEvidence = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = buildingTitleEvidenceSchema.safeParse(body(req));
    if (!parsed.success) return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    const who = await actor(req);
    const data = await prisma.$transaction(
      (tx) =>
        addEvidenceForBuilding(tx as unknown as Db, {
          companyId,
          buildingId: req.params.buildingId,
          evidence: parsed.data,
          byUserId: who.userId,
          byPersonId: who.personId,
          scope: salesRecordScope(req.user, companyId),
        }),
      BULK_TX,
    );
    return res.status(201).json({ success: true, data });
  } catch (error) {
    return fail(res, error, "add the title evidence to the building's chains");
  }
};
