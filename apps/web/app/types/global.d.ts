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
