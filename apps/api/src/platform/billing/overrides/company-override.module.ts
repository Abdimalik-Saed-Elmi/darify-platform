import { Module, type DynamicModule } from "@nestjs/common";
import {
  COMPANY_OVERRIDE_AUDIT_TRAIL,
  COMPANY_OVERRIDE_LEDGER,
  GRANT_COMPANY_OVERRIDE,
  GrantCompanyOverride,
  READ_COMPANY_OVERRIDES,
  ReadCompanyOverrides,
  REVOKE_COMPANY_OVERRIDE,
  RevokeCompanyOverride,
  type CompanyOverrideAuditTrail,
  type CompanyOverrideLedger,
} from "./application/company-overrides";
import { ServiceCompanyOverrideLedger } from "./infrastructure/service.company-override-ledger";
import { AuditLogCompanyOverrideTrail } from "./infrastructure/audit-log.company-override-trail";
import { CompanyOverrideController } from "./presentation/company-override.controller";

/**
 * THE COMPANY OVERRIDES MODULE (billing), issue #153 - the shape of the Building module (src/business/core/building).
 * It wires its own layers: the controller (presentation) gets the application services by token, never an
 * infrastructure class; each service gets its ports bound here to the infrastructure that implements them.
 *
 * The module registers the routes and nothing in front of them: the guard chain (authenticate,
 * authorize(GLOBAL_ADMIN)) is the composition root's, as src/routes/global/index.ts - not the controller - owned it.
 */
@Module({})
export class CompanyOverrideModule {
  static register(): DynamicModule {
    return {
      module: CompanyOverrideModule,
      controllers: [CompanyOverrideController],
      providers: [
        { provide: COMPANY_OVERRIDE_LEDGER, useClass: ServiceCompanyOverrideLedger },
        { provide: COMPANY_OVERRIDE_AUDIT_TRAIL, useClass: AuditLogCompanyOverrideTrail },
        {
          provide: GRANT_COMPANY_OVERRIDE,
          useFactory: (l: CompanyOverrideLedger, a: CompanyOverrideAuditTrail) => new GrantCompanyOverride(l, a),
          inject: [COMPANY_OVERRIDE_LEDGER, COMPANY_OVERRIDE_AUDIT_TRAIL],
        },
        {
          provide: REVOKE_COMPANY_OVERRIDE,
          useFactory: (l: CompanyOverrideLedger, a: CompanyOverrideAuditTrail) => new RevokeCompanyOverride(l, a),
          inject: [COMPANY_OVERRIDE_LEDGER, COMPANY_OVERRIDE_AUDIT_TRAIL],
        },
        { provide: READ_COMPANY_OVERRIDES, useFactory: (l: CompanyOverrideLedger) => new ReadCompanyOverrides(l), inject: [COMPANY_OVERRIDE_LEDGER] },
      ],
    };
  }
}
