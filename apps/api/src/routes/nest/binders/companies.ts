import { RequestMethod } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import type express from "express";
import { undecodableParamOf } from "@/gateway/undecodable-param";
import { authorize } from "@/middlewares/auth";
import { validateUploadedFileContent } from "@/middlewares/fileContentValidation";
import { companyDocumentsUpload } from "@/middlewares/uploadMiddleware";
import { CompaniesModule } from "@/platform/companies/companies.module";
import {
  COMPANIES_ANALYTICS_ROUTE,
  COMPANIES_ROUTE,
  COMPANY_ANALYTICS_ROUTE,
  COMPANY_BRANCHES_ROUTE,
  COMPANY_DELETE_ROUTE,
  COMPANY_DOCUMENT_ROUTE,
  COMPANY_LOGO_ROUTE,
  COMPANY_REPORT_ROUTE,
  COMPANY_ROUTE,
  COMPANY_SETUP_ROUTE,
  COMPANY_STATUS_ROUTE,
  COMPANY_TIME_ZONES_ROUTE,
  COMPANY_UPDATE_ROUTE,
} from "@/platform/companies/presentation/companies.routes";
import { COMPANY_TIME_ZONE_PORTS } from "@/routes/company-time-zone.ports";
import type { AreaBinder } from "./index";

const { DELETE, GET, PATCH, POST, PUT } = RequestMethod;

/**
 * PLATFORM STAFF'S COMPANIES (ADR-060, lane 4): /global/company behind the global mount's guards. The four routes that take files
 * (setup, update, the logo and a document) have the upload and its content check after them, as their router did.
 */
export const companiesBinder: AreaBinder = {
  area: "lane 4: platform staff's Companies",
  modules: () => [CompaniesModule.register(COMPANY_TIME_ZONE_PORTS)],
  bind(ctx) {
    const upload = ctx.legacyChain([ctx.authn, authorize(UserRole.GLOBAL_ADMIN), companyDocumentsUpload, validateUploadedFileContent] as express.RequestHandler[]);

    // An id that does not decode is refused after the mount's guards and before the upload, as Express refused it.
    ctx.gateway.use(
      undecodableParamOf(ctx.chains.global, [
        COMPANY_ROUTE,
        COMPANY_UPDATE_ROUTE,
        COMPANY_LOGO_ROUTE,
        COMPANY_DOCUMENT_ROUTE,
        COMPANY_DELETE_ROUTE,
        COMPANY_STATUS_ROUTE,
        COMPANY_REPORT_ROUTE,
        COMPANY_ANALYTICS_ROUTE,
        COMPANY_BRANCHES_ROUTE,
      ]),
    );
    ctx.consumer.apply(upload).forRoutes(
      { path: COMPANY_SETUP_ROUTE, method: POST },
      { path: COMPANY_UPDATE_ROUTE, method: PUT },
      { path: COMPANY_LOGO_ROUTE, method: POST },
      { path: COMPANY_DOCUMENT_ROUTE, method: POST },
    );
    ctx.consumer.apply(ctx.chains.global).forRoutes(
      { path: COMPANY_TIME_ZONES_ROUTE, method: GET },
      { path: COMPANIES_ROUTE, method: GET },
      { path: COMPANY_ROUTE, method: GET },
      { path: COMPANY_DELETE_ROUTE, method: DELETE },
      { path: COMPANY_STATUS_ROUTE, method: PATCH },
      { path: COMPANY_REPORT_ROUTE, method: GET },
      { path: COMPANY_ANALYTICS_ROUTE, method: GET },
      { path: COMPANIES_ANALYTICS_ROUTE, method: GET },
      { path: COMPANY_BRANCHES_ROUTE, method: GET },
      { path: COMPANY_BRANCHES_ROUTE, method: PUT },
    );
  },
};
