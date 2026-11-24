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