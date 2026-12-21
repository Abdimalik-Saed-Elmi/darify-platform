/**
 * HTTP for "give this Person an owner login" (brief 15 B; round 10 R10-B slice 1, step 3):
 * POST /api/v1/admin/persons/:personId/owner-login (authenticate, writable Company, ADMIN).
 * The shape follows src/areas/platform/entitlements/entitlement.controller.ts, with the transaction
 * held here as the unit handover's controller holds it (UnitHandoverController.ts).
 */
import type { Request, Response } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { createAuditLog } from "@/lib/audit-log-writer";
import { giveOwnerLogin, OwnerLoginRuleError } from "./owner-login.service";
import { recordIdPattern } from "@/utils/record-id";
import { passwordSchema } from "@/lib/password-rules";

type User = { id: string; role: string; companyId?: string; email?: string; name?: string };
const userOf = (req: Request) => (req as Request & { user?: User }).user;

const objectId = z.string().regex(recordIdPattern(/^[0-9a-f]{24}$/i), "must be an id");

/** The same rules as an owner created on the owners screen (OwnerValidation.ownerCreateSchema). */
const giveBody = z.object({
  email: z.string().trim().email("Valid email is required"),
  password: passwordSchema,
});

const TX = { maxWait: 10_000, timeout: 30_000 };

/** POST /admin/persons/:personId/owner-login */
export async function giveOwnerLoginHandler(req: Request, res: Response) {
  try {
    const user = userOf(req);
    if (!user?.companyId) return res.status(400).json({ success: false, error: "Company ID required" });
    const personId = objectId.safeParse(req.params.personId);
    if (!personId.success) return res.status(400).json({ success: false, error: "personId must be an id" });
    const body = giveBody.safeParse(req.body);
    if (!body.success) return res.status(400).json({ success: false, error: body.error.flatten().fieldErrors });

    const passwordHash = await bcrypt.hash(body.data.password, 10);
    const companyId = user.companyId;
    const input = { companyId, personId: personId.data, email: body.data.email, passwordHash, actor: { userId: user.id, role: user.role, companyId } };
    const out = await prisma.$transaction((tx) => giveOwnerLogin(tx, input), TX);

    await createAuditLog({
      action: "CREATE",
      entityType: "USER",
      entityId: out.user.id,
      newData: { id: out.user.id, name: out.user.name, email: out.user.email, role: out.user.role, companyId, personId: out.personId },
      description: `Gave ${out.personName} an owner login ${out.user.email}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      userRole: user.role,
      companyId,
      metadata: { module: "platform-owner-login", personId: out.personId, replacedDeletedLoginId: out.replacedDeletedLoginId },
    });

    return res.status(201).json({ success: true, data: { ...out.user, personId: out.personId }, message: "Owner login created" });
  } catch (err) {
    if (err instanceof OwnerLoginRuleError) {
      return res.status(err.statusCode).json({ success: false, code: err.code, error: err.message, details: err.details });
    }
    logger.error("Error giving an owner login:", err);
    return res.status(500).json({ success: false, error: "Failed to give the owner login" });
  }
}
