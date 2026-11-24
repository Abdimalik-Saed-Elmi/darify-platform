export type Role =
  | "globalAdmin"
  | "airlineAdmin"
  | "agencySuperAdmin"
  | "branchManager"
  | "ticketAgentAdmin"
  | "ticketAgent"
  | "financialAgentAdmin"
  | "financialAgent";

export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  companyId?: string;
  buildingIds?: string[];
  buildingId?: string;
  branchId?: string;
  company?: {
    id: string;
    companyName: string;
    type: string;
    isActive: boolean;
    logo?: string;
    logoUrl?: string;
  };
  branch?: {
    id: string;
    name: string;
    city?: string;
    country?: string;
  };
};

export type LoginResult = {
  user: User;
  expiresIn: string;
  permissions: string[];
};

export type ApiResponse<T> = {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  authenticated?: boolean; // Add this for auth status responses
};
