import { Injectable } from "@nestjs/common";
import { OutboundMessageStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import { createAuditLog } from "@/lib/audit-log-writer";
import { uploadFile } from "@/lib/digitalocean-spaces";
import { decodeStoredUrl } from "@/lib/sanitize";
import { getOrCreateCompanySettings } from "@/utils/company-settings";
import { COMPANY_SELECT_FOR_PDF, buildPdfSettingsFromCompany, getCompanyPdfSettings, getOrCreateCompanyPdfSettings, resolveEffectivePdfContext } from "@/utils/pdf-settings";
import type {
  AlertSettings,
  AlertSettingsPort,
  CompanyLogoPort,
  CompanyProfile,
  DemoMessage,
  DemoMessagesPort,
  DocumentSettings,
  DocumentSettingsPort,
  LogoActor,
  UploadedLogo,
} from "../application/company-settings-b";

/*
 * COMPANY SETTINGS B'S DATABASE AND FILE STORE (issue #233): the calls of NotificationSettingsController.ts,
 * PdfSettingsController.ts, JobDemoController.ts and CompanyProfileController.ts's logo upload, unchanged.
 */

@Injectable()
export class PrismaAlertSettings implements AlertSettingsPort {
  async getOrCreate(companyId: string): Promise<AlertSettings> {
    return getOrCreateCompanySettings(companyId);
  }
  async update(companyId: string, data: { maintenanceAlertsEnabled?: boolean }): Promise<AlertSettings> {
    return prisma.companySettings.update({ where: { companyId }, data });
  }
}

@Injectable()
export class PrismaDocumentSettings implements DocumentSettingsPort {
  async form(companyId: string): Promise<{ settings: DocumentSettings; effective: unknown; isPersisted: boolean } | null> {
    const [company, saved, effective] = await Promise.all([
      // Not the dashboard's colours: a document's come from CompanyPdfSettings or the baseline (pdf-settings.ts).
      prisma.company.findUnique({ where: { id: companyId }, select: COMPANY_SELECT_FOR_PDF }),
      getCompanyPdfSettings(companyId),
      resolveEffectivePdfContext(companyId),
    ]);
    if (!company) return null;
    return { settings: saved ?? buildPdfSettingsFromCompany(company), effective, isPersisted: Boolean(saved) };
  }
  async effective(companyId: string): Promise<unknown> {
    return resolveEffectivePdfContext(companyId);
  }
  async save(companyId: string, data: Record<string, string | boolean | number | null>): Promise<DocumentSettings> {
    await getOrCreateCompanyPdfSettings(companyId);
    return prisma.companyPdfSettings.update({ where: { companyId }, data });
  }
}

@Injectable()
export class PrismaDemoMessages implements DemoMessagesPort {
  async list(companyId: string, limit: number): Promise<DemoMessage[]> {
    return prisma.scheduledDemoMessage.findMany({ where: { companyId }, orderBy: { createdAt: "desc" }, take: limit });
  }
  async contactOf(userId: string): Promise<{ email: string; phone: string | null } | null> {
    return prisma.user.findFirst({ where: { id: userId, isDeleted: false }, select: { email: true, phone: true, name: true } });
  }
  async schedule(input: { companyId: string; scheduledAt: Date; message: string; emailTo: string; whatsappTo: string; createdById: string | null }): Promise<DemoMessage> {
    return prisma.scheduledDemoMessage.create({ data: { ...input, status: OutboundMessageStatus.PENDING } });
  }
}

/** The Company columns the profile screen is answered (CompanyProfileController.ts PROFILE_SELECT). */
const PROFILE_SELECT = {
  id: true,
  name: true,
  phone: true,
  email: true,
  country: true,
  city: true,
  address: true,
  taxNumber: true,
  registrationNumber: true,
  currency: true,
  timezone: true,
  domain: true,
  logo: true,
  primaryColor: true,
  secondaryColor: true,
  isActive: true,
  updatedAt: true,
} as const;

@Injectable()
export class SpacesCompanyLogo implements CompanyLogoPort {
  async find(companyId: string): Promise<{ name: string; logo: string | null } | null> {
    return prisma.company.findFirst({ where: { id: companyId, isDeleted: false } });
  }
  async store(file: UploadedLogo, companyId: string, meta: { name: string; description: string; uploadedBy: string }): Promise<{ ok: true; url: string } | { ok: false; error?: string }> {
    const uploaded = await uploadFile(file as Express.Multer.File, companyId, "LOGO", { ...meta, context: "company" });
    if (!uploaded.success || !uploaded.document) return { ok: false, error: uploaded.error };
    return { ok: true, url: decodeStoredUrl(uploaded.document.fileUrl) ?? uploaded.document.fileUrl };
  }
  async recordDocument(input: { companyId: string; name: string; description: string; url: string; file: UploadedLogo; uploadedById: string }): Promise<void> {
    const { file, ...rest } = input;
    await prisma.document.create({
      data: { ...rest, fileName: file.originalname, type: "LOGO", fileSize: file.size, fileType: file.mimetype, status: "APPROVED", isRequired: false },
    });
  }
  async setLogo(companyId: string, url: string): Promise<CompanyProfile> {
    return prisma.company.update({ where: { id: companyId }, data: { logo: url }, select: PROFILE_SELECT });
  }
  async audit(companyId: string, before: string | null, after: CompanyProfile, actor: LogoActor): Promise<void> {
    await createAuditLog({
      action: "UPDATE",
      entityType: "COMPANY",
      entityId: companyId,
      oldData: { logo: before },
      newData: { logo: after.logo },
      description: `Updated company logo: ${after.name}`,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
      userId: actor.userId,
      userName: actor.name,
      userEmail: actor.email,
      userRole: actor.role,
      companyId,
      metadata: { updatedFields: ["logo"] },
    });
  }
}
