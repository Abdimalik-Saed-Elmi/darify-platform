import type { Supplier } from "@prisma/client";
import prisma from "@/lib/prisma";
import { planSupplier, SupplierRuleError, supplierNameKey } from "./supplier-rules";

/**
 * A Company's Suppliers. Generic: picked (or created inline) on a Stock In
 * today, reusable for Bulk Utility Bills and other purchases later. Suppliers
 * are deactivated, never deleted, so past Stock Ins keep their name.
 */

const isUniqueViolation = (err: unknown) =>
  !!err && typeof err === "object" && (err as { code?: unknown }).code === "P2002";

const duplicate = (name: string) => new SupplierRuleError(`"${name}" is already a Supplier`);

export async function listSuppliers(
  companyId: string,
  options: { search?: string; includeInactive?: boolean } = {},
): Promise<Supplier[]> {
  const search = options.search?.trim();
  return prisma.supplier.findMany({
    where: {
      companyId,
      ...(options.includeInactive ? {} : { isActive: true }),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { phone: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { name: "asc" },
    take: 500,
  });
}

async function assertNameFree(companyId: string, name: string, exceptId?: string) {
  const others = await prisma.supplier.findMany({
    where: { companyId, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { name: true },
  });
  if (others.some((s) => supplierNameKey(s.name) === supplierNameKey(name))) throw duplicate(name);
}

export async function createSupplier(
  companyId: string,
  input: { name?: unknown; phone?: unknown; email?: unknown; address?: unknown; notes?: unknown },
): Promise<Supplier> {
  const fields = planSupplier(input);
  await assertNameFree(companyId, fields.name);
  try {
    return await prisma.supplier.create({ data: { companyId, ...fields } });
  } catch (err) {
    if (isUniqueViolation(err)) throw duplicate(fields.name);
    throw err;
  }
}

export async function updateSupplier(
  companyId: string,
  supplierId: string,
  input: { name?: unknown; phone?: unknown; email?: unknown; address?: unknown; notes?: unknown; isActive?: unknown },
): Promise<Supplier> {
  const existing = await prisma.supplier.findFirst({ where: { id: supplierId, companyId } });
  if (!existing) throw new SupplierRuleError("Supplier not found");
  const fields = planSupplier({
    name: input.name ?? existing.name,
    phone: input.phone === undefined ? existing.phone : input.phone,
    email: input.email === undefined ? existing.email : input.email,
    address: input.address === undefined ? existing.address : input.address,
    notes: input.notes === undefined ? existing.notes : input.notes,
  });
  if (supplierNameKey(fields.name) !== supplierNameKey(existing.name)) {
    await assertNameFree(companyId, fields.name, supplierId);
  }
  const isActive =
    input.isActive === undefined
      ? existing.isActive
      : input.isActive === true || input.isActive === "true";
  try {
    return await prisma.supplier.update({
      where: { id: supplierId },
      data: { ...fields, isActive },
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw duplicate(fields.name);
    throw err;
  }
}
