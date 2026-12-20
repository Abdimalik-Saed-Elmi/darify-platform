export type DesignationRow = {
  id: string;
  name: string;
  code?: string | null;
  description?: string | null;
  isActive: boolean;
  isDeleted: boolean;
};

export type AllowanceRow = {
  id: string;
  name: string;
  code?: string | null;
  type: "FIXED_AMOUNT";
  amount: number;
  isTaxable: boolean;
  description?: string | null;
  isActive: boolean;
  isDeleted: boolean;
};

export type DeductionRow = AllowanceRow;

export type EmployeeRow = {
  id: string;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  employeeCode?: string | null;
  joiningDate?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  address?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankAccountName?: string | null;
  loginEnabled: boolean;
  username?: string | null;
  twoFactorEnabled: boolean;
  isActive: boolean;
  designationId?: string | null;
  designation?: { id: string; name: string; code?: string | null } | null;
  userId?: string | null;
  /** The staff member's login, when there is one. */
  user?: { id: string; email: string; isActive: boolean; lastLogin?: string | null } | null;
};

export type SalaryStructureRow = {
  id: string;
  basicSalary: number;
  grossSalary: number;
  effectiveFrom: string;
  effectiveTo?: string | null;
  notes?: string | null;
  isActive: boolean;
  employeeId: string;
  employee?: { id: string; fullName: string; employeeCode?: string | null };
  allowances?: { allowance: AllowanceRow }[];
  deductions?: { deduction: DeductionRow }[];
};

export type AdvanceRow = {
  id: string;
  amount: number;
  remainingBalance: number;
  requestDate: string;
  repaymentType: "LUMP_SUM";
  reason?: string | null;
  status: string;
  employee?: { id: string; fullName: string; employeeCode?: string | null };
  account?: { id: string; name: string; code?: string | null };
};

export type PayrollRow = {
  id: string;
  year: number;
  month: number;
  payDate: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  _count?: { lines: number; payslips: number };
  lines?: PayrollLineRow[];
};

export type PayrollLineRow = {
  id: string;
  basicSalary: number;
  grossSalary: number;
  totalAllowances: number;
  totalDeductions: number;
  advanceDeduction: number;
  netSalary: number;
  status?: string;
  paidAt?: string | null;
  account?: { id: string; name: string; code?: string | null; type?: string } | null;
  allowanceBreakdown?: { id: string; name: string; amount: number }[];
  deductionBreakdown?: { id: string; name: string; amount: number }[];
  employee?: { id: string; fullName: string; employeeCode?: string | null };
  payroll?: PayrollRow;
  payslip?: { id: string } | null;
};

export type PayrollLineDetail = PayrollLineRow & {
  payroll: PayrollRow;
};

export type PayslipRow = {
  id: string;
  basicSalary: number;
  grossSalary: number;
  totalAllowances: number;
  totalDeductions: number;
  advanceDeduction: number;
  netSalary: number;
  allowanceBreakdown?: { id: string; name: string; amount: number }[];
  deductionBreakdown?: { id: string; name: string; amount: number }[];
  createdAt: string;
  employee?: {
    id: string;
    fullName: string;
    employeeCode?: string | null;
    designation?: { name: string } | null;
  };
  payroll?: {
    id: string;
    year: number;
    month: number;
    payDate: string;
    periodStart: string;
    periodEnd: string;
  };
};

export type AccountOption = {
  id: string;
  name: string;
  code?: string | null;
  balance?: number;
  type?: string;
};
