import { Prisma } from '@prisma/client';

/**
 * Professional Soft Delete Utility
 * Provides consistent soft delete functionality across all models
 */

export interface SoftDeleteOptions {
  includeDeleted?: boolean;
  onlyDeleted?: boolean;
}

/**
 * Creates a where clause that excludes soft-deleted records by default
 * @param additionalWhere - Additional where conditions
 * @param options - Soft delete options
 * @returns Prisma where clause
 */
export function createSoftDeleteWhere<T = any>(
  additionalWhere?: T,
  options: SoftDeleteOptions = {}
): T & { isDeleted: boolean } {
  const { includeDeleted = false, onlyDeleted = false } = options;
  
  let isDeletedCondition: boolean;
  
  if (onlyDeleted) {
    isDeletedCondition = true;
  } else if (includeDeleted) {
    // Include both deleted and non-deleted records
    return additionalWhere as T & { isDeleted: boolean };
  } else {
    // Default: exclude deleted records
    isDeletedCondition = false;
  }
  
  return {
    ...additionalWhere,
    isDeleted: isDeletedCondition,
  } as T & { isDeleted: boolean };
}

/**
 * Creates a soft delete update operation
 * @param additionalData - Additional update data
 * @returns Prisma update data with isDeleted set to true
 */
export function createSoftDeleteUpdate<T = any>(additionalData?: T): T & { isDeleted: boolean } {
  return {
    ...(additionalData as any),
    isDeleted: true,
    updatedAt: new Date(),
  } as T & { isDeleted: boolean };
}

/**
 * Creates a restore update operation (undelete)
 * @param additionalData - Additional update data
 * @returns Prisma update data with isDeleted set to false
 */
export function createRestoreUpdate<T = any>(additionalData?: T): T & { isDeleted: boolean } {
  return {
    ...(additionalData as any),
    isDeleted: false,
    updatedAt: new Date(),
  } as T & { isDeleted: boolean };
}

/**
 * Professional soft delete function for any model
 * @param prismaModel - The Prisma model instance
 * @param id - The ID of the record to soft delete
 * @param additionalData - Additional data to update
 * @returns Promise with the updated record
 */
export async function softDeleteRecord<T extends { update: any }>(
  prismaModel: T,
  id: string,
  additionalData?: any
) {
  return await prismaModel.update({
    where: { id },
    data: createSoftDeleteUpdate(additionalData),
  });
}

/**
 * Professional restore function for any model
 * @param prismaModel - The Prisma model instance
 * @param id - The ID of the record to restore
 * @param additionalData - Additional data to update
 * @returns Promise with the updated record
 */
export async function restoreRecord<T extends { update: any }>(
  prismaModel: T,
  id: string,
  additionalData?: any
) {
  return await prismaModel.update({
    where: { id },
    data: createRestoreUpdate(additionalData),
  });
}

/**
 * Professional hard delete function (permanent deletion)
 * @param prismaModel - The Prisma model instance
 * @param id - The ID of the record to permanently delete
 * @returns Promise with the deleted record
 */
export async function hardDeleteRecord<T extends { delete: any }>(
  prismaModel: T,
  id: string
) {
  return await prismaModel.delete({
    where: { id },
  });
}

/**
 * Creates a findMany query with soft delete filtering
 * @param additionalWhere - Additional where conditions
 * @param options - Soft delete options
 * @returns Prisma findMany where clause
 */
export function createFindManyWhere<T = any>(
  additionalWhere?: T,
  options: SoftDeleteOptions = {}
) {
  return createSoftDeleteWhere(additionalWhere, options);
}

/**
 * Creates a findFirst query with soft delete filtering
 * @param additionalWhere - Additional where conditions
 * @param options - Soft delete options
 * @returns Prisma findFirst where clause
 */
export function createFindFirstWhere<T = any>(
  additionalWhere?: T,
  options: SoftDeleteOptions = {}
) {
  return createSoftDeleteWhere(additionalWhere, options);
}

/**
 * Creates a findUnique query with soft delete filtering
 * @param additionalWhere - Additional where conditions
 * @param options - Soft delete options
 * @returns Prisma findUnique where clause
 */
export function createFindUniqueWhere<T = any>(
  additionalWhere?: T,
  options: SoftDeleteOptions = {}
) {
  return createSoftDeleteWhere(additionalWhere, options);
}

/**
 * Creates a count query with soft delete filtering
 * @param additionalWhere - Additional where conditions
 * @param options - Soft delete options
 * @returns Prisma count where clause
 */
export function createCountWhere<T = any>(
  additionalWhere?: T,
  options: SoftDeleteOptions = {}
) {
  return createSoftDeleteWhere(additionalWhere, options);
}

/**
 * Creates an aggregate query with soft delete filtering
 * @param additionalWhere - Additional where conditions
 * @param options - Soft delete options
 * @returns Prisma aggregate where clause
 */
export function createAggregateWhere<T = any>(
  additionalWhere?: T,
  options: SoftDeleteOptions = {}
) {
  return createSoftDeleteWhere(additionalWhere, options);
}

/**
 * Professional bulk soft delete function
 * @param prismaModel - The Prisma model instance
 * @param ids - Array of IDs to soft delete
 * @param additionalData - Additional data to update
 * @returns Promise with the update result
 */
export async function bulkSoftDelete<T extends { updateMany: any }>(
  prismaModel: T,
  ids: string[],
  additionalData?: any
) {
  return await prismaModel.updateMany({
    where: {
      id: {
        in: ids,
      },
    },
    data: createSoftDeleteUpdate(additionalData),
  });
}

/**
 * Professional bulk restore function
 * @param prismaModel - The Prisma model instance
 * @param ids - Array of IDs to restore
 * @param additionalData - Additional data to update
 * @returns Promise with the update result
 */
export async function bulkRestore<T extends { updateMany: any }>(
  prismaModel: T,
  ids: string[],
  additionalData?: any
) {
  return await prismaModel.updateMany({
    where: {
      id: {
        in: ids,
      },
    },
    data: createRestoreUpdate(additionalData),
  });
}

/**
 * Professional bulk hard delete function (permanent deletion)
 * @param prismaModel - The Prisma model instance
 * @param ids - Array of IDs to permanently delete
 * @returns Promise with the delete result
 */
export async function bulkHardDelete<T extends { deleteMany: any }>(
  prismaModel: T,
  ids: string[]
) {
  return await prismaModel.deleteMany({
    where: {
      id: {
        in: ids,
      },
    },
  });
}

/**
 * Professional query builder for soft delete operations
 */
export class SoftDeleteQueryBuilder {
  private whereConditions: any = {};
  private options: SoftDeleteOptions = {};

  constructor(options: SoftDeleteOptions = {}) {
    this.options = options;
  }

  /**
   * Add additional where conditions
   */
  where(conditions: any): this {
    this.whereConditions = { ...this.whereConditions, ...conditions };
    return this;
  }

  /**
   * Include deleted records in the query
   */
  includeDeleted(): this {
    this.options.includeDeleted = true;
    return this;
  }

  /**
   * Only include deleted records in the query
   */
  onlyDeleted(): this {
    this.options.onlyDeleted = true;
    return this;
  }

  /**
   * Build the final where clause
   */
  build(): any {
    return createSoftDeleteWhere(this.whereConditions, this.options);
  }
}

/**
 * Create a new soft delete query builder
 */
export function createSoftDeleteQuery(options: SoftDeleteOptions = {}): SoftDeleteQueryBuilder {
  return new SoftDeleteQueryBuilder(options);
}
