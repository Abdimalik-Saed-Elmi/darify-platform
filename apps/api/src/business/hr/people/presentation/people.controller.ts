import { Controller, Delete, Get, Inject, Post, Put, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { answeredLastAdministrator } from "@/platform/access/last-administrator";
import { designationCreateSchema, designationUpdateSchema, employeeCreateSchema, employeeUpdateSchema } from "@/validation/admin/hrm/HrmValidation";
import { employeeUniqueViolationMessage, normalizeOptionalCode, withOptionalCode } from "@/utils/validators";
import { asksForAnotherLoginEmail, DEFAULT_STAFF_USER_ROLE, EMAIL_IS_LOGIN_IDENTITY, LOGIN_EMAIL_REQUIRED, PASSWORD_REQUIRED_FOR_LOGIN, PASSWORD_REQUIRED_TO_ENABLE } from "../domain/people";
import { DESIGNATIONS, STAFF, syncStaffLogin, type DesignationsPort, type StaffPort, type StaffView } from "../application/people";
import { Input } from "@/gateway/api-docs/input";
import { DESIGNATION_BY_ID_ROUTE, DESIGNATIONS_ROUTE, STAFF_BY_ID_ROUTE, STAFF_ROUTE } from "./people.routes";

/**
 * HRM PEOPLE ON NESTJS (issue #214, P2-17, plan 03 slice 6): every designation and staff route of the admin mount's
 * /hrm - which Hrm.Routes.ts served through DesignationController.ts and EmployeeController.ts (both deleted; the
 * money routes of /hrm stay on Express).
 *
 * Phase 2 preserves Express behaviour, so each handler below is its Express handler transcribed: the same checks IN THE
 * SAME ORDER, the same bodies, the same log lines and the same 500 for anything thrown. In front of each route the
 * composition root runs the legacy chain exactly as Express ran it (the legacy app's front middleware and the admin
 * mount's guards), so each handler starts where its Express handler started.
 *
 * A staff member with a login is two writes with no transaction - the User, then the Employee - as Express wrote them
 * (application/people.ts says why; the comparator's partial-failure scenario pins it).
 */
@Controller()
export class HrPeopleController {
  constructor(
    @Inject(DESIGNATIONS) private readonly designations: DesignationsPort,
    @Inject(STAFF) private readonly staff: StaffPort,
  ) {}

  /**
   * ensureStaffSeatAvailable: an Employee with a staff login uses one of the Plan's staff-login seats, exactly like a
   * user created from Company Users. Answers 403 and returns false when the Plan has no seat left.
   */
  private async ensureStaffSeatAvailable(companyId: string, res: Response): Promise<boolean> {
    const e = await this.staff.staffSeatRefusal(companyId);
    if (!e) return true;
    res.status(403).json({
      success: false,
      error: e.message,
      code: e.code,
      limit: e.limit,
      current: e.current,
      planName: e.planName,
      requested: e.requested,
    });
    return false;
  }

  // ======================================================================== designations

  /** GET /hrm/designations?includeInactive= (listDesignations). */
  @Get(DESIGNATIONS_ROUTE)
  async listDesignations(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const includeInactive = req.query.includeInactive === "true";
      const rows = await this.designations.list(companyId, includeInactive);

      res.status(200).json({ success: true, data: rows });
    } catch (error) {
      logger.error("Error listing designations:", error);
      res.status(500).json({ success: false, error: "Failed to list designations" });
    }
  }

  /** GET /hrm/designations/:designationId (getDesignationById). */
  @Get(DESIGNATION_BY_ID_ROUTE)
  async getDesignation(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const row = await this.designations.findLive(companyId, req.params.designationId);
      if (!row) {
        res.status(404).json({ success: false, error: "Designation not found" });
        return;
      }

      res.status(200).json({ success: true, data: row });
    } catch (error) {
      logger.error("Error fetching designation:", error);
      res.status(500).json({ success: false, error: "Failed to fetch designation" });
    }
  }

  /** POST /hrm/designations { name, code?, description?, isActive? } (createDesignation). */
  @Input({ body: designationCreateSchema })
  @Post(DESIGNATIONS_ROUTE)
  async createDesignation(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = designationCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const data = withOptionalCode(parsed.data);
      if (await this.designations.codeTaken(companyId, data.code)) {
        res.status(409).json({
          success: false,
          error: "A designation with this code already exists",
        });
        return;
      }

      const created = await this.designations.create({ companyId, ...data });

      res.status(201).json({ success: true, data: created, message: "Designation created" });
    } catch (error) {
      logger.error("Error creating designation:", error);
      res.status(500).json({ success: false, error: "Failed to create designation" });
    }
  }

  /** PUT /hrm/designations/:designationId (updateDesignation). */
  @Input({ body: designationUpdateSchema })
  @Put(DESIGNATION_BY_ID_ROUTE)
  async updateDesignation(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = designationUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const existing = await this.designations.findLive(companyId, req.params.designationId);
      if (!existing) {
        res.status(404).json({ success: false, error: "Designation not found" });
        return;
      }

      const data = withOptionalCode(parsed.data);
      if (await this.designations.codeTaken(companyId, data.code, existing.id)) {
        res.status(409).json({
          success: false,
          error: "A designation with this code already exists",
        });
        return;
      }

      const updated = await this.designations.update(existing.id, data);

      res.status(200).json({ success: true, data: updated, message: "Designation updated" });
    } catch (error) {
      logger.error("Error updating designation:", error);
      res.status(500).json({ success: false, error: "Failed to update designation" });
    }
  }

  /** DELETE /hrm/designations/:designationId (deleteDesignation): soft - isDeleted, isActive false. */
  @Delete(DESIGNATION_BY_ID_ROUTE)
  async deleteDesignation(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const existing = await this.designations.findLive(companyId, req.params.designationId);
      if (!existing) {
        res.status(404).json({ success: false, error: "Designation not found" });
        return;
      }

      await this.designations.markDeleted(existing.id);

      res.status(200).json({ success: true, message: "Designation deleted" });
    } catch (error) {
      logger.error("Error deleting designation:", error);
      res.status(500).json({ success: false, error: "Failed to delete designation" });
    }
  }

  // ======================================================================== staff

  /** GET /hrm/staff?includeInactive= (listEmployees). */
  @Get(STAFF_ROUTE)
  async listStaff(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const includeInactive = req.query.includeInactive === "true";
      const rows = await this.staff.list(companyId, includeInactive);

      res.status(200).json({ success: true, data: rows });
    } catch (error) {
      logger.error("Error listing employees:", error);
      res.status(500).json({ success: false, error: "Failed to list staff" });
    }
  }

  /** GET /hrm/staff/:employeeId (getEmployeeById). */
  @Get(STAFF_BY_ID_ROUTE)
  async getStaffMember(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const row = await this.staff.findView(companyId, req.params.employeeId);
      if (!row) {
        res.status(404).json({ success: false, error: "Staff member not found" });
        return;
      }

      res.status(200).json({ success: true, data: row });
    } catch (error) {
      logger.error("Error fetching employee:", error);
      res.status(500).json({ success: false, error: "Failed to fetch staff member" });
    }
  }

  /** POST /hrm/staff (createEmployee): the login first (if asked for), then the Employee - two writes, no transaction. */
  @Input({ body: employeeCreateSchema })
  @Post(STAFF_ROUTE)
  async createStaffMember(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = employeeCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const loginEnabled = parsed.data.loginEnabled ?? false;
      if (loginEnabled && !parsed.data.password) {
        res.status(400).json({
          success: false,
          error: PASSWORD_REQUIRED_FOR_LOGIN,
        });
        return;
      }

      const email = parsed.data.email ?? null;
      if (loginEnabled && !email) {
        res.status(400).json({ success: false, error: LOGIN_EMAIL_REQUIRED });
        return;
      }

      const employeeCode = normalizeOptionalCode(parsed.data.employeeCode);

      if (await this.staff.emailTaken(companyId, email)) {
        res.status(409).json({
          success: false,
          error: "A staff member with this email already exists",
        });
        return;
      }

      if (await this.staff.codeTaken(companyId, employeeCode)) {
        res.status(409).json({
          success: false,
          error: "A staff member with this employee code already exists",
        });
        return;
      }

      let userId: string | undefined;
      const staffRole = parsed.data.role ?? DEFAULT_STAFF_USER_ROLE;
      if (this.staff.needsStaffSeat({ loginEnabled, role: staffRole }) && !(await this.ensureStaffSeatAvailable(companyId, res))) {
        return;
      }
      if (loginEnabled) {
        userId =
          (await syncStaffLogin(this.staff, companyId, {
            loginEnabled: true,
            email,
            fullName: parsed.data.fullName,
            role: staffRole,
            password: parsed.data.password,
            isActive: parsed.data.isActive ?? true,
          })) ?? undefined;

        if (userId && (await this.staff.loginLinkedElsewhere(userId))) {
          res.status(409).json({
            success: false,
            error: "This user account is already linked to another staff member",
          });
          return;
        }
      }

      const created = await this.staff.create({
        companyId,
        fullName: parsed.data.fullName,
        email,
        phone: parsed.data.phone,
        ...(employeeCode !== undefined ? { employeeCode } : {}),
        role: staffRole,
        designationId: parsed.data.designationId ?? null,
        joiningDate: parsed.data.joiningDate ?? null,
        dateOfBirth: parsed.data.dateOfBirth ?? null,
        gender: parsed.data.gender ?? null,
        address: parsed.data.address,
        emergencyContactName: parsed.data.emergencyContactName,
        emergencyContactPhone: parsed.data.emergencyContactPhone,
        bankName: parsed.data.bankName,
        bankAccountNumber: parsed.data.bankAccountNumber,
        bankAccountName: parsed.data.bankAccountName,
        loginEnabled,
        username: parsed.data.username,
        twoFactorEnabled: parsed.data.twoFactorEnabled ?? false,
        isActive: parsed.data.isActive ?? true,
        ...(userId ? { userId } : {}),
      });

      res.status(201).json({ success: true, data: created, message: "Staff member created" });
    } catch (error) {
      logger.error("Error creating employee:", error);
      const uniqueMessage = employeeUniqueViolationMessage(error);
      if (uniqueMessage) {
        res.status(409).json({ success: false, error: uniqueMessage });
        return;
      }
      const message = error instanceof Error ? error.message : "Failed to create staff member";
      res.status(500).json({ success: false, error: message });
    }
  }

  /**
   * PUT /hrm/staff/:employeeId (updateEmployee): the login (made, edited or retired) first, then the Employee.
   * The e-mail of a staff member with a login does not change here (owner ruling of 18 December 2026).
   */
  @Input({ body: employeeUpdateSchema })
  @Put(STAFF_BY_ID_ROUTE)
  async updateStaffMember(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const parsed = employeeUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const existing = await this.staff.findLive(companyId, req.params.employeeId);
      if (!existing) {
        res.status(404).json({ success: false, error: "Staff member not found" });
        return;
      }

      // The e-mail of a staff member with a login is that login's address: refused before any other check and any write.
      if (parsed.data.email !== undefined && existing.userId) {
        const login = await this.staff.loginEmail(existing.userId);
        if (login !== null && asksForAnotherLoginEmail(parsed.data.email, existing.email, login)) {
          res.status(409).json({ success: false, ...EMAIL_IS_LOGIN_IDENTITY });
          return;
        }
      }

      const loginEnabled = parsed.data.loginEnabled ?? existing.loginEnabled;
      const password = parsed.data.password && parsed.data.password.length > 0 ? parsed.data.password : undefined;

      if (loginEnabled && !password && !existing.userId) {
        res.status(400).json({
          success: false,
          error: PASSWORD_REQUIRED_TO_ENABLE,
        });
        return;
      }

      // undefined = not sent (keep current); null = cleared.
      const email = parsed.data.email !== undefined ? parsed.data.email : existing.email;
      // Asked of a new login only: one that exists has its address, also for an older staff member with no e-mail stored.
      if (loginEnabled && !email && !existing.userId) {
        res.status(400).json({ success: false, error: LOGIN_EMAIL_REQUIRED });
        return;
      }
      if (await this.staff.emailTaken(companyId, email, existing.id)) {
        res.status(409).json({
          success: false,
          error: "A staff member with this email already exists",
        });
        return;
      }

      let normalizedEmployeeCode: string | undefined;
      if (parsed.data.employeeCode !== undefined) {
        normalizedEmployeeCode = normalizeOptionalCode(parsed.data.employeeCode);
        if (await this.staff.codeTaken(companyId, normalizedEmployeeCode, existing.id)) {
          res.status(409).json({
            success: false,
            error: "A staff member with this employee code already exists",
          });
          return;
        }
      }

      const staffRole = parsed.data.role ?? existing.role;
      if (
        this.staff.needsStaffSeat(
          { loginEnabled, role: staffRole },
          {
            loginEnabled: existing.loginEnabled,
            role: existing.role,
            userId: existing.userId,
          },
        ) &&
        !(await this.ensureStaffSeatAvailable(companyId, res))
      ) {
        return;
      }
      const userId = await syncStaffLogin(this.staff, companyId, {
        loginEnabled,
        email,
        fullName: parsed.data.fullName ?? existing.fullName,
        role: staffRole,
        password,
        isActive: parsed.data.isActive ?? existing.isActive,
        existingUserId: existing.userId,
      });

      if (userId && (await this.staff.loginLinkedElsewhere(userId, existing.id))) {
        res.status(409).json({
          success: false,
          error: "This user account is already linked to another staff member",
        });
        return;
      }

      let updated: StaffView = await this.staff.update(existing.id, {
        ...(parsed.data.fullName !== undefined ? { fullName: parsed.data.fullName } : {}),
        ...(parsed.data.email !== undefined ? { email: parsed.data.email } : {}),
        ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
        ...(parsed.data.employeeCode !== undefined
          ? normalizedEmployeeCode !== undefined
            ? { employeeCode: normalizedEmployeeCode }
            : { employeeCode: null }
          : {}),
        ...(parsed.data.role !== undefined ? { role: parsed.data.role } : {}),
        ...(parsed.data.designationId !== undefined ? { designationId: parsed.data.designationId } : {}),
        ...(parsed.data.joiningDate !== undefined ? { joiningDate: parsed.data.joiningDate } : {}),
        ...(parsed.data.dateOfBirth !== undefined ? { dateOfBirth: parsed.data.dateOfBirth } : {}),
        ...(parsed.data.gender !== undefined ? { gender: parsed.data.gender } : {}),
        ...(parsed.data.address !== undefined ? { address: parsed.data.address } : {}),
        ...(parsed.data.emergencyContactName !== undefined ? { emergencyContactName: parsed.data.emergencyContactName } : {}),
        ...(parsed.data.emergencyContactPhone !== undefined ? { emergencyContactPhone: parsed.data.emergencyContactPhone } : {}),
        ...(parsed.data.bankName !== undefined ? { bankName: parsed.data.bankName } : {}),
        ...(parsed.data.bankAccountNumber !== undefined ? { bankAccountNumber: parsed.data.bankAccountNumber } : {}),
        ...(parsed.data.bankAccountName !== undefined ? { bankAccountName: parsed.data.bankAccountName } : {}),
        loginEnabled,
        ...(userId ? { userId } : {}),
        ...(parsed.data.username !== undefined ? { username: parsed.data.username } : {}),
        ...(parsed.data.twoFactorEnabled !== undefined ? { twoFactorEnabled: parsed.data.twoFactorEnabled } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      });

      if (!userId && existing.userId) {
        updated = await this.staff.unlinkLogin(existing.id);
      }

      res.status(200).json({ success: true, data: updated, message: "Staff member updated" });
    } catch (error) {
      if (answeredLastAdministrator(error, res)) return;
      logger.error("Error updating employee:", error);
      const uniqueMessage = employeeUniqueViolationMessage(error);
      if (uniqueMessage) {
        res.status(409).json({ success: false, error: uniqueMessage });
        return;
      }
      const message = error instanceof Error ? error.message : "Failed to update staff member";
      res.status(500).json({ success: false, error: message });
    }
  }

  /** DELETE /hrm/staff/:employeeId (deleteEmployee): soft - the login retired first, then the Employee marked deleted. */
  @Delete(STAFF_BY_ID_ROUTE)
  async deleteStaffMember(@Req() req: Request, @Res() res: Response): Promise<void> {
    try {
      const companyId = getCompanyIdOrRespond(req, res);
      if (!companyId) return;

      const existing = await this.staff.findLive(companyId, req.params.employeeId);
      if (!existing) {
        res.status(404).json({ success: false, error: "Staff member not found" });
        return;
      }

      if (existing.userId) {
        await this.staff.retireLogin(existing.userId);
      }

      await this.staff.markDeleted(existing.id);

      res.status(200).json({ success: true, message: "Staff member deleted" });
    } catch (error) {
      if (answeredLastAdministrator(error, res)) return;
      logger.error("Error deleting employee:", error);
      res.status(500).json({ success: false, error: "Failed to delete staff member" });
    }
  }
}
