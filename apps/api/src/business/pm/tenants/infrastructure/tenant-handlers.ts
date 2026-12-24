import { Request as ExpressRequest, Response } from "express";
import type { Prisma } from "@prisma/client";
import { FinancialPaymentStatus, InvoiceStatus, LeaseStatus, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { denyIfManagerBuildingDenied, denyIfManagerTenantDenied, pictureWithheldFrom, managerTenantVisibleWhere, tenantDocumentIdsInBuildings, tenantMoneyInBuildings } from "@/utils/manager-scope";
import { assertTenantInCompany } from "@/utils/tenant-access";
import { syncTenantPerson } from "@/business/pm/person-links";
import {
  tenantBulkImportSchema,
  tenantCreateSchema,
  tenantCreateUserSchema,
  tenantListQuerySchema,
  tenantUpdateSchema,
} from "@/validation/admin/tenant/TenantValidation";
import {
  promoteUserToTenantIfNeeded,
  validateUserForTenantProfile,
} from "@/services/lease.service";
import { computeOutstandingBreakdownBulk } from "@/services/report/outstanding.service";
import {
  loadCompanyFileUrlIndex,
  pickSafePhotoUrl,
  redactUnsafeFileUrls,
} from "@/utils/tenant-identity-files";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

/** A stored picture as the reader is given it: a manager is not given the file of a document of another Building. */
async function storedPictureFor(req: Request, companyId: string, tenantIds: string[]) {
  const managedBuildingIds = req.managerScope?.buildingIds;
  if (!managedBuildingIds) return (_tenantId: string, url: string | null) => url;
  const withheld = await pictureWithheldFrom(companyId, tenantIds, managedBuildingIds);
  return (tenantId: string, url: string | null) => (url && withheld(tenantId, url) ? null : url);
}

export const listTenants = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = tenantListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const {
      search,
      buildingId,
      unitId,
      leaseStatus,
      isActive,
      page = 1,
      limit = 50,
    } = parsed.data;
    const skip = (page - 1) * limit;

    // For a manager, the filters and the leases given are of his own Buildings only; for an administrator, of all of them.
    const managedBuildingIds = req.managerScope?.buildingIds;
    const inHisBuildings: Prisma.LeaseWhereInput = managedBuildingIds ? { unit: { buildingId: { in: managedBuildingIds } } } : {};
    const activeLeaseCondition: Prisma.TenantWhereInput = {
      leaseTenants: {
        some: {
          isDeleted: false,
          lease: {
            isDeleted: false,
            status: LeaseStatus.ACTIVE,
            ...inHisBuildings,
          },
        },
      },
    };
    const anyLeaseCondition: Prisma.TenantWhereInput = {
      leaseTenants: {
        some: {
          isDeleted: false,
          lease: { isDeleted: false, ...inHisBuildings },
        },
      },
    };
    const leaseStatusCondition: Prisma.TenantWhereInput | undefined =
      leaseStatus === "active"
        ? activeLeaseCondition
        : leaseStatus === "ended"
          ? { AND: [{ NOT: activeLeaseCondition }, anyLeaseCondition] }
          : leaseStatus === "no_lease"
            ? { NOT: anyLeaseCondition }
            : undefined;

    const andFilters: Prisma.TenantWhereInput[] = [];
    if (unitId) {
      andFilters.push({
        leaseTenants: {
          some: {
            isDeleted: false,
            lease: { unitId, isDeleted: false, ...inHisBuildings },
          },
        },
      });
    }
    if (buildingId) {
      andFilters.push({
        leaseTenants: {
          some: {
            isDeleted: false,
            lease: {
              isDeleted: false,
              unit: { buildingId, isDeleted: false },
            },
          },
        },
      });
    }
    if (leaseStatusCondition) {
      andFilters.push(leaseStatusCondition);
    }

    const where: Prisma.TenantWhereInput = {
      companyId,
      isDeleted: false,
      ...(isActive !== undefined ? { isActive } : {}),
      ...(search
        ? {
            OR: [
              { displayName: { contains: search, mode: "insensitive" } },
              { contactEmail: { contains: search, mode: "insensitive" } },
              { contactPhone: { contains: search, mode: "insensitive" } },
              { nationalId: { contains: search, mode: "insensitive" } },
              { passportNumber: { contains: search, mode: "insensitive" } },
              {
                user: {
                  OR: [
                    { name: { contains: search, mode: "insensitive" } },
                    { email: { contains: search, mode: "insensitive" } },
                  ],
                },
              },
            ],
          }
        : {}),
      ...(andFilters.length ? { AND: andFilters } : {}),
    };
    const managerTenantWhere = managerTenantVisibleWhere(req);
    if (managerTenantWhere) {
      andFilters.push(managerTenantWhere);
      where.AND = andFilters;
    }
    if (buildingId && req.managerScope && !req.managerScope.buildingIds.includes(buildingId)) {
      denyIfManagerBuildingDenied(req, res, buildingId);
      return;
    }

    const [tenants, fileIndex] = await Promise.all([
      prisma.tenant.findMany({
        where,
        skip,
        take: limit,
        orderBy: { updatedAt: "desc" },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              role: true,
              isActive: true,
            },
          },
          leaseTenants: {
            where: {
              isDeleted: false,
              lease: { isDeleted: false, ...inHisBuildings },
            },
            orderBy: { createdAt: "desc" },
            include: {
              lease: {
                select: {
                  id: true,
                  status: true,
                  startDate: true,
                  endDate: true,
                  unit: {
                    select: {
                      unitNumber: true,
                      building: { select: { id: true, name: true } },
                    },
                  },
                },
              },
            },
          },
        },
      }),
      loadCompanyFileUrlIndex(companyId),
    ]);

    // A picture a manager is shown comes from the documents he is given.
    const managedDocumentIds =
      managedBuildingIds && new Set(await tenantDocumentIdsInBuildings(companyId, tenants.map((t) => t.id), managedBuildingIds));

    const storedPicture = await storedPictureFor(req, companyId, tenants.map((t) => t.id));

    const data = tenants.map((tenant) => ({
      ...tenant,
      photoUrl: pickSafePhotoUrl(
        tenant.id,
        storedPicture(tenant.id, tenant.photoUrl),
        (fileIndex.documentsByTenantId.get(tenant.id) ?? []).filter((d) => !managedDocumentIds || managedDocumentIds.has(d.id)),
        fileIndex.owners,
      ),
    }));

    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("Error listing tenants:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list tenants",
    });
  }
};

export const getTenant = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { tenantId } = req.params;
    if (!tenantId) {
      return res.status(400).json({ success: false, error: "Tenant ID required" });
    }

    const tenant = await assertTenantInCompany(tenantId, companyId);
    if (!tenant) {
      return res.status(404).json({ success: false, error: "Tenant not found" });
    }
    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;

    // A manager is given the leases, payments, totals and documents of his own Buildings only; an administrator, all of them.
    const managedBuildingIds = req.managerScope?.buildingIds;
    const managed = managedBuildingIds && (await tenantMoneyInBuildings(companyId, tenantId, managedBuildingIds));
    const managedDocumentIds = managedBuildingIds && (await tenantDocumentIdsInBuildings(companyId, [tenantId], managedBuildingIds));
    const paymentWhere = { companyId, tenantId, isDeleted: false, ...(managed && { id: { in: managed.paymentIds } }) };

    const [leaseTenants, recentPayments, documents, company, fileIndex] = await Promise.all([
      prisma.leaseTenant.findMany({
        where: {
          tenantId,
          isDeleted: false,
          lease: {
            companyId,
            isDeleted: false,
            ...(managedBuildingIds && { unit: { buildingId: { in: managedBuildingIds } } }),
          },
        },
        orderBy: [{ createdAt: "desc" }],
        include: {
          lease: {
            include: {
              unit: {
                select: {
                  id: true,
                  unitNumber: true,
                  floorNumber: true,
                  building: { select: { id: true, name: true } },
                },
              },
            },
          },
        },
      }),
      prisma.financialPayment
        .findMany({
          where: paymentWhere,
          orderBy: { paidAt: "desc" },
          take: 10,
          select: {
            id: true,
            amount: true,
            paidAt: true,
            status: true,
            leaseId: true,
            receiptNumber: true,
            paymentMethod: { select: { name: true } },
          },
        })
        .then((rows) =>
          rows.map(({ paymentMethod, ...p }) => ({
            ...p,
            method: paymentMethod?.name ?? null,
          })),
        ),
      prisma.document.findMany({
        where: { companyId, tenantId, isDeleted: false, ...(managedDocumentIds && { id: { in: managedDocumentIds } }) },
        orderBy: { uploadedAt: "desc" },
        take: 20,
        select: {
          id: true,
          name: true,
          type: true,
          url: true,
          fileType: true,
          uploadedAt: true,
          status: true,
        },
      }),
      prisma.company.findFirst({
        where: { id: companyId, isDeleted: false },
        select: { currency: true },
      }),
      loadCompanyFileUrlIndex(companyId),
    ]);

    const storedPicture = await storedPictureFor(req, companyId, [tenantId]);
    const leaseIds = [...new Set(leaseTenants.map((leaseTenant) => leaseTenant.leaseId))];

    let totalOutstanding = 0;
    let totalPaid = 0;
    let totalInvoiced = 0;
    let amountApplied = 0;
    let rentOutstanding = 0;
    let depositOutstanding = 0;
    let invoiceTotal = 0;
    let invoicePaid = 0;
    let invoiceBalance = 0;
    let invoiceDepositBilled = 0;
    const outstandingByLease = new Map<
      string,
      { rentOutstanding: number; depositOutstanding: number; total: number }
    >();

    const invoiceWhere = {
      companyId,
      tenantId,
      isDeleted: false,
      status: { not: InvoiceStatus.CANCELLED },
      ...(managed && { id: { in: managed.invoiceIds } }),
    };

    if (leaseIds.length > 0) {
      const [breakdownMap, paidAgg, scheduleAgg, invoiceAgg, depositInvoiceAgg] =
        await Promise.all([
          computeOutstandingBreakdownBulk(leaseIds),
          prisma.financialPayment.aggregate({
            where: { ...paymentWhere, status: { not: FinancialPaymentStatus.REFUNDED } },
            _sum: { amount: true },
          }),
          prisma.rentSchedule.aggregate({
            where: {
              companyId,
              isDeleted: false,
              leaseId: { in: leaseIds },
            },
            _sum: {
              expectedAmount: true,
              paidAmount: true,
            },
          }),
          prisma.invoice.aggregate({
            where: invoiceWhere,
            _sum: {
              totalAmount: true,
              paidAmount: true,
              balance: true,
            },
          }),
          prisma.invoice.aggregate({
            where: {
              ...invoiceWhere,
              includesSecurityDeposit: true,
            },
            _sum: {
              securityDepositAmount: true,
            },
          }),
        ]);

      for (const [id, breakdown] of breakdownMap) {
        outstandingByLease.set(id, breakdown);
        rentOutstanding += breakdown.rentOutstanding;
        depositOutstanding += breakdown.depositOutstanding;
      }

      totalOutstanding = roundCurrency(rentOutstanding + depositOutstanding);
      rentOutstanding = roundCurrency(rentOutstanding);
      depositOutstanding = roundCurrency(depositOutstanding);
      totalPaid = roundCurrency(paidAgg._sum.amount ?? 0);
      totalInvoiced = roundCurrency(scheduleAgg._sum.expectedAmount ?? 0);
      amountApplied = roundCurrency(scheduleAgg._sum.paidAmount ?? 0);
      invoiceTotal = roundCurrency(invoiceAgg._sum.totalAmount ?? 0);
      invoicePaid = roundCurrency(invoiceAgg._sum.paidAmount ?? 0);
      invoiceBalance = roundCurrency(invoiceAgg._sum.balance ?? 0);
      invoiceDepositBilled = roundCurrency(
        depositInvoiceAgg._sum.securityDepositAmount ?? 0,
      );
    } else {
      const [invoiceAgg, depositInvoiceAgg] = await Promise.all([
        prisma.invoice.aggregate({
          where: invoiceWhere,
          _sum: {
            totalAmount: true,
            paidAmount: true,
            balance: true,
          },
        }),
        prisma.invoice.aggregate({
          where: {
            ...invoiceWhere,
            includesSecurityDeposit: true,
          },
          _sum: {
            securityDepositAmount: true,
          },
        }),
      ]);
      invoiceTotal = roundCurrency(invoiceAgg._sum.totalAmount ?? 0);
      invoicePaid = roundCurrency(invoiceAgg._sum.paidAmount ?? 0);
      invoiceBalance = roundCurrency(invoiceAgg._sum.balance ?? 0);
      invoiceDepositBilled = roundCurrency(
        depositInvoiceAgg._sum.securityDepositAmount ?? 0,
      );
    }

    const leases = leaseTenants.map((leaseTenant) => {
      const breakdown = outstandingByLease.get(leaseTenant.leaseId);
      return {
        ...leaseTenant.lease,
        outstanding: breakdown?.total ?? 0,
        rentOutstanding: breakdown?.rentOutstanding ?? 0,
        depositOutstanding: breakdown?.depositOutstanding ?? 0,
        leaseTenant: {
          id: leaseTenant.id,
          role: leaseTenant.role,
          startDate: leaseTenant.startDate,
          endDate: leaseTenant.endDate,
          isActive: leaseTenant.isActive,
          createdAt: leaseTenant.createdAt,
        },
      };
    });

    const activeLeases = leases.filter((lease) => lease.status === LeaseStatus.ACTIVE);
    const rentSource = activeLeases.length > 0 ? activeLeases : leases;
    const contractRent = roundCurrency(
      rentSource.reduce((sum, lease) => sum + (lease.rentAmount ?? 0), 0),
    );
    const contractDeposit = roundCurrency(
      rentSource.reduce((sum, lease) => sum + (lease.securityDeposit ?? 0), 0),
    );
    const currency =
      rentSource.find((lease) => lease.currency)?.currency ||
      company?.currency ||
      "USD";

    return res.status(200).json({
      success: true,
      data: {
        ...tenant,
        leases,
        financialSummary: {
          currency,
          rentAmount: contractRent,
          securityDeposit: contractDeposit,
          totalPaid,
          totalOutstanding,
          totalInvoiced,
          amountApplied,
          rentOutstanding,
          depositOutstanding,
          invoiceTotal,
          invoicePaid,
          invoiceBalance,
          invoiceDepositBilled,
          leaseCount: leases.length,
          activeLeaseCount: activeLeases.length,
        },
        recentPayments,
        documents: redactUnsafeFileUrls(documents, tenantId, fileIndex.owners),
        photoUrl: pickSafePhotoUrl(
          tenantId,
          storedPicture(tenantId, tenant.photoUrl),
          documents,
          fileIndex.owners,
        ),
      },
    });
  } catch (error) {
    logger.error("Error fetching tenant:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch tenant",
    });
  }
};

export const createTenant = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = tenantCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const body = parsed.data;
    const linkUserId = body.userId;

    if (linkUserId) {
      await validateUserForTenantProfile(linkUserId, companyId);

      const existingTenant = await prisma.tenant.findFirst({
        where: {
          companyId,
          userId: linkUserId,
          isDeleted: false,
        },
        select: { id: true },
      });
      if (existingTenant) {
        return res.status(400).json({
          success: false,
          error: "This user is already a tenant in your company",
        });
      }

      await promoteUserToTenantIfNeeded(linkUserId, companyId);
    }

    const tenant = await prisma.tenant.create({
      data: {
        companyId,
        ...(linkUserId ? { userId: linkUserId } : {}),
        displayName: body.displayName,
        title: body.title,
        gender: body.gender,
        contactEmail: body.contactEmail,
        contactPhone: body.contactPhone,
        idType: body.idType,
        photoUrl: body.photoUrl,
        emergencyContactName: body.emergencyContactName,
        emergencyContactPhone: body.emergencyContactPhone,
        reference2Name: body.reference2Name,
        reference2Phone: body.reference2Phone,
        occupation: body.occupation,
        employer: body.employer,
        nationalId: body.nationalId,
        passportNumber: body.passportNumber,
        nationality: body.nationality,
        dateOfBirth: body.dateOfBirth ?? undefined,
        notes: body.notes,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            phone: true,
          },
        },
      },
    });

    if (linkUserId) {
      await prisma.user.update({
        where: { id: linkUserId },
        data: { companyId },
      });
    }

    // Phase 0 step 5: the Person is the identity record (ADR-026).
    await syncTenantPerson(prisma, tenant.id);

    await createAuditLog({
      action: "CREATE",
      entityType: "TENANT",
      entityId: tenant.id,
      newData: tenant,
      description: linkUserId
        ? `Created tenant profile linked to user ${linkUserId}`
        : `Created operational tenant record ${tenant.id}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { module: "admin-tenants" },
    });

    return res.status(201).json({
      success: true,
      data: tenant,
      message: "Tenant created successfully",
    });
  } catch (error: unknown) {
    logger.error("Error creating tenant:", error);
    const msg = error instanceof Error ? error.message : "Failed to create tenant";
    if (
      msg.includes("already") ||
      msg.includes("cannot") ||
      msg.includes("not found") ||
      msg.includes("different company")
    ) {
      return res.status(400).json({ success: false, error: msg });
    }
    return res.status(500).json({
      success: false,
      error: "Failed to create tenant",
    });
  }
};

export const importTenantsBulk = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = tenantBulkImportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const result = await prisma.$transaction(async (tx) => {
      let created = 0;
      const errors: Array<{
        index: number;
        displayName?: string;
        error: string;
      }> = [];

      for (const [index, tenantInput] of parsed.data.tenants.entries()) {
        try {
          if (tenantInput.userId) {
            await validateUserForTenantProfile(tenantInput.userId, companyId, tx);

            const existingTenant = await tx.tenant.findFirst({
              where: {
                companyId,
                userId: tenantInput.userId,
                isDeleted: false,
              },
              select: { id: true },
            });

            if (existingTenant) {
              throw new Error("This user is already a tenant in your company");
            }

            await promoteUserToTenantIfNeeded(tenantInput.userId, companyId);
            await tx.user.update({
              where: { id: tenantInput.userId },
              data: { companyId },
            });
          }

          const createdTenant = await tx.tenant.create({
            data: {
              companyId,
              ...(tenantInput.userId ? { userId: tenantInput.userId } : {}),
              displayName: tenantInput.displayName,
              title: tenantInput.title,
              gender: tenantInput.gender,
              contactEmail: tenantInput.contactEmail,
              contactPhone: tenantInput.contactPhone,
              idType: tenantInput.idType,
              photoUrl: tenantInput.photoUrl,
              emergencyContactName: tenantInput.emergencyContactName,
              emergencyContactPhone: tenantInput.emergencyContactPhone,
              reference2Name: tenantInput.reference2Name,
              reference2Phone: tenantInput.reference2Phone,
              occupation: tenantInput.occupation,
              employer: tenantInput.employer,
              nationalId: tenantInput.nationalId,
              passportNumber: tenantInput.passportNumber,
              nationality: tenantInput.nationality,
              dateOfBirth: tenantInput.dateOfBirth ?? undefined,
              notes: tenantInput.notes,
            },
            select: { id: true },
          });
          // Phase 0 step 5: the Person is the identity record (ADR-026).
          await syncTenantPerson(tx, createdTenant.id);

          created += 1;
        } catch (error: unknown) {
          errors.push({
            index,
            displayName: tenantInput.displayName ?? undefined,
            error:
              error instanceof Error ? error.message : "Failed to import tenant",
          });
        }
      }

      return {
        created,
        failed: errors.length,
        errors,
      };
    });

    await createAuditLog({
      action: "BULK_IMPORT",
      entityType: "TENANT",
      companyId,
      description: `Bulk imported tenants: ${result.created} created, ${result.failed} failed`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      metadata: { module: "admin-tenants", ...result },
    });

    return res.status(200).json({
      success: true,
      data: result,
      message: "Tenant bulk import processed",
    });
  } catch (error) {
    logger.error("Error importing tenants in bulk:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to import tenants in bulk",
    });
  }
};

const roundCurrency = (value: number) => Math.round(value * 100) / 100;

export const updateTenant = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { tenantId } = req.params;
    if (!tenantId) {
      return res.status(400).json({ success: false, error: "Tenant ID required" });
    }

    const parsed = tenantUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await assertTenantInCompany(tenantId, companyId);
    if (!existing) {
      return res.status(404).json({ success: false, error: "Tenant not found" });
    }
    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;

    const body = parsed.data;

    if (body.userId !== undefined) {
      if (existing.userId) {
        if (body.userId && body.userId !== existing.userId) {
          return res.status(400).json({
            success: false,
            error: "Tenant is already linked to a user account",
          });
        }
      } else if (body.userId) {
        await validateUserForTenantProfile(body.userId, companyId);

        const taken = await prisma.tenant.findFirst({
          where: {
            companyId,
            userId: body.userId,
            isDeleted: false,
            NOT: { id: tenantId },
          },
          select: { id: true },
        });
        if (taken) {
          return res.status(400).json({
            success: false,
            error: "This user is already linked to another tenant in your company",
          });
        }

        await promoteUserToTenantIfNeeded(body.userId, companyId);
        await prisma.user.update({
          where: { id: body.userId },
          data: { companyId },
        });
      }
    }

    const updated = await prisma.tenant.update({
      where: { id: tenantId },
      data: {
        ...(body.userId && !existing.userId ? { userId: body.userId } : {}),
        ...(body.displayName !== undefined && { displayName: body.displayName }),
        ...(body.title !== undefined && { title: body.title }),
        ...(body.gender !== undefined && { gender: body.gender }),
        ...(body.contactEmail !== undefined && {
          contactEmail: body.contactEmail,
        }),
        ...(body.contactPhone !== undefined && {
          contactPhone: body.contactPhone,
        }),
        ...(body.idType !== undefined && { idType: body.idType }),
        ...(body.photoUrl !== undefined && { photoUrl: body.photoUrl }),
        ...(body.emergencyContactName !== undefined && {
          emergencyContactName: body.emergencyContactName,
        }),
        ...(body.emergencyContactPhone !== undefined && {
          emergencyContactPhone: body.emergencyContactPhone,
        }),
        ...(body.reference2Name !== undefined && {
          reference2Name: body.reference2Name,
        }),
        ...(body.reference2Phone !== undefined && {
          reference2Phone: body.reference2Phone,
        }),
        ...(body.occupation !== undefined && { occupation: body.occupation }),
        ...(body.employer !== undefined && { employer: body.employer }),
        ...(body.nationalId !== undefined && { nationalId: body.nationalId }),
        ...(body.passportNumber !== undefined && {
          passportNumber: body.passportNumber,
        }),
        ...(body.nationality !== undefined && {
          nationality: body.nationality,
        }),
        ...(body.dateOfBirth !== undefined && { dateOfBirth: body.dateOfBirth }),
        ...(body.notes !== undefined && { notes: body.notes }),
        ...(body.isActive !== undefined && { isActive: body.isActive }),
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            phone: true,
          },
        },
      },
    });

    // Phase 0 step 5: the Person is the identity record (ADR-026).
    await syncTenantPerson(prisma, tenantId);

    await createAuditLog({
      action: "UPDATE",
      entityType: "TENANT",
      entityId: tenantId,
      oldData: existing,
      newData: updated,
      companyId,
      metadata: { module: "admin-tenants" },
    });

    const storedPicture = await storedPictureFor(req, companyId, [tenantId]);
    return res.status(200).json({
      success: true,
      data: { ...updated, photoUrl: storedPicture(tenantId, updated.photoUrl) },
      message: "Tenant updated successfully",
    });
  } catch (error) {
    logger.error("Error updating tenant:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update tenant",
    });
  }
};

export const createTenantUser = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { tenantId } = req.params;
    if (!tenantId) {
      return res.status(400).json({ success: false, error: "Tenant ID required" });
    }

    const parsed = tenantCreateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await assertTenantInCompany(tenantId, companyId);
    if (!existing) {
      return res.status(404).json({ success: false, error: "Tenant not found" });
    }
    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;

    if (existing.userId) {
      return res.status(400).json({
        success: false,
        error: "This tenant already has a portal user account",
      });
    }

    const body = parsed.data;
    const email = body.email.toLowerCase();

    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        error: "Email already registered",
      });
    }

    const hashedPassword = await bcrypt.hash(body.password, 10);

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: body.name,
          email,
          password: hashedPassword,
          role: UserRole.TENANT,
          phone: body.phone ?? null,
          isActive: true,
          companyId,
          utilityCompanyId: null,
        },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          isActive: true,
        },
      });

      await tx.tenant.update({
        where: { id: tenantId },
        data: { userId: user.id },
        select: { id: true },
      });
      // Phase 0 step 5: a login with exactly one profile belongs to its Person (ADR-024).
      await syncTenantPerson(tx, tenantId);
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              role: true,
              isActive: true,
            },
          },
        },
      });

      return { user, tenant };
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
        tenantId,
      },
      description: `Created tenant portal user for tenant ${tenantId}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { tenantId, module: "admin-tenants" },
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "TENANT",
      entityId: tenantId,
      oldData: { userId: null },
      newData: { userId: result.user.id },
      description: `Linked portal user ${result.user.id} to tenant ${tenantId}`,
      companyId,
      metadata: { module: "admin-tenants" },
    });

    const storedPicture = await storedPictureFor(req, companyId, [tenantId]);
    return res.status(201).json({
      success: true,
      data: {
        user: result.user,
        tenant: { ...result.tenant, photoUrl: storedPicture(tenantId, result.tenant.photoUrl) },
      },
      message: "Tenant portal user created successfully",
    });
  } catch (error) {
    logger.error("Error creating tenant portal user:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create tenant portal user",
    });
  }
};

export const deleteTenant = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { tenantId } = req.params;
    if (!tenantId) {
      return res.status(400).json({ success: false, error: "Tenant ID required" });
    }

    const existing = await assertTenantInCompany(tenantId, companyId);
    if (!existing) {
      return res.status(404).json({ success: false, error: "Tenant not found" });
    }
    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;

    const activeBindings = await prisma.leaseTenant.findMany({
      where: {
        tenantId,
        isDeleted: false,
        isActive: true,
        lease: {
          status: LeaseStatus.ACTIVE,
          isDeleted: false,
          companyId,
        },
      },
      select: { lease: { select: { unit: { select: { buildingId: true } } } } },
    });

    if (activeBindings.length) {
      // A manager is told of an active lease only when one is in his own Buildings.
      const managedBuildingIds = req.managerScope?.buildingIds;
      if (managedBuildingIds && !activeBindings.some(({ lease }) => !!lease.unit.buildingId && managedBuildingIds.includes(lease.unit.buildingId))) {
        return res.status(403).json({ success: false, error: "You cannot delete this tenant" });
      }
      return res.status(400).json({
        success: false,
        error: "Cannot delete tenant with an active lease",
      });
    }

    await prisma.tenant.update({
      where: { id: tenantId },
      data: { isDeleted: true, isActive: false },
    });
    // Phase 0 step 5: carry the deleted flag to the Person (ADR-030).
    await syncTenantPerson(prisma, tenantId);

    await createAuditLog({
      action: "DELETE",
      entityType: "TENANT",
      entityId: tenantId,
      oldData: existing,
      companyId,
      metadata: { module: "admin-tenants" },
    });

    return res.status(200).json({
      success: true,
      message: "Tenant deleted successfully",
    });
  } catch (error) {
    logger.error("Error deleting tenant:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete tenant",
    });
  }
};
