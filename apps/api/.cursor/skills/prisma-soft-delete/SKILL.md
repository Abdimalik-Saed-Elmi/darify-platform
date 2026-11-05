---
name: prisma-soft-delete
description: Soft-delete Prisma helpers using isDeleted flag (where builders, delete, restore, bulk). Use when implementing soft delete, restore, or excluding deleted rows in queries.
---

# Prisma Soft Delete

Assume models have `isDeleted Boolean @default(false)` (and usually `updatedAt`).

## Helpers

```typescript
export function createSoftDeleteWhere<T>(
  additionalWhere?: T,
  options: { includeDeleted?: boolean; onlyDeleted?: boolean } = {}
): T & { isDeleted?: boolean } {
  const { includeDeleted = false, onlyDeleted = false } = options;
  if (includeDeleted) return (additionalWhere ?? {}) as any;
  return { ...(additionalWhere as any), isDeleted: onlyDeleted };
}

export function createSoftDeleteUpdate<T>(additionalData?: T) {
  return { ...(additionalData as any), isDeleted: true, updatedAt: new Date() };
}

export function createRestoreUpdate<T>(additionalData?: T) {
  return { ...(additionalData as any), isDeleted: false, updatedAt: new Date() };
}

export async function softDeleteRecord(model: { update: Function }, id: string, extra?: object) {
  return model.update({ where: { id }, data: createSoftDeleteUpdate(extra) });
}

export async function restoreRecord(model: { update: Function }, id: string, extra?: object) {
  return model.update({ where: { id }, data: createRestoreUpdate(extra) });
}
```

## Rules

- Default lists/gets: `isDeleted: false`
- Unique constraints: consider partial uniqueness or include `isDeleted` in app checks (email reuse after soft-delete)
- Prefer soft delete for domain entities; hard delete only for purge jobs
- Auth middleware should reject `isDeleted` users
