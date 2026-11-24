/** Mirrors slim Prisma `CompanySettings` for property management. */
export interface ICompanySettings {
  id: string;
  maintenanceAlertsEnabled: boolean;
  emailAddress: string | null;
  emailPassword: string | null;
}

export interface UpdateCompanySettingsDTO {
  maintenanceAlertsEnabled?: boolean;
  emailAddress?: string | null;
  emailPassword?: string | null;
}

export interface GetCompanySettingsResponse {
  success: boolean;
  data?: ICompanySettings;
  error?: string;
}

export interface UpdateCompanySettingsResponse {
  success: boolean;
  data?: ICompanySettings;
  error?: string;
}
