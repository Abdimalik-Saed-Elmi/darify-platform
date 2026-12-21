import { syncOwnerPerson } from "@/areas/pm/person-links";
import { Request as ExpressRequest, Response } from "express";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { UserRole } from "@prisma/client";
import logger from "@/utils/logger";
import { formatMoney } from "@/utils/money";
import { companyCurrency } from "@/services/company-currency";
import { getOwnerBalance } from "@/services/owner-ledger.service";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { assertBuildingInCompany } from "@/utils/building-access";
import { assertUnitInCompany } from "@/utils/unit-access";
import { denyUnlessAdministrator, denyIfManagerBuildingDenied, managerUnitIdsOutsidePm, denyIfManagerOwnerDenied, denyIfManagerOwnerLogin, managerOwnerListWhere, managerOwnershipWhere } from "@/utils/manager-scope";
import {
  createOwnershipRecord,
} from "@/services/ownership-creation.service";
import {
  ownerBootstrapSchema,
  ownerCreateSchema,
  ownerListQuerySchema,
  ownerUpdateSchema,
} from "@/validation/admin/owner/OwnerValidation";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

const ownerListSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  ownerships: {
    where: { isDeleted: false, isActive: true },
    take: 1,
    orderBy: { startDate: "desc" },
    select: {
      unit: {
        select: {
          buildingId: true,
          building: { select: { id: true, name: true } },
        },
      },
    },
  },
  _count: {
    select: {
      ownerships: { where: { isDeleted: false } },
    },
  },
} satisfies Prisma.UserSelect;

/** The list's row. For a manager its Ownerships, first and counted, are those of his Buildings (`managerBuildingIds`). */
function ownerListSelectFor(managerBuildingIds: string[] | undefined) {
  if (!managerBuildingIds) return ownerListSelect;
  const inHisBuildings = { unit: { isDeleted: false, buildingId: { in: managerBuildingIds } } };
  return {
    ...ownerListSelect,
    ownerships: { ...ownerListSelect.ownerships, where: { ...ownerListSelect.ownerships.where, ...inHisBuildings } },
    _count: { select: { ownerships: { where: { isDeleted: false, ...inHisBuildings } } } },
  } satisfies Prisma.UserSelect;
}

/** GET /admin/owners */
export const listOwners = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = ownerListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { search, buildingId, page = 1, limit = 50 } = parsed.data;
    const skip = (page - 1) * limit;

    if (buildingId) {
      const ok = await assertBuildingInCompany(buildingId, companyId);
      if (!ok) {
        return res.status(404).json({
          success: false,
          error: "Building not found",
        });
      }
      if (denyIfManagerBuildingDenied(req, res, buildingId)) return;
    }

    // Brief 17: a manager's Owners list leaves out an owner whose only Units are outside Property
    // Management in the manager's own Buildings (no role in force, in a Building with a Property
    // Management period). An owner with no Unit yet, or with any Unit elsewhere, stays, as before.
    // Empty for an administrator and for Buildings never ticked: the `where` is then today's.
    const outsidePm = await managerUnitIdsOutsidePm(req);
    // A manager's list holds the Owners he reaches: a Unit in his Buildings now, or a new Owner (no Unit, no Owner
    // Ledger entry). The counts and `meta` are of the same list. Nothing for an administrator.
    const managed = managerOwnershipWhere(req);
    const reached = managerOwnerListWhere(req);

    const where: Prisma.UserWhereInput = {
      companyId,
      role: UserRole.PROPERTY_OWNER,
      isDeleted: false,
      ...(buildingId
        ? {
            ownerships: {
              some: {
                isDeleted: false,
                ...(outsidePm.length ? { unitId: { notIn: outsidePm } } : {}),
                unit: { buildingId, isDeleted: false },
              },
            },
          }
        : {}),
      ...(outsidePm.length || reached
        ? {
            AND: [
              ...(outsidePm.length
                ? [
                    {
                      OR: [
                        { ownerships: { none: { isDeleted: false } } },
                        { ownerships: { some: { isDeleted: false, unitId: { notIn: outsidePm } } } },
                      ],
                    },
                  ]
                : []),
              ...(reached ? [reached] : []),
            ],
          }
        : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [owners, totalItems, activeCount, withUnits] = await Promise.all([
      prisma.user.findMany({
        where,
        select: ownerListSelectFor(req.managerScope?.buildingIds),
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.user.count({ where }),
      prisma.user.count({ where: { ...where, isActive: true } }),
      prisma.user.count({
        where: {
          ...where,
          ownerships: { some: managed ?? { isDeleted: false, isActive: true } },
        },
      }),
    ]);

    return res.status(200).json({
      success: true,
      data: owners,
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.max(Math.ceil(totalItems / limit), 1),
      },
      meta: { active: activeCount, withUnits },
    });
  } catch (error) {
    logger.error("Error listing owners:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list owners",
    });
  }
};

/** GET /admin/owners/:ownerId */
export const getOwnerById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { ownerId } = req.params;
    if (!ownerId) {
      return res.status(400).json({ success: false, error: "Owner ID required" });
    }

    const owner = await prisma.user.findFirst({
      where: {
        id: ownerId,
        companyId,
        role: UserRole.PROPERTY_OWNER,
        isDeleted: false,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        ownerships: {
          where: { isDeleted: false, ...(req.managerScope ? { unit: { buildingId: { in: req.managerScope.buildingIds } } } : {}) },
          // #159 (ruled, PR #58's "determinism wins"): startDate alone left ties in the database's own order,
          // which MongoDB and PostgreSQL do not share; the id makes the order total.
          orderBy: [{ startDate: "desc" }, { id: "asc" }],
          include: {
            unit: {
              select: {
                id: true,
                unitNumber: true,
                status: true,
                buildingId: true,
                building: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });

    if (!owner) {
      return res.status(404).json({ success: false, error: "Owner not found" });
    }
    if (await denyIfManagerOwnerDenied(req, res, companyId, ownerId, { orNew: true })) return;

    const { getOwnerBalance } = await import("@/services/owner-ledger.service");
    const balance = await getOwnerBalance(ownerId, companyId);

    return res.status(200).json({
      success: true,
      data: { ...owner, balance },
    });
  } catch (error) {
    logger.error("Error fetching owner:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch owner",
    });
  }
};

/** POST /admin/owners */
export const createOwner = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = ownerCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { name, email, password, phone } = parsed.data;

    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        error: "Email already registered",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        name,
        email,
        password: hashedPassword,
        role: UserRole.PROPERTY_OWNER,
        phone: phone ?? null,
        isActive: true,
        companyId,
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        isActive: true,
        createdAt: true,
        _count: {
          select: {
            ownerships: { where: { isDeleted: false } },
          },
        },
      },
    });
    // Phase 0 step 5: every owner login has a Person (ADR-003); its email is copied once, flagged (ADR-038).
    await syncOwnerPerson(prisma, user.id);

    await createAuditLog({
      action: "CREATE",
      entityType: "USER",
      entityId: user.id,
      newData: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        companyId,
      },
      description: `Created property owner ${user.email}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { module: "admin-owners" },
    });

    return res.status(201).json({
      success: true,
      data: user,
      message: "Owner created successfully",
    });
  } catch (error) {
    logger.error("Error creating owner:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create owner",
    });
  }
};

/** PUT /admin/owners/:ownerId */
export const updateOwner = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { ownerId } = req.params;
    if (!ownerId) {
      return res.status(400).json({ success: false, error: "Owner ID required" });
    }

    const parsed = ownerUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await prisma.user.findFirst({
      where: {
        id: ownerId,
        companyId,
        role: UserRole.PROPERTY_OWNER,
        isDeleted: false,
      },
    });

    if (!existing) {
      return res.status(404).json({ success: false, error: "Owner not found" });
    }
    if (await denyIfManagerOwnerDenied(req, res, companyId, ownerId, { orNew: true })) return;

    const body = parsed.data;
    // The edit form sends isActive every time, so an unchanged one passes.
    if (body.isActive !== undefined && body.isActive !== existing.isActive && denyIfManagerOwnerLogin(req, res, existing.role)) return;

    const updated = await prisma.user.update({
      where: { id: ownerId },
      data: {
        // Phase 0 step 5: name and phone follow to the Person below; email never does (ADR-026).
        ...(body.name !== undefined && { name: body.name }),
        ...(body.phone !== undefined && { phone: body.phone ?? null }),
        ...(body.isActive !== undefined && { isActive: body.isActive }),
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        isActive: true,
        updatedAt: true,
        _count: {
          select: {
            ownerships: { where: { isDeleted: false } },
          },
        },
      },
    });
    await syncOwnerPerson(prisma, ownerId);

    await createAuditLog({
      action: "UPDATE",
      entityType: "USER",
      entityId: ownerId,
      oldData: existing,
      newData: updated,
      description: `Updated property owner ${updated.email}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { module: "admin-owners", updatedFields: Object.keys(body) },
    });

    return res.status(200).json({
      success: true,
      data: updated,
      message: "Owner updated successfully",
    });
  } catch (error) {
    logger.error("Error updating owner:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update owner",
    });
  }
};

/** DELETE /admin/owners/:ownerId — administrators only; soft-delete only when no active ownership rows remain */
export const deleteOwner = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    if (denyUnlessAdministrator(req, res, "Only an admin can delete an owner")) return;

    const { ownerId } = req.params;
    if (!ownerId) {
      return res.status(400).json({ success: false, error: "Owner ID required" });
    }

    const user = await prisma.user.findFirst({
      where: {
        id: ownerId,
        companyId,
        role: UserRole.PROPERTY_OWNER,
        isDeleted: false,
      },
    });

    if (!user) {
      return res.status(404).json({ success: false, error: "Owner not found" });
    }

    const ownershipCount = await prisma.ownership.count({
      where: {
        ownerId,
        companyId,
        isDeleted: false,
      },
    });

    if (ownershipCount > 0) {
      return res.status(400).json({
        success: false,
        error:
          "Cannot delete owner while ownership records exist. Remove or delete ownerships first.",
        data: { activeOwnershipCount: ownershipCount },
      });
    }

    // Money still on the Owner Ledger (owed to the Owner, or by the Owner) keeps the Owner, with or without a Unit.
    const balance = await getOwnerBalance(ownerId, companyId);
    if (Math.round(balance * 100) !== 0) {
      return res.status(400).json({
        success: false,
        error: `Cannot delete an owner whose Owner Ledger balance is ${formatMoney(balance, await companyCurrency(companyId))}. Pay it out or settle it first.`,
        data: { balance },
      });
    }

    await prisma.user.update({
      where: { id: ownerId },
      data: { isDeleted: true },
    });
    // Brief 16 (R10-B4 (a)): "A Person is never deleted by a login deletion." Only the login goes. The
    // sync no longer carries the deleted flag (ensureOwnerPerson), so the Person behind the login stays
    // live (it may be a sale party or a tenant profile's Person) and keeps naming the soft-deleted login,
    // as after a delete on the company users screen: that link is what keeps an owner-occupier's shared
    // Person an owner's Person (person-links isOwnerPerson). This is why brief 15 B's refusal
    // (OWNER_LOGIN_OF_EXISTING_PERSON) is gone: it existed only because this sync deleted the Person.
    await syncOwnerPerson(prisma, ownerId);

    await createAuditLog({
      action: "DELETE",
      entityType: "USER",
      entityId: ownerId,
      oldData: user,
      description: `Deleted property owner ${user.email}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: {
        module: "admin-owners",
        deletedUserName: user.name,
        deletedUserRole: user.role,
      },
    });

    return res.status(200).json({
      success: true,
      message: "Owner deleted successfully",
    });
  } catch (error) {
    logger.error("Error deleting owner:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete owner",
    });
  }
};

/** POST /admin/units/:unitId/owners/bootstrap */
export const bootstrapOwnerForUnit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { unitId } = req.params;
    if (!unitId) {
      return res.status(400).json({ success: false, error: "Unit ID required" });
    }

    const parsed = ownerBootstrapSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const body = parsed.data;

    const unit = await assertUnitInCompany(unitId, companyId);
    if (!unit) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;

    const existingUser = await prisma.user.findUnique({
      where: { email: body.email },
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        error: "Email already registered",
      });
    }

    const hashedPassword = await bcrypt.hash(body.password, 10);

    const result = await prisma.$transaction(async (tx) => {
      const newUser = await tx.user.create({
        data: {
          name: body.name,
          email: body.email,
          password: hashedPassword,
          role: UserRole.PROPERTY_OWNER,
          phone: body.phone ?? null,
          isActive: true,
          companyId,
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          phone: true,
          isActive: true,
          createdAt: true,
        },
      });

      // Phase 0 step 5: every owner login has a Person (ADR-003).
      await syncOwnerPerson(tx, newUser.id);

      const ownership = await createOwnershipRecord(
        {
          unitId,
          companyId,
          ownerId: newUser.id,
          startDate: body.startDate,
          endDate: body.endDate,
          isActive: body.isActive,
        },
        tx
      );

      return { user: newUser, ownership };
    });

    await createAuditLog({
      action: "CREATE",
      entityType: "USER",
      entityId: result.user.id,
      newData: {
        id: result.user.id,
        name: result.user.name,
        email: result.user.email,
        role: result.user.role,
        companyId,
      },
      description: `Bootstrapped property owner ${result.user.email} for unit ${unitId}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { unitId, module: "admin-owners-bootstrap" },
    });

    await createAuditLog({
      action: "CREATE",
      entityType: "OWNERSHIP",
      entityId: result.ownership.id,
      newData: result.ownership,
      description: `Created ownership for unit ${unitId} (bootstrap)`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { unitId, ownerId: result.user.id, bootstrap: true },
    });

    return res.status(201).json({
      success: true,
      data: result,
      message: "Owner and ownership created successfully",
    });
  } catch (error) {
    logger.error("Error bootstrapping owner for unit:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create owner and ownership",
    });
  }
};
