import { Request as ExpressRequest, Response } from "express";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import { companyRecordsElsewhere } from "@/platform/ports/company-records";
import { seedUnitsOfMeasure } from "@/services/stock/units-of-measure.service";
import { companyCreateSchema, companySchema } from "@/validation/global/CompanyValidation";
import { assertCompanyTimeZoneWritable, CompanyTimeZoneError, TIMEZONE_LOCKED, type CompanyTimeZonePorts } from "@/platform/company-time-zone";
import { colourPairWarnings } from "@/platform/company-colours";
import { answeredNoAdministrator, mustHaveAnAdministrator } from "@/platform/access/last-administrator";
import { BuildingKind, UserRole, type Prisma } from "@prisma/client";
import { createAuditLog } from "../audit/AuditLogController";
import { uploadFile, DocumentType } from "@/lib/digitalocean-spaces";
import { getInvitationUrl, sendCompanyOnboardingEmails } from "@/services/integration/platform-email-template.service";
import { issueInvitation } from "@/platform/onboarding/user-invitation.service";
import { EMAIL_ALREADY_REGISTERED, isLoginEmailTaken } from "@/lib/login-email";
import { uniqueViolationTarget } from "@/lib/unique-violation";
import logger from "@/utils/logger";
import { decodeStoredUrl } from "@/lib/sanitize";
import { withCacheBust } from "@/utils/cache-bust-url";
import {
  companyBuildingsForBranches,
  companyListsForCompanyPage,
  companyListsForCompanyReport,
} from "./company-core-lists";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

const parseDate = (value: unknown): Date | undefined => {
  if (!value) return undefined;
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? undefined : d;
};

const getUploadedFiles = (req: Request): Express.Multer.File[] => {
  const rawFiles = req.files as
    | Express.Multer.File[]
    | { [fieldname: string]: Express.Multer.File[] }
    | undefined;

  if (!rawFiles) return [];
  if (Array.isArray(rawFiles)) return rawFiles;
  return Object.values(rawFiles).flat();
};

const getDocumentTypeFromFieldName = (fieldName: string): DocumentType => {
  if (fieldName === "logo") return "LOGO";
  return "OTHER";
};

function dedupeUsersFromStaffAssignments(
  assignments: Array<{
    user: {
      id: string;
      name: string;
      email: string;
      role: UserRole;
      isActive: boolean;
    };
  }>,
) {
  return [...new Map(assignments.map((a) => [a.user.id, a.user])).values()];
}

/** What an answer may say about a login: never its password hash or any other stored secret. */
const publicLogin = (u: { id: string; name: string; email: string; role: UserRole; companyId: string | null; isActive: boolean; createdAt: Date }) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  companyId: u.companyId,
  isActive: u.isActive,
  createdAt: u.createdAt,
});

const notImplemented = (res: Response, feature: string) => {
  return res.status(501).json({
    success: false,
    error: `${feature} is not implemented in Sukaan yet`,
  });
};

export const createCompany = async (req: Request, res: Response) => {
  // Validate request body
  if (!req.body || Object.keys(req.body).length === 0) {
    return res
      .status(400)
      .json({ success: false, error: "Company information required" });
  }

  if (sendsAllowance(req.body)) {
    return res.status(400).json({ success: false, error: ALLOWANCE_IS_NOT_A_COMPANY_FIELD });
  }

  // Convert string values to proper types for validation. A Company registered without `isActive` is active: the
  // column's own default. Only a value sent as false (or "false") registers it switched off.
  const processedBody = {
    ...req.body,
    isActive: req.body.isActive === undefined || req.body.isActive === null || req.body.isActive === "" ? true : req.body.isActive === "true" || req.body.isActive === true,
  };

  // Brief 15 A (ledger review F1): registration's schema carries the zone default; updates do not.
  const validation = companyCreateSchema.safeParse(processedBody);
  if (!validation.success) {
    console.error("Validation errors:", validation.error.format());
    return res.status(400).json({
      success: false,
      error: "Invalid request data",
      errors: validation.error.format(),
    });
  }

  // Process uploaded files if any
  const uploadedFiles = req.files as Express.Multer.File[] | undefined;
  const fileUrls: Record<string, string> = {};
  const documentNames: Record<string, string> = {};

  const body = validation.data;

  try {
    // Check for existing records
    const [existingCompanyEmail, existingCompanyCode, existingAdmin] =
      await Promise.all([
        prisma.company.findUnique({ where: { email: body.email } }),
        body.code
          ? (prisma.company as any).findFirst({ where: { code: body.code } })
          : null,
        prisma.user.findUnique({ where: { email: body.superAdminEmail } }),
      ]);

    // Handle file uploads if present
    if (uploadedFiles && uploadedFiles.length > 0) {
      console.log(`Processing ${uploadedFiles.length} uploaded files`);

      // Process each uploaded file
      for (const file of uploadedFiles) {
        console.log(
          `Processing file: ${file.fieldname} - ${file.originalname}`
        );

        let documentType: DocumentType;
        let documentName: string;

        // Determine document type and name based on field name
        if (file.fieldname === "logo") {
          documentType = "LOGO" as DocumentType;
          documentName = `${body.name} - Logo`;
        } else if (file.fieldname.startsWith("document_")) {
          // Extract custom document name from form data
          const nameField = `${file.fieldname}_name`;
          documentName =
            req.body[nameField] || file.fieldname.replace("document_", "");
          documentType = "OTHER" as DocumentType;
        } else {
          // Fallback for other field names
          documentType = "OTHER" as DocumentType;
          documentName = `${body.name} - ${file.fieldname}`;
        }

        // Upload to DigitalOcean Spaces
        const uploadResult = await uploadFile(
          file,
          "temporary-company-id", // We'll update this after company creation
          documentType,
          {
            name: documentName,
            description: `${documentType} document for ${body.name}`,
            uploadedBy: req.user?.id || "system",
          }
        );

        if (uploadResult.success && uploadResult.document) {
          // Store the file URL and document name
          fileUrls[file.fieldname] = uploadResult.document.fileUrl;
          documentNames[file.fieldname] = documentName;
          console.log(
            `Successfully uploaded: ${file.fieldname} -> ${uploadResult.document.fileUrl}`
          );
        } else {
          console.error(
            `Failed to upload ${file.fieldname}:`,
            uploadResult.error
          );
          return res.status(400).json({
            success: false,
            error: `Failed to upload ${file.fieldname}: ${uploadResult.error}`,
          });
        }
      }
    }

    if (existingCompanyEmail) {
      return res
        .status(400)
        .json({ success: false, error: "Company email already registered" });
    }

    if (existingCompanyCode) {
      return res
        .status(400)
        .json({ success: false, error: "Company code already registered" });
    }

    if (existingAdmin) {
      return res
        .status(400)
        .json({ success: false, error: "Email already registered" });
    }

    // Create company and super admin in a transaction
    const result = await prisma.$transaction(async (tx) => {
      // Create company data with logo only
      const companyData: any = {
        name: body.name,
        code: body.code,
        phone: body.phone,
        email: body.email,
        logo: fileUrls.logo || body.logo || null,
        timezone: body.timezone,
        country: body.country,
        city: body.city,
        domain: body.domain,
        address: body.address,
        currency: body.currency,
        isActive: body.isActive ?? true,
        // The allowance is the plan's included count plus grants; the column keeps its default.
        primaryColor: body.primaryColor || null,
        secondaryColor: body.secondaryColor || null,
      };

      const newCompany = await tx.company.create({
        data: companyData,
      });

      // Every Company starts with the seeded Units of Measure.
      await seedUnitsOfMeasure(tx, newCompany.id);

      // Create document records for any uploaded files
      const documentPromises: Promise<any>[] = [];
      for (const fieldName of Object.keys(fileUrls)) {
        // Skip logo as it's handled directly on company
        if (fieldName === "logo") continue;

        const fileUrl = fileUrls[fieldName];
        const docType = getDocumentTypeFromFieldName(fieldName);

        // Find the corresponding file from the uploadedFiles array
        const originalFile = uploadedFiles?.find(
          (file) => file.fieldname === fieldName
        );
        if (!originalFile) {
          console.error(`Could not find file for field: ${fieldName}`);
          continue;
        }

        // Get the custom document name if available
        const customName =
          documentNames[fieldName] || `${body.name} - ${docType}`;

        // Create the document
        const docPromise = tx.document.create({
          data: {
            name: customName,
            fileName: originalFile.originalname,
            description: `${docType} document for ${body.name}`,
            type: docType,
            url: fileUrl,
            fileSize: originalFile.size,
            fileType: originalFile.mimetype,
            status: "PENDING",
            isRequired: false, // Custom documents are not required by default
            // Kernel split K-S2: the uploader is an opaque actor id, like createdById (design section 3.2).
            uploadedById: req.user?.id as string,
            companyId: newCompany.id,
          },
        });

        documentPromises.push(docPromise);
      }

      // Wait for all document creations to complete
      if (documentPromises.length > 0) {
        await Promise.all(documentPromises);
      }

      const hashedPassword = await bcrypt.hash(body.password, 10);

      // const defaultBuilding = await tx.building.create({
      //   data: {
      //     name: body.name,
      //     address: body.address ?? null,
      //     city: body.city,
      //     country: body.country ?? null,
      //     phone: body.phone,
      //     email: body.email,
      //     buildingKind: BuildingKind.COMMERCIAL,
      //     floors: 10,
      //     isHeadOffice: true,
      //     isActive: true,
      //     companyId: newCompany.id,
      //   },
      // });

      const superAdmin = await tx.user.create({
        data: {
          name: body.superAdminName.split(" ")[0],
          email: body.superAdminEmail,
          password: hashedPassword,
          role: UserRole.ADMIN,
          companyId: newCompany.id,
        },
      });

      return {
        company: newCompany,
        superAdmin,
        // defaultBuilding,
        // defaultBranch: defaultBuilding,
      };
    });

    // Welcome + credentials emails via platform Resend (fail soft).
    const addressParts = [body.address, body.city, body.country].filter(Boolean);
    // Phase 6 (R10-F16 on its default): the admin sets their own password from an invitation. The
    // password typed on this form is never e-mailed, and this link is the only way in.
    let invitationLink: string | undefined;
    let invitationExpires: string | undefined;
    try {
      const invitation = await issueInvitation(prisma as never, {
        userId: result.superAdmin.id,
        companyId: result.company.id,
        email: result.superAdmin.email,
        createdById: req.user?.id ?? null,
      });
      invitationLink = getInvitationUrl(invitation.token);
      invitationExpires = `on ${invitation.expiresAt.toISOString().slice(0, 10)}`;
    } catch (invitationError) {
      // The company and its login exist; only the invitation failed. It is re-issued from the
      // platform screen (POST /global/user/invite/:id), so this is reported, not thrown.
      logger.error("[INVITATION] could not be issued for a new company's admin", invitationError);
    }

    const onboardingEmail = await sendCompanyOnboardingEmails({
      companyName: result.company.name,
      companyEmail: result.company.email,
      companyPhone: result.company.phone,
      companyAddress: addressParts.join(", "),
      companyLogo: result.company.logo,
      adminName: body.superAdminName,
      adminEmail: body.superAdminEmail,
      invitationLink,
      invitationExpires,
    });

    // Create audit logs for company and user creation
    await Promise.all([
      // Company creation audit log
      createAuditLog({
        action: "CREATE",
        entityType: "COMPANY",
        entityId: result.company.id,
        newData: result.company,
        description: `Created the company ${result.company.name}`,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
        userId: req.user?.id,
        userName: req.user?.name,
        userEmail: req.user?.email,
        userRole: req.user?.role,
        companyId: req.user?.companyId,
        metadata: {
          companyName: result.company.name,
          companyCode: result.company.code,
          superAdminEmail: result.superAdmin.email,
          superAdminRole: result.superAdmin.role,
          welcomeEmailSent: onboardingEmail.welcomeSent,
          credentialsEmailSent: onboardingEmail.credentialsSent,
        },
      }),
      // Super admin user creation audit log
      createAuditLog({
        action: "CREATE",
        entityType: "USER",
        entityId: result.superAdmin.id,
        newData: {
          id: result.superAdmin.id,
          name: result.superAdmin.name,
          email: result.superAdmin.email,
          role: result.superAdmin.role,
          companyId: result.superAdmin.companyId,
        },
        description: `Created super admin user for company: ${result.company.name}`,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
        userId: req.user?.id,
        userName: req.user?.name,
        userEmail: req.user?.email,
        userRole: req.user?.role,
        companyId: req.user?.companyId,
        metadata: {
          createdForCompany: result.company.name,
          createdForCompanyId: result.company.id,
          userRole: result.superAdmin.role,
          isSuperAdmin: true,
        },
      }),
      // Phase 6 (R10-F16): the audit row that said "Created default head-office building" is gone.
      // No building was created - every field of it is commented out above - so the row was a record
      // of something that never happened, which is worse than no row at all.
    ]);

    // The response is pinned by a characterisation test (ADR-018, __characterisation__/company-core-lists.site2-setup.json):
    // the login is answered with its public fields only (publicLogin), and `colourWarnings` is present only when there
    // is something to say. The invitation was issued and e-mailed above; when no e-mail could carry it, the screen asks
    // for a fresh one through POST /global/user/invite/:id.
    // CORRECTED 23 November 2026 (decision 4): that sentence used to end "and that is where the link
    // is handed over". IT IS NOT, AND NOW NOTHING IS. "An invitation link is a credential... we will
    // not hand away the key to save a configuration." That route refuses with 503 when platform
    // e-mail is not configured and never returns a link in any answer, so when the credentials
    // e-mail cannot go out there is NO second way in - which is the state he called correct, and the
    // blocker is his: Resend and the CREDENTIALS template. `emails` below still says whether the
    // credentials e-mail went out, which is all the screen can act on.
    // A failed GRAPHIC check is reported and does not refuse (src/platform/company-colours.ts).
    // The key is present only when there is something to say, so every other answer is unchanged (ADR-018).
    const colourWarnings = colourPairWarnings(result.company.primaryColor, result.company.secondaryColor);

    return res.status(201).json({
      success: true,
      data: {
        company: result.company,
        superAdmin: publicLogin(result.superAdmin),
        emails: onboardingEmail,
      },
      message: "Company and super admin created successfully",
      ...(colourWarnings.length > 0 ? { colourWarnings } : {}),
    });
  } catch (error) {
    // Two registrations at once: both found the addresses free, and the database let one through. The other is
    // answered as the check above would have answered it.
    if (uniqueViolationTarget(error)) {
      const [companyEmail, admin] = await Promise.all([
        prisma.company.findUnique({ where: { email: body.email }, select: { id: true } }),
        prisma.user.findFirst({ where: { email: body.superAdminEmail }, select: { id: true } }),
      ]);
      if (companyEmail) return res.status(400).json({ success: false, error: "Company email already registered" });
      if (admin || isLoginEmailTaken(error)) return res.status(400).json({ success: false, error: EMAIL_ALREADY_REGISTERED });
      return res.status(409).json({ success: false, error: "Another registration saved the same details at the same moment. Reload and check before trying again." });
    }
    console.error("Error creating company:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to create company and admin user",
    });
  }
};

/** A Company's logins, oldest first, whole but for the password field, which is not part of an answer (prisma-client-options.ts hides it too). */
const COMPANY_LOGINS = { omit: { password: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] } satisfies Prisma.Company$usersArgs;

export const getAllCompanies = async (_req: Request, res: Response) => {
  try {
    const found = await prisma.company.findMany({
      include: { users: COMPANY_LOGINS },
      orderBy: { createdAt: "desc" },
    });
    const listsOf = await companyListsForCompanyPage(found.map((c) => c.id));
    const companies = found.map((company) => ({ ...company, ...listsOf(company.id) }));

    return res.status(200).json({
      success: true,
      data: companies.map((company) => {
        const logo = withCacheBust(
          decodeStoredUrl(company.logo),
          company.updatedAt,
        );
        return { ...company, logo, logoUrl: logo };
      }),
    });
  } catch (error) {
    console.error("Error fetching companies:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch companies" });
  }
};

export const getCompanyById = async (req: Request, res: Response) => {
  try {
    const found = await prisma.company.findUnique({
      where: { id: req.params.id },
      include: { users: COMPANY_LOGINS },
    });

    if (!found) {
      return res.status(404).json({ success: false, error: "Company not found" });
    }
    const company = { ...found, ...(await companyListsForCompanyPage([found.id]))(found.id) };

    return res.status(200).json({
      success: true,
      data: {
        ...company,
        logo: withCacheBust(decodeStoredUrl(company.logo), company.updatedAt),
        logoUrl: withCacheBust(decodeStoredUrl(company.logo), company.updatedAt),
      },
    });
  } catch (error) {
    console.error("Error fetching company by id:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch company" });
  }
};

/**
 * THE BUILDING ALLOWANCE IS NOT A FIELD ON A COMPANY (the owner, 18 November 2026, 14:00, item 2).
 *
 *   "It is not a field on a company - it is the plan's included count plus overrides, and an
 *    override carries a reason, a date and who granted it. ... Two doors to a price means the one
 *    that asks for a reason gets skipped."
 *
 * This form wrote it directly, on create and on update. Both writes are gone, and sending the field
 * is refused rather than ignored: a value silently dropped is the same lie as a value silently
 * written, and platform staff would go on typing it.
 *
 * THE SENTENCE NAMES A ROUTE THAT EXISTS, which is his rule of 03:10 the same day. The override is
 * granted and revoked, never edited, and `reason` is required on the model - so the door that is
 * left is the one that records why.
 *
 * `Company.maxBuildings` itself stays for now: it is the included count for a company with no plan,
 * and dropping the column is a migration of its own. Nothing writes it any more.
 */
const ALLOWANCE_IS_NOT_A_COMPANY_FIELD =
  "A building allowance is not a company field: it is the plan's included count plus any granted overrides. " +
  "To widen it, grant an extra_buildings override with POST /api/v1/global/selling/{companyId}/overrides, " +
  "which records the reason, the dates and who granted it.";

/** True when a request is trying to set the allowance by either of the names this form accepted. */
function sendsAllowance(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  const sent = (v: unknown) => v !== undefined && v !== null && v !== "";
  return sent(b.maxBuildings) || sent(b.maxBranches);
}

/** The answer when a Company's address is another Company's: the same words as the admin's own profile form. */
export const EMAIL_TAKEN_BY_ANOTHER_COMPANY = "This email is already used by another company";

const COMPANY_UPDATE_PRISMA_KEYS = [
  "name",
  "code",
  "email",
  "phone",
  "country",
  "city",
  "address",
  "logo",
  "domain",
  "taxNumber",
  "registrationNumber",
  "currency",
  "timezone",
  "isActive",
  "primaryColor",
  "secondaryColor",
] as const;

/** Platform staff's write of a Company. One that switches it on is refused while the Company has no active administrator. */
const writeCompany = (id: string, data: Prisma.CompanyUpdateInput) => {
  if (data.isActive !== true) return prisma.company.update({ where: { id }, data });
  return prisma.$transaction(async (tx) => {
    await mustHaveAnAdministrator(tx, id);
    return tx.company.update({ where: { id }, data });
  });
};

/**
 * PUT /company/update/:id (platform staff). Brief 15 A: the time zone is one of the list, and locked
 * from the Company's first posting (R10-R9(a)): the same guard as the company admin's profile.
 */
export const makeUpdateCompany = (ports: CompanyTimeZonePorts) => async (req: Request, res: Response) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.params.id } });
    if (!company) {
      return res.status(404).json({ success: false, error: "Company not found" });
    }

    if (sendsAllowance(req.body)) {
      return res.status(400).json({ success: false, error: ALLOWANCE_IS_NOT_A_COMPANY_FIELD });
    }

    const processedBody = {
      ...req.body,
      /*
       * `isActive` IS ONLY SET WHEN IT IS SENT (the owner, 17 November 2026, 20:40: "a default that
       * destroys data when a field is absent is the worst kind of default").
       *
       * This read `isActive: req.body.isActive === "true" || req.body.isActive === true`, which is
       * FALSE when the field is absent - and `isActive` is one of COMPANY_UPDATE_PRISMA_KEYS, so it
       * was written. An edit that changed only a company's name, or its colours, or its tax number
       * DEACTIVATED THE COMPANY, cutting its tenant off from every record while the records stayed.
       *
       * Absent now means absent: `prismaPayload` holds only what was sent, so the column is not
       * touched unless somebody actually sent a value for it.
       */
      ...(req.body.isActive !== undefined
        ? { isActive: req.body.isActive === "true" || req.body.isActive === true }
        : {}),
    };

    // The schema's defaults are a new Company's: here a field that was not sent is not written.
    const sent = (key: string) => (processedBody as Record<string, unknown>)[key] !== undefined;
    const validation = companySchema.partial().safeParse(processedBody);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: "Invalid request data",
        issues: validation.error.issues,
      });
    }

    try {
      await assertCompanyTimeZoneWritable(prisma, ports, { companyId: company.id, current: company.timezone, next: sent("timezone") ? validation.data.timezone : undefined });
    } catch (zoneError) {
      if (!(zoneError instanceof CompanyTimeZoneError)) throw zoneError;
      return res.status(zoneError.code === TIMEZONE_LOCKED ? 409 : 400).json({ success: false, error: zoneError.message, code: zoneError.code });
    }

    const prismaPayload = Object.fromEntries(
      COMPANY_UPDATE_PRISMA_KEYS.map((key) => {
        const value = validation.data[key as keyof typeof validation.data];
        return [key, value];
      }).filter(([key, value]) => sent(String(key)) && value !== undefined)
    );

    if (typeof prismaPayload.email === "string" && prismaPayload.email !== company.email) {
      const taken = await prisma.company.findFirst({ where: { email: prismaPayload.email, id: { not: company.id } }, select: { id: true } });
      if (taken) return res.status(400).json({ success: false, error: EMAIL_TAKEN_BY_ANOTHER_COMPANY, code: "EMAIL_TAKEN" });
    }

    let updatedCompany;
    try {
      updatedCompany = await writeCompany(req.params.id, prismaPayload);
    } catch (writeError) {
      if (answeredNoAdministrator(writeError, res)) return;
      // Another Company took the address between the check above and this write.
      if (uniqueViolationTarget(writeError)) return res.status(400).json({ success: false, error: EMAIL_TAKEN_BY_ANOTHER_COMPANY, code: "EMAIL_TAKEN" });
      throw writeError;
    }

    await createAuditLog({
      action: "UPDATE",
      entityType: "COMPANY",
      entityId: req.params.id,
      oldData: company,
      newData: updatedCompany,
      description: `Updated company: ${company.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: req.user?.companyId,
      metadata: { updatedFields: Object.keys(prismaPayload) },
    });

    // A failed GRAPHIC check is reported and does not refuse (src/platform/company-colours.ts).
    // The key is present only when there is something to say, so every other answer is unchanged (ADR-018).
    const colourWarnings = colourPairWarnings(updatedCompany.primaryColor, updatedCompany.secondaryColor);

    return res.status(200).json({
      success: true,
      data: updatedCompany,
      ...(colourWarnings.length > 0 ? { colourWarnings } : {}),
    });
  } catch (error) {
    console.error("Error updating company:", error);
    return res.status(500).json({ success: false, error: "Failed to update company" });
  }
};

export const deleteCompany = async (req: Request, res: Response) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.params.id } });
    if (!company) {
      return res.status(404).json({ success: false, error: "Company not found" });
    }

    // Kernel split, b082dbd (ARCH-REVIEW-S5, after D1): the six core -> Company relations (Building,
    // UnitType, Unit, Ownership, Facility, Document) are gone, and with them the emulated Restrict that
    // refused this delete while the Company had any such row (P2014 -> 500, proven at 9043585). The
    // refusal is kept explicitly, with the same status and body (ADR-018), soft-deleted rows included, as
    // the relation counted them.
    //
    // A Company is deleted only when nothing would be left naming it. A login that is not deleted (or is still
    // active) would be left with no Company, and an Entitlement has no foreign key to hold it, so either refuses
    // the delete as well. So does every other kind of record that names the Company by its column alone, with no
    // foreign key to refuse the delete: a Person, a login's Module access, and the books, an Association and its
    // Levies, and a Deal, which platform may not read and asks their own areas for (platform/ports/company-records.ts).
    // A record of a kind that has a foreign key refuses through it (P2003, below). An Entitlement and the books are
    // never deleted, so a Company that holds records is switched off instead (toggle-status).
    const byCompany = { where: { companyId: req.params.id } };
    const counted: Array<[label: string, count: Promise<number>]> = [
      ["building", prisma.building.count(byCompany)],
      ["unit type", prisma.unitType.count(byCompany)],
      ["unit", prisma.unit.count(byCompany)],
      ["ownership", prisma.ownership.count(byCompany)],
      ["facility", prisma.facility.count(byCompany)],
      ["document", prisma.document.count(byCompany)],
      ["login", prisma.user.count({ where: { companyId: req.params.id, OR: [{ isDeleted: false }, { isActive: true }] } })],
      ["entitlement", prisma.entitlement.count(byCompany)],
      ["person", prisma.person.count(byCompany)],
      ["Module access", prisma.userModuleAccess.count(byCompany)],
    ];
    const [here, elsewhere] = await Promise.all([
      Promise.all(counted.map(async ([label, count]) => ({ label, count: await count }))),
      companyRecordsElsewhere(req.params.id),
    ]);
    const inTheWay = [...here, ...elsewhere].filter((row) => row.count > 0);
    if (inTheWay.length > 0) {
      // Phase 4 (the owner, 15 November 2026): "A refusal is an answer, not a crash." Same story as
      // the login above: the 500 was the Prisma error's own status, kept under ADR-018. The refusal
      // now names what is in the way. Pinned by company-delete.mongo.test.ts.
      return refuseNotEmpty(res, inTheWay);
    }

    let removed: number;
    try {
      // deleteMany, not delete: of two deletes at once, the second finds no row and is answered 404 below.
      ({ count: removed } = await prisma.company.deleteMany({ where: { id: req.params.id } }));
    } catch (deleteError) {
      // A row of another table still names the Company through a foreign key (P2003 on PostgreSQL, P2014 where
      // Prisma emulates the relation): the delete is refused, not crashed.
      const code = (deleteError as { code?: unknown } | null)?.code;
      if (code === "P2003" || code === "P2014") {
        return res.status(409).json({
          success: false,
          error: "This company cannot be deleted: other records still belong to it.",
          code: "COMPANY_NOT_EMPTY",
        });
      }
      throw deleteError;
    }
    if (removed === 0) {
      return res.status(404).json({ success: false, error: "Company not found" });
    }

    await createAuditLog({
      action: "DELETE",
      entityType: "COMPANY",
      entityId: req.params.id,
      oldData: company,
      description: `Deleted company: ${company.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: req.user?.companyId,
      metadata: {
        deletedCompanyName: company.name,
      },
    });

    return res.status(200).json({ success: true, message: "Company deleted successfully" });
  } catch (error) {
    console.error("Error deleting company:", error);
    return res.status(500).json({ success: false, error: "Failed to delete company" });
  }
};

function refuseNotEmpty(res: Response, inTheWay: Array<{ label: string; count: number }>) {
  return res.status(409).json({
    success: false,
    error: `This company cannot be deleted: it still has ${inTheWay.map((row) => `${row.count} ${row.label}(s)`).join(", ")}. Switch the company off instead.`,
    code: "COMPANY_NOT_EMPTY",
    details: { inTheWay },
  });
}

export const toggleCompanyActiveStatus = async (req: Request, res: Response) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.params.id } });
    if (!company) {
      return res.status(404).json({ success: false, error: "Company not found" });
    }

    const updatedCompany = await writeCompany(req.params.id, { isActive: !company.isActive });

    await createAuditLog({
      action: "UPDATE",
      entityType: "COMPANY",
      entityId: company.id,
      oldData: { isActive: company.isActive },
      newData: { isActive: updatedCompany.isActive },
      description: `${updatedCompany.isActive ? "Switched on" : "Switched off"} company: ${company.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: req.user?.companyId,
      metadata: { updatedFields: ["isActive"] },
    });

    return res.status(200).json({ success: true, data: updatedCompany });
  } catch (error) {
    if (answeredNoAdministrator(error, res)) return;
    console.error("Error toggling company active status:", error);
    return res.status(500).json({ success: false, error: "Failed to toggle company active status" });
  }
};

export const getCompanyReport = async (req: Request, res: Response) => {
  try {
    const found = await prisma.company.findUnique({
      where: { id: req.params.id },
      // The Buildings are loaded whole by companyListsForCompanyReport and are not repointed to
      // Address (ADR-029): the old fields stay equal to the Address until step 13
      // (scripts/p0-step4-address-check.ts); step 13 must decide this reader.
      include: { users: true },
    });

    if (!found) {
      return res.status(404).json({ success: false, error: "Company not found" });
    }
    const company = { ...found, ...(await companyListsForCompanyReport(found.id)) };

    const propertyOwners = company.users.filter(
      (u) => u.role === UserRole.PROPERTY_OWNER
    ).length;

    return res.status(200).json({
      success: true,
      data: {
        id: company.id,
        name: company.name,
        totalUsers: company.users.length,
        totalBuildings: company.buildings.length,
        totalBranches: company.buildings.length,
        totalUnits: company.units.length,
        propertyOwners,
        totalDocuments: company.documents.length,
        isActive: company.isActive,
      },
    });
  } catch (error) {
    console.error("Error fetching company report:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch company report" });
  }
};

export const getCompanyAnalytics = async (_req: Request, res: Response) => {
  return notImplemented(res, "Company analytics");
};

export const getCompanyBranches = async (req: Request, res: Response) => {
  try {
    const company = await prisma.company.findUnique({
      where: { id: req.params.id },
    });

    if (!company) {
      return res.status(404).json({ success: false, error: "Company not found" });
    }

    const buildings = (await companyBuildingsForBranches(company.id)).map((building) => {
      const users = dedupeUsersFromStaffAssignments(building.staffAssignments);
      return {
        ...building,
        metrics: {
          totalUsers: users.length,
          activeUsers: users.filter((u) => u.isActive).length,
          totalUnits: building.units.length,
          propertyOwners: users.filter(
            (u) => u.role === UserRole.PROPERTY_OWNER,
          ).length,
        },
      };
    });

    return res.status(200).json({
      success: true,
      data: {
        company: { id: company.id, name: company.name },
        buildings,
        branches: buildings,
        summary: {
          totalBuildings: buildings.length,
          activeBuildings: buildings.filter((b) => b.isActive).length,
          totalBranches: buildings.length,
          activeBranches: buildings.filter((b) => b.isActive).length,
        },
      },
    });
  } catch (error) {
    console.error("Error fetching company branches:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch company branches" });
  }
};

export const updateCompanyBranches = async (_req: Request, res: Response) => {
  return notImplemented(res, "Company branch limits");
};

export const getAllCompaniesAnalytics = async (_req: Request, res: Response) => {
  return notImplemented(res, "All companies analytics");
};

export const uploadCompanyLogo = async (req: Request, res: Response) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.params.id } });
    if (!company) {
      return res.status(404).json({ success: false, error: "Company not found" });
    }

    const file = getUploadedFiles(req).find((f) => f.fieldname === "logo" || f.fieldname === "file");

    if (!file) {
      return res.status(400).json({ success: false, error: "No logo file uploaded" });
    }

    const uploadResult = await uploadFile(file, req.params.id, "LOGO", {
      name: `${company.name} - Logo`,
      description: `Logo for ${company.name}`,
      uploadedBy: req.user?.id || "system",
    });

    if (!uploadResult.success || !uploadResult.document) {
      return res.status(500).json({ success: false, error: uploadResult.error || "Failed to upload logo" });
    }

    const actorId = req.user?.id;
    if (actorId) {
      await prisma.document.create({
        data: {
          name: `${company.name} - Logo`,
          fileName: file.originalname,
          description: `Logo for ${company.name}`,
          type: "LOGO",
          url: uploadResult.document.fileUrl,
          fileSize: file.size,
          fileType: file.mimetype,
          status: "PENDING",
          isRequired: false,
          uploadedById: actorId,
          companyId: req.params.id,
        },
      });
    }

    await prisma.company.update({
      where: { id: req.params.id },
      data: { logo: uploadResult.document.fileUrl },
    });

    return res.status(200).json({
      success: true,
      url: uploadResult.document.fileUrl,
      message: "Logo uploaded successfully",
    });
  } catch (error) {
    console.error("Error uploading company logo:", error);
    return res.status(500).json({ success: false, error: "Failed to upload company logo" });
  }
};

export const uploadCompanyDocument = async (req: Request, res: Response) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.params.id } });
    if (!company) {
      return res.status(404).json({ success: false, error: "Company not found" });
    }

    const docFile = getUploadedFiles(req).find((f) => f.fieldname === "file" || f.fieldname.startsWith("document_"));

    if (!docFile) {
      return res.status(400).json({ success: false, error: "No document file uploaded" });
    }

    const docType = String(req.body.documentType || "OTHER");
    const docName = String(req.body.name || docFile.originalname);
    const docDescription = String(req.body.description || "");
    const isRequired = req.body.isRequired === "true" || req.body.isRequired === true;
    const expiryDate = parseDate(req.body.expiryDate) || null;

    const uploadResult = await uploadFile(docFile, req.params.id, docType as DocumentType, {
      name: docName,
      description: docDescription,
      uploadedBy: req.user?.id || "system",
    });

    if (!uploadResult.success || !uploadResult.document) {
      return res.status(500).json({
        success: false,
        error: uploadResult.error || "Failed to upload document",
      });
    }

    const actorId = req.user?.id;
    if (!actorId) {
      return res.status(401).json({
        success: false,
        error: "Authenticated user is required to upload company documents",
      });
    }

    const document = await prisma.document.create({
      data: {
        name: docName,
        fileName: docFile.originalname,
        description: docDescription,
        type: docType,
        url: uploadResult.document.fileUrl,
        fileSize: docFile.size,
        fileType: docFile.mimetype,
        status: "PENDING",
        isRequired,
        expiryDate,
        uploadedById: actorId,
        companyId: req.params.id,
      },
    });

    await createAuditLog({
      action: "CREATE",
      entityType: "DOCUMENT",
      entityId: document.id,
      newData: document,
      description: `Uploaded ${docType} document for company: ${company.name}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId: req.user?.companyId,
    });

    return res.status(200).json({
      success: true,
      document,
      message: "Document uploaded successfully",
    });
  } catch (error) {
    console.error("Error uploading company document:", error);
    return res.status(500).json({ success: false, error: "Failed to upload company document" });
  }
};
