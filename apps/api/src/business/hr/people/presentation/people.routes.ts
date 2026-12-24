/**
 * The paths NestJS serves for HRM people, written ONCE (issue #214, P2-17). The controller registers them and the
 * composition root (src/routes/nest/binders/hr-people.ts) puts the admin mount's legacy guard chain in front of exactly
 * these paths, so a path cannot be served without its guards by being spelt twice:
 *
 *   /admin/hrm/designations, /admin/hrm/designations/:designationId   the admin mount's guards
 *   /admin/hrm/staff, /admin/hrm/staff/:employeeId                     the admin mount's guards
 *
 * (src/routes/admin/hrm/Hrm.Routes.ts, mounted by src/routes/admin/index.ts as adminRoutes.use("/hrm", hrmRoutes) -
 * no pm write gate, admin mount only.) Allowances, deductions, salary structures and
 * advances are src/business/hr/salary-setup's (ADR-060); payrolls and payslips are src/business/hr/payroll's.
 */
export const DESIGNATIONS_ROUTE = "api/v1/admin/hrm/designations";
export const DESIGNATION_BY_ID_ROUTE = "api/v1/admin/hrm/designations/:designationId";
export const STAFF_ROUTE = "api/v1/admin/hrm/staff";
export const STAFF_BY_ID_ROUTE = "api/v1/admin/hrm/staff/:employeeId";
