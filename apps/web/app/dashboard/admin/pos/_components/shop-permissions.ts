'use client'

import { useSession } from 'next-auth/react'

/**
 * Who may do what at the Shop. Mirrors server/src/services/shop/shop-permissions.ts
 * (the server is the real check). The app has roles only, so these are role
 * lists kept in one place, easy to swap for a real permission later.
 */
export const SHOP_DISCOUNT_ROLES: readonly string[] = ['ADMIN']
export const SHOP_VOID_ROLES: readonly string[] = ['ADMIN']
/**
 * Who sees cost, stock value and profit on the Products page (never on the
 * Sale screen). Admins and Building Managers (role MANAGER).
 */
export const SHOP_COST_ROLES: readonly string[] = ['ADMIN', 'MANAGER']

export function useShopPermissions() {
  const { data: session } = useSession()
  const role = session?.user?.role
  return {
    canDiscount: !!role && SHOP_DISCOUNT_ROLES.includes(role),
    canVoid: !!role && SHOP_VOID_ROLES.includes(role),
    canSeeCost: !!role && SHOP_COST_ROLES.includes(role),
  }
}
