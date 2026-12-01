/**
 * HTTP for the Company's Persons (brief 15 B; round 10 R10-B slice 1, step 2), under
 * /api/v1/admin/persons (authenticate, writable Company, ADMIN). Core: imports no Module and no
 * platform code. The shape follows src/areas/platform/entitlements/entitlement.controller.ts: zod
 * for the request's shape here, the rules (permission, R10-B11) in the service.
 */
import type { Request, Response } from "express";
import { z } from "zod";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { RECORD_ID_PATTERN } from "@/utils/record-id";
import { createAuditLog } from "@/lib/audit-log-writer";
import { PersonDirectoryRuleError, readPerson, recordPerson, searchPersons, type DirectoryActor } from "./person-directory.service";

type User = { id: string; role: string; companyId?: string; email?: string; name?: string };
const userOf = (req: Request) => (req as Request & { user?: User }).user;
const actorOf = (u: User): DirectoryActor => ({ userId: u.id, role: u.role, companyId: u.companyId ?? null });

// The id shape of THIS process's database (utils/record-id.ts): MongoDB's ObjectId regex unchanged,
// PostgreSQL's cuid() - the ObjectId regex refused every real row there (M2 m2-tenancy-people).
const objectId = z.string().regex(RECORD_ID_PATTERN, "must be an id");
const optionalText = z.string().trim().max(200).nullable().optional();

const searchQuery = z.object({
  q: z.string().trim().max(100).optional(),
  kind: z.enum(["INDIVIDUAL", "ORGANISATION"]).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

const recordBody = z.object({
  kind: z.enum(["INDIVIDUAL", "ORGANISATION"]).optional(),
  name: z.string().trim().min(1, "Name is required").max(200),
  phone: optionalText,
  email: z.union([z.string().trim().email("Valid email is required"), z.literal(""), z.null()]).optional(),
  title: optionalText,
  gender: optionalText,
  idType: optionalText,
  nationalId: optionalText,
  passportNumber: optionalText,
  nationality: optionalText,
});

function answer(res: Response, err: unknown, what: string) {
  if (err instanceof PersonDirectoryRuleError) {
    return res.status(err.statusCode).json({ success: false, code: err.code, error: err.message });
  }
  logger.error(`Error ${what}:`, err);
  return res.status(500).json({ success: false, error: `Failed ${what}` });
}

/** GET /admin/persons?q=&kind=&limit= */
export async function searchPersonsHandler(req: Request, res: Response) {
  try {
    const user = userOf(req);
    if (!user?.companyId) return res.status(400).json({ success: false, error: "Company ID required" });
    const query = searchQuery.safeParse(req.query);
    if (!query.success) return res.status(400).json({ success: false, error: query.error.flatten().fieldErrors });
    const data = await searchPersons(prisma, { companyId: user.companyId, actor: actorOf(user), q: query.data.q, kind: query.data.kind, limit: query.data.limit });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return answer(res, err, "searching persons");
  }
}

/** GET /admin/persons/:personId */
export async function getPersonHandler(req: Request, res: Response) {
  try {
    const user = userOf(req);
    if (!user?.companyId) return res.status(400).json({ success: false, error: "Company ID required" });
    const personId = objectId.safeParse(req.params.personId);
    if (!personId.success) return res.status(400).json({ success: false, error: "personId must be an id" });
    const data = await readPerson(prisma, { companyId: user.companyId, actor: actorOf(user), personId: personId.data });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return answer(res, err, "reading the person");
  }
}

/** POST /admin/persons: an individual or an organisation, with no login. */
export async function recordPersonHandler(req: Request, res: Response) {
  try {
    const user = userOf(req);
    if (!user?.companyId) return res.status(400).json({ success: false, error: "Company ID required" });
    const body = recordBody.safeParse(req.body);
    if (!body.success) return res.status(400).json({ success: false, error: body.error.flatten().fieldErrors });
    const { kind, ...identity } = body.data;
    const out = await recordPerson(prisma, { companyId: user.companyId, actor: actorOf(user), kind, identity: { ...identity, email: identity.email || null } });
    await createAuditLog({
      action: "CREATE",
      entityType: "PERSON",
      entityId: out.person.id,
      newData: out.person,
      description: `Recorded ${out.person.kind === "ORGANISATION" ? "organisation" : "person"} ${out.person.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      userRole: user.role,
      companyId: user.companyId,
      metadata: { module: "core-persons", possibleDuplicates: out.possibleDuplicates.map((d) => d.id) },
    });
    return res.status(201).json({ success: true, data: out.person, warnings: { possibleDuplicates: out.possibleDuplicates } });
  } catch (err) {
    return answer(res, err, "recording the person");
  }
}
