import { Request } from 'express';
import { UserRole } from '@prisma/client';

/**
 * Extended Express Request with user information
 */
export interface AuthRequest extends Request {
  user?: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
    companyId?: string;
    agencyId?: string; // For backward compatibility
    /** Operational staff: assigned buildings (StaffAssignment); tenants derive location from leases. */
    buildingIds?: string[];
    company?: any;
    building?: any;
  };
}