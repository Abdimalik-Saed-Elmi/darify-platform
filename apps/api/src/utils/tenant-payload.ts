import type { Prisma } from "@prisma/client";

/** Tenant fields included next to optional linked user for lease/API payloads */
export const tenantWithUserSelect = {
  id: true,
  displayName: true,
  contactEmail: true,
  contactPhone: true,
  user: {
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
    },
  },
} satisfies Prisma.TenantSelect;
