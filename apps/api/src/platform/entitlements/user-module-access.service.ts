/**
 * Layer 2: may this user enter this Module? (Plan p.27; ADR-027: "Whether a user may enter a Module
 * is the Company administrator's".) Platform. The Company admin API writes it, and ONLY within what
 * the Company is entitled to: a grant is refused while the Company's Current Use of the Module is
 * none. A revoke is always allowed. It never writes an Entitlement (R7-SW-1, default (a)).
 *
 * With no row (SW-RD-4): the Company's ADMIN users may enter (they are the administrator who decides
 * layer 2, and today every assoc and sales route is ADMIN-only); every other user may not, until an
 * administrator grants it. A row decides either way, so one admin can be kept out of one Module.
 */
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { isSwitchedCapability, type SwitchedCapability } from "./catalogue";
import { companyCurrentUse } from "./entitlement.service";

type Db = Prisma.TransactionClient;

export class ModuleAccessRuleError extends Error {
  constructor(
    readonly code: "UNKNOWN_CAPABILITY" | "MODULE_DISABLED" | "USER_NOT_FOUND" | "USER_NOT_STAFF" | "BAD_INPUT" | "REASON_REQUIRED",
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
    this.name = "ModuleAccessRuleError";
  }
}

/** The roles layer 2 can be granted to: the Company's staff logins. */
const GRANTABLE_ROLES = ["ADMIN", "MANAGER"];

export async function userMayEnter(
  user: { id: string; role: string; companyId?: string | null },
  capability: SwitchedCapability,
  db: Db = prisma as unknown as Db,
): Promise<boolean> {
  if (!user.companyId) return false;
  const row = await db.userModuleAccess.findFirst({ where: { userId: user.id, capability, companyId: user.companyId }, select: { granted: true } });
  if (row) return row.granted;
  return user.role === "ADMIN";
}

export async function setUserModuleAccess(
  input: { companyId: string; userId: string; capability: unknown; granted: unknown; reason?: unknown; actor: { userId: string } },
  db: Db = prisma as unknown as Db,
) {
  if (!isSwitchedCapability(input.capability)) throw new ModuleAccessRuleError("UNKNOWN_CAPABILITY", `Unknown or unswitched capability: ${String(input.capability)}`);
  if (typeof input.granted !== "boolean") throw new ModuleAccessRuleError("BAD_INPUT", "granted must be true or false");
  const capability = input.capability;
  const user = await db.user.findFirst({ where: { id: input.userId, companyId: input.companyId, isDeleted: false }, select: { id: true, role: true } });
  if (!user) throw new ModuleAccessRuleError("USER_NOT_FOUND", "User not found", 404);
  if (!GRANTABLE_ROLES.includes(user.role)) throw new ModuleAccessRuleError("USER_NOT_STAFF", "Module access is granted to staff logins only (administrators and managers).");
  if (input.granted) {
    const use = await companyCurrentUse(input.companyId, capability, new Date(), db);
    if (use.use === "none") {
      throw new ModuleAccessRuleError("MODULE_DISABLED", "Your company is not entitled to this module, so its access cannot be granted. Contact Sukaan to add it.", 403);
    }
  }
  /*
   * A GRANT SAYS WHY, LIKE THE SWITCH ABOVE IT (the owner, PLATFORM.md section 4, measured
   * 16 November 2026).
   *
   *   "A switch that turns off a third of someone's product and records 'no reason' is not an
   *    audit."
   *
   * He wrote that about the module switch, and the module switch was innocent: every Entitlement
   * change has demanded a reason since ADR-043. The rows reading "no reason" on that screen are
   * THESE rows - the per-user grant - where the reason was optional and the screen sent none.
   * Taking a staff login's access to a whole business line away is the same kind of act, so it
   * answers the same question.
   *
   * Forward-only: rows already written keep their null, and nothing is migrated.
   */
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!reason) throw new ModuleAccessRuleError("REASON_REQUIRED", "Give a reason for changing this person's module access");
  const granted: boolean = input.granted;
  const write = async () => {
    const existing = await db.userModuleAccess.findFirst({ where: { userId: user.id, capability }, select: { id: true, granted: true } });
    const row = existing
      ? await db.userModuleAccess.update({ where: { id: existing.id }, data: { granted, changedByUserId: input.actor.userId, reason } })
      : await db.userModuleAccess.create({ data: { companyId: input.companyId, userId: user.id, capability, granted, changedByUserId: input.actor.userId, reason } });
    return { before: existing ? existing.granted : null, row };
  };
  try {
    return await write();
  } catch (e) {
    // Two changes for one login and Module at the same moment: one row is made, and the unique (user, Module) index
    // refuses the second create. The second is then a change of that row, as if it had come a moment later.
    if ((e as { code?: unknown })?.code !== "P2002" || db !== (prisma as unknown as Db)) throw e;
    return write();
  }
}

/** The Company's staff and whether each may enter each switched Module (explicit row or the default). */
export async function listCompanyModuleAccess(companyId: string, db: Db = prisma as unknown as Db) {
  const [users, rows] = await Promise.all([
    db.user.findMany({ where: { companyId, isDeleted: false, role: { in: GRANTABLE_ROLES as never } }, select: { id: true, name: true, email: true, role: true }, orderBy: { name: "asc" } }),
    db.userModuleAccess.findMany({ where: { companyId } }),
  ]);
  return users.map((u) => {
    const access: Record<string, { granted: boolean; explicit: boolean }> = {};
    for (const cap of ["assoc", "sales"] as const) {
      const row = rows.find((r) => r.userId === u.id && r.capability === cap);
      access[cap] = row ? { granted: row.granted, explicit: true } : { granted: u.role === "ADMIN", explicit: false };
    }
    return { ...u, access };
  });
}
