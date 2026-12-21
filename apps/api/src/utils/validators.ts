/**
 * Validate email format
 */
export const validateEmail = (email: string): boolean => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  return emailRegex.test(email)
}

/**
 * Validate phone format (at least 7 characters with numbers, spaces, +, -, or parentheses)
 */
export const validatePhone = (phone: string): boolean => {
  const phoneRegex = /^[0-9\s\-\+\(\)]{7,}$/
  return phoneRegex.test(phone)
}

/**
 * Validate if string is not empty
 */
export const validateNotEmpty = (value: string): boolean => {
  return value?.trim().length > 0
}

/**
 * Validate if number is positive
 */
export const validatePositiveNumber = (value: number): boolean => {
  return typeof value === 'number' && value > 0
}

/**
 * Validate date format (ISO string or Date object)
 */
export const validateDate = (value: any): boolean => {
  const date = new Date(value)
  return date instanceof Date && !isNaN(date.getTime())
}

/**
 * Validate enum value
 */
export const validateEnum = (value: string, enumValues: string[]): boolean => {
  return enumValues.includes(value)
}

/**
 * Validate if value is valid loyalty number format
 */
export const validateLoyaltyNumber = (value: string): boolean => {
  return value?.trim().length > 0 && value.trim().length <= 50
}

/** Treat null, undefined, and blank strings as "no code". */
export function normalizeOptionalCode(
  value?: string | null,
): string | undefined {
  if (value == null) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** Strip empty code so Prisma omits the field instead of storing `""`. */
export function withOptionalCode<T extends { code?: string | null }>(
  data: T,
): Omit<T, "code"> & { code?: string } {
  const { code, ...rest } = data;
  const normalized = normalizeOptionalCode(code);
  return normalized !== undefined ? { ...rest, code: normalized } : rest;
}

type CompanyCodeModel = {
  findFirst(args: {
    where: {
      companyId: string;
      code: string;
      isDeleted: boolean;
      id?: { not: string };
    };
    select: { id: true };
  }): Promise<{ id: string } | null>;
};

/** App-level uniqueness — only enforced when a non-empty code is provided. */
export async function hasDuplicateCompanyCode(
  model: CompanyCodeModel,
  companyId: string,
  code: string | undefined | null,
  excludeId?: string,
): Promise<boolean> {
  const normalized = normalizeOptionalCode(code);
  if (!normalized) return false;

  const existing = await model.findFirst({
    where: {
      companyId,
      code: normalized,
      isDeleted: false,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  });
  return existing !== null;
}

export function isPrismaUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: string }).code === "P2002"
  );
}

type EmployeeDuplicateModel = {
  findFirst(args: {
    where: {
      companyId: string;
      isDeleted: boolean;
      email?: string;
      employeeCode?: string;
      userId?: string;
      id?: { not: string };
    };
    select: { id: true };
  }): Promise<{ id: string } | null>;
};

/** App-level uniqueness — only enforced when a non-empty email is provided. */
export async function hasDuplicateEmployeeEmail(
  model: EmployeeDuplicateModel,
  companyId: string,
  email: string | null | undefined,
  excludeId?: string,
): Promise<boolean> {
  const normalized = email?.trim();
  if (!normalized) return false;

  const existing = await model.findFirst({
    where: {
      companyId,
      email: normalized,
      isDeleted: false,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  });
  return existing !== null;
}

/** App-level uniqueness — only enforced when a non-empty employee code is provided. */
export async function hasDuplicateEmployeeCode(
  model: EmployeeDuplicateModel,
  companyId: string,
  employeeCode: string | undefined | null,
  excludeId?: string,
): Promise<boolean> {
  const normalized = normalizeOptionalCode(employeeCode);
  if (!normalized) return false;

  const existing = await model.findFirst({
    where: {
      companyId,
      employeeCode: normalized,
      isDeleted: false,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  });
  return existing !== null;
}

type EmployeeUserIdModel = {
  findFirst(args: {
    where: {
      isDeleted: boolean;
      userId: string;
      id?: { not: string };
    };
    select: { id: true };
  }): Promise<{ id: string } | null>;
};

/** App-level uniqueness — only enforced when linking a user account. */
export async function hasDuplicateEmployeeUserId(
  model: EmployeeUserIdModel,
  userId: string,
  excludeId?: string,
): Promise<boolean> {
  const existing = await model.findFirst({
    where: {
      isDeleted: false,
      userId,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true },
  });
  return existing !== null;
}

export function employeeUniqueViolationMessage(error: unknown): string | null {
  if (!isPrismaUniqueViolation(error)) return null;

  // A list of fields on PostgreSQL, the name of the index on MongoDB.
  const target = (error as { meta?: { target?: string[] | string } }).meta?.target;
  const fields = Array.isArray(target) ? target.join("_") : (target ?? "");

  if (fields.includes("email")) {
    return "A staff member with this email already exists";
  }
  if (fields.includes("employeeCode")) {
    return "A staff member with this employee code already exists";
  }
  if (fields.includes("userId")) {
    return "This user account is already linked to another staff member";
  }

  return "A staff member with this data already exists";
}
