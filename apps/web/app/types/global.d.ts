export type Role =
  | "GLOBAL_ADMIN"
  | "ADMIN"
  | "MANAGER"
  | "PROPERTY_OWNER"
  | "TENANT"
  | "UTILITY_ADMIN";

export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  companyId?: string;
  /** Managers: assigned buildings (StaffAssignment). */
  buildingIds?: string[];
  /** Convenience: first assigned building id when present */
  buildingId?: string;
  branchId?: string;
  company?: {
    id: string;
    companyName: string;
    /**
     * ALWAYS EMPTY SINCE 16 NOVEMBER 2026. This was `businessType` under another name, and that
     * field left the whole system with item 5 (61 places, none of which branched on it). No screen
     * reads this key and the API no longer sends anything for it.
     *
     * It is still declared, and still filled with "", because this file augments next-auth's own
     * `User` type: narrowing the shape here makes the `authorize` callback's return type stop
     * matching for reasons that have nothing to do with this field. One dead string in a session
     * payload is a smaller problem than a type error nobody can read, so it stays until somebody
     * untangles that augmentation deliberately.
     */
    type: string;
    isActive: boolean;
    logo?: string;
    logoUrl?: string;
    updatedAt?: string;
    themeColors?: {
      primary: string;
      secondary: string;
    };
  };
  building?: {
    id: string;
    name: string;
    city?: string;
    country?: string;
  };
  branch?: {
    id: string;
    name: string;
    city?: string;
    country?: string;
  };
};

export type Session = {
  user: User;
  permissions: string[];
  expiresIn: string;
  iat?: number;
  exp?: number;
};
