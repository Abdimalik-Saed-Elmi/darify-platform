/** GET /api/v1/admin/owners */
export interface OwnerRow {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  ownerships?: Array<{
    unit: { building: { id: string; name: string } };
  }>;
  _count: { ownerships: number };
}

export interface OwnerDetailBuilding {
  id: string;
  name: string;
}

export interface OwnerDetailUnit {
  id?: string;
  unitNumber: string;
  status?: string;
  buildingId: string;
  building: { id: string; name: string };
}

export interface OwnerDetailOwnership {
  id: string;
  startDate: string;
  endDate: string | null;
  isActive: boolean;
  occupancyType?: "OWNER_OCCUPIED" | "RENTAL" | "VACANT";
  unit: OwnerDetailUnit;
}

/** GET /api/v1/admin/owners/:ownerId */
export interface OwnerDetail {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  /** null for a manager when the owner has units outside his buildings. */
  balance?: number | null;
  ownerships: OwnerDetailOwnership[];
}

export interface BuildingOption {
  id: string;
  name: string;
}
