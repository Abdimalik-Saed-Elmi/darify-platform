import { UserRole } from "@prisma/client";

/**
 * Who may do what at the Shop. The app has roles only (no per-user
 * permissions), so these are role checks, kept in one place so a real
 * permission can replace them later. The frontend mirrors them in
 * `pos/_components/shop-permissions.ts`.
 */

/** Give a discount at the till. */
export const SHOP_DISCOUNT_ROLES: readonly UserRole[] = [UserRole.ADMIN];
/** Void a Shop sale (a Reversal). */
export const SHOP_VOID_ROLES: readonly UserRole[] = [UserRole.ADMIN];

export const canGiveShopDiscount = (role: UserRole | string | null | undefined): boolean =>
  !!role && SHOP_DISCOUNT_ROLES.includes(role as UserRole);

export const canVoidShopSale = (role: UserRole | string | null | undefined): boolean =>
  !!role && SHOP_VOID_ROLES.includes(role as UserRole);
