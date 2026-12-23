/**
 * Title evidence chain and double-sale holds, over HTTP (Brief 8 section H). Mounted under
 * /admin/sales/title behind the sales module switch (src/routes/admin/sales/Title.Routes.ts).
 * Handlers follow the existing pattern (OwnershipController): company from the login, zod at the
 * edge, `{ success, data }` / `{ success: false, error }`. The work is in src/business/sales/**.
 */
import type { Request as ExpressRequest, Response } from "express";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { AppError } from "@/utils/errors";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { findPersonIdByLogin } from "@/business/core/person.service";
import { BuildingNotFoundError } from "@/business/core/building-role.service";
// ----- brief 9 AC -----
import { DocumentNotPrivate } from "@/business/core/document/document.service";
// ----- end brief 9 AC -----
import type { createTitleChain } from "@/business/sales/title/title-chain.service";
import { assertNoDoubleSale, DoubleSaleBlocked, findDoubleSaleHits, renderHoldText, resolveDoubleSaleHold } from "@/business/sales/double-sale";
import { salesRecordScope } from "@/business/sales/record-scope"; // brief 9 SA: layer 4
import { AccessRefused, accessRefusalBody } from "@/platform/access/access-refusal"; // brief 9 integration: layer 4
import { holdListSchema, holdResolveSchema } from "@/validation/admin/sales/TitleValidation";

interface Request extends ExpressRequest {
  user?: { id: string; email: string; role: string; companyId?: string; name?: string; buildingIds?: string[] };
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

// #194 (P2-15): the title chain itself - the rules, a Unit's chain, a chain, its completeness, and the chain's create,
// edit, owner and evidence - is NestJS's (src/business/sales/title-chain). The double-sale check and the holds stay here.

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
// #110 (P2-12): POST /sales/buildings/:buildingId/title-chain and .../evidence are NestJS's
// (business/sales/building-door); the per-unit calls above stay here.
