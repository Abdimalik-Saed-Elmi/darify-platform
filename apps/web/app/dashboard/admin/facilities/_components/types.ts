/** GET /api/v1/admin/facilities — company-wide reusable catalog */
export interface FacilityRow {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  companyId: string;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}
