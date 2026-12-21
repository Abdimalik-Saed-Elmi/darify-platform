import { z } from "zod";
// Payroll money (salaries, allowances, deductions, advances) is in cents: more than two decimals is refused 400 by the
// shared money rule, never rounded (strictMoneyAround).
import { strictMoneyAround } from "@/validation/admin/unit-type/UnitTypeValidation";
import { passwordSchema } from "@/lib/password-rules";

const statusActiveSchema = z.boolean().optional();

export const designationCreateSchema = z.object({
  name: z.string().min(1),
  code: z.string().optional(),
  description: z.string().optional(),
  isActive: statusActiveSchema,
});

export const designationUpdateSchema = designationCreateSchema.partial();

export const allowanceCreateSchema = z.object({
  name: z.string().min(1),
  code: z.string().optional(),
  type: z.literal("FIXED_AMOUNT").default("FIXED_AMOUNT"),
  amount: strictMoneyAround(z.coerce.number().nonnegative()),
  isTaxable: z.boolean().optional(),
  description: z.string().optional(),
  isActive: statusActiveSchema,
});

export const allowanceUpdateSchema = allowanceCreateSchema.partial();

export const deductionCreateSchema = allowanceCreateSchema;
export const deductionUpdateSchema = allowanceUpdateSchema;

export const salaryStructureCreateSchema = z.object({
  employeeId: z.string().min(1),
  basicSalary: strictMoneyAround(z.coerce.number().positive()),
  allowanceIds: z.array(z.string()).default([]),
  deductionIds: z.array(z.string()).default([]),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().optional().nullable(),
  notes: z.string().optional(),
  isActive: statusActiveSchema,
});

/**
 * An edit keeps what it does not name: the lists have no default here (a `.default([])` would survive `.partial()`
 * and turn "not sent" into "none", taking every allowance and deduction off the structure).
 */
export const salaryStructureUpdateSchema = salaryStructureCreateSchema
  .omit({ employeeId: true, allowanceIds: true, deductionIds: true })
  .partial()
  .extend({
    employeeId: z.string().min(1).optional(),
    allowanceIds: z.array(z.string()).optional(),
    deductionIds: z.array(z.string()).optional(),
  });

export const advanceCreateSchema = z.object({
  employeeId: z.string().min(1),
  accountId: z.string().min(1),
  amount: strictMoneyAround(z.coerce.number().positive()),
  requestDate: z.coerce.date(),
  repaymentType: z.literal("LUMP_SUM").default("LUMP_SUM"),
  reason: z.string().optional(),
});

/**
 * Employee email is optional: blank/whitespace normalises to null (clears it on
 * update), any other value is trimmed and must be a valid email. Omitted = keep.
 * It is required only when the Employee has login access (the login signs in by
 * email) — enforced in the controller since on update it depends on the record.
 */
const optionalEmployeeEmailSchema = z
  .preprocess(
    (v) => (typeof v === "string" ? v.trim() || null : v),
    z.string().email().nullable(),
  )
  .optional();

export const employeeCreateSchema = z.object({
  fullName: z.string().min(1),
  email: optionalEmployeeEmailSchema,
  phone: z.string().optional(),
  role: z.enum(["ADMIN", "MANAGER", "PROPERTY_OWNER", "TENANT"]).optional(),
  employeeCode: z.string().optional(),
  designationId: z.string().optional().nullable(),
  joiningDate: z.coerce.date().optional().nullable(),
  dateOfBirth: z.coerce.date().optional().nullable(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional().nullable(),
  address: z.string().optional(),
  emergencyContactName: z.string().optional(),
  emergencyContactPhone: z.string().optional(),
  bankName: z.string().optional(),
  bankAccountNumber: z.string().optional(),
  bankAccountName: z.string().optional(),
  loginEnabled: z.boolean().optional(),
  username: z.string().optional(),
  password: passwordSchema.optional(),
  isActive: z.boolean().optional(),
  twoFactorEnabled: z.boolean().optional(),
});

export const employeeUpdateSchema = employeeCreateSchema
  .partial()
  .extend({
    password: passwordSchema.optional().or(z.literal("")),
  });

export const payrollCreateSchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  month: z.coerce.number().int().min(1).max(12),
  payDate: z.coerce.date(),
  periodStart: z.coerce.date(),
  periodEnd: z.coerce.date(),
  employeeIds: z.array(z.string().min(1)).min(1),
});

const breakdownItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  amount: strictMoneyAround(z.coerce.number().min(0)),
});

export const payrollLineUpdateSchema = z.object({
  basicSalary: strictMoneyAround(z.coerce.number().min(0)),
  advanceDeduction: strictMoneyAround(z.coerce.number().min(0).optional()),
  allowanceBreakdown: z.array(breakdownItemSchema),
  deductionBreakdown: z.array(breakdownItemSchema),
});

export const payrollUpdateSchema = z.object({
  payDate: z.coerce.date().optional(),
  periodStart: z.coerce.date().optional(),
  periodEnd: z.coerce.date().optional(),
});

export const paySalarySchema = z.object({
  accountId: z.string().min(1),
});

export const bulkProcessPayrollSchema = z.object({
  lineIds: z.array(z.string().min(1)).optional(),
});

export const bulkPaySalarySchema = z.object({
  accountId: z.string().min(1),
  lineIds: z.array(z.string().min(1)).optional(),
});
