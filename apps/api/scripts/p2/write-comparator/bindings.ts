/*
 * P2-02 (issue #100) - WHAT A ROUTE MUST BE COMPARED ON, PINNED IN CODE, NOT IN ITS SCENARIO FILE.
 *
 * A scenario file says what requests to send. It does NOT get to say what they must cover, which
 * inventory names the route's model set, or which routes it may also call: a file that attested its
 * own coverage could drop a branch by deleting a tag. So, per route, this file pins:
 *
 *   - the scenario file, and the inventory (P2-01's pinned inventory.json, one constant for all routes);
 *   - the REQUIRED COVER TAGS, derived where the code can be read:
 *       guard:authenticate:<CODE>      every `code: '...'` src/middlewares/auth.ts answers from
 *                                      verifyTokenAndLoadActiveUser and authenticate (read from the file)
 *       guard:writable-company:<REASON> every `reason: "..."` src/utils/company-access.ts can make read-only
 *       guard:role:<ROLE>               every UserRole (the generated client's enum) the route's
 *                                      authorize(...) does not admit - the admitted roles are checked
 *                                      against the router file's own text
 *       validation:<field>:missing / :wrong-type / :too-short, validation:body:not-an-object
 *                                      read off the route's zod schema itself
 *     plus the handler's own branches, named here by hand with the line that makes each;
 *   - EXCLUSIONS, each with its reason (and, where a scenario pins the behaviour instead, its name);
 *   - the AUXILIARY requests a scenario may send to another route, each with why.
 *
 * run.ts takes the route's binding from here; a scenario's `covers` tags only count when the scenario
 * was answered as the tag demands (see tagMet in run.ts).
 */
import fs from "fs";
import path from "path";
import { z } from "zod";
import { UserRole } from "@prisma/client";
import {
  buildingCreateSchema,
  buildingUpdateSchema,
  bulkUnitCreateSchema,
  facilityBulkCreateSchema,
  maintenanceCompanyCreateSchema,
  maintenanceCreateSchema,
  maintenanceUpdateSchema,
  facilityCompanyCreateSchema,
  facilityUpdateSchema,
  unitCreateSchema,
  unitUpdateSchema,
} from "@/validation/admin/building/BuildingValidation";
import { personRecordSchema } from "@/validation/admin/person/PersonValidation";
import { pmBuildingOwnerSchema } from "@/business/pm/building-attachment.validation";
import { changeCommitteeSchema, changeSharedPartsSchema, updateAssocBuildingAttachmentSchema } from "@/validation/admin/association/BuildingAttachmentValidation";
import { buildingAttachmentEndSchema, inventoryAttachSchema, inventoryDetachSchema } from "@/business/sales/sales.validation";
import {
  buildingTitleChainSchema,
  buildingTitleEvidenceSchema,
  titleChainCreateSchema,
  titleChainUpdateSchema,
  titleEvidenceCreateSchema,
  titleLinkCreateSchema,
} from "@/validation/admin/sales/TitleValidation";
import { bulkAssignUnitTypeSchema, unitTypeBulkCreateSchema, unitTypeCreateSchema, unitTypeUpdateSchema } from "@/validation/admin/unit-type/UnitTypeValidation";
import { accountCreateSchema, accountOpeningBalanceSchema, accountUpdateSchema, bankDepositCreateSchema, invoiceSendReminderSchema, paymentMethodCreateSchema, paymentMethodUpdateSchema } from "@/validation/admin/financial/FinancialValidation";
import { grantOverrideSchema, revokeOverrideSchema } from "@/validation/global/subscription/OverrideValidation";
import {
  applyPromoSchema,
  bulkPlanFeaturesSchema,
  changePricingSchema,
  createFeatureDefSchema,
  createPlanSchema,
  createPromoCodeSchema,
  movePlanVersionSchema,
  updateFeatureDefSchema,
  updatePlanSchema,
  updatePromoCodeSchema,
} from "@/validation/global/subscription/SubscriptionValidation";
import { tenantBulkImportSchema, tenantCreateSchema, tenantCreateUserSchema, tenantUpdateSchema } from "@/validation/admin/tenant/TenantValidation";
import { emailSettingsPutSchema, emailSettingsTestSchema } from "@/validation/admin/setting/EmailSettingsValidation";
import { createEmailTemplateSchema, previewEmailTemplateSchema, updateEmailTemplateSchema } from "@/validation/admin/setting/EmailTemplateValidation";
import { smsSettingsPutSchema, smsSettingsSendTestSchema, smsSettingsTestSchema } from "@/validation/admin/setting/SmsSettingsValidation";
import { whatsAppSettingsSendTestSchema, whatsAppWebEnabledSchema } from "@/validation/admin/setting/WhatsAppSettingsValidation";
import { scheduleDemoMessageSchema } from "@/validation/admin/setting/JobDemoValidation";
import { designationCreateSchema, designationUpdateSchema, employeeCreateSchema, employeeUpdateSchema } from "@/validation/admin/hrm/HrmValidation";
import { ownershipCreateSchema, ownershipUpdateSchema } from "@/validation/admin/unit/OwnershipValidation";
import { ownerBulkAssignSchema, unitAssignmentUpsertSchema, unitFeeSettingsUpsertSchema } from "@/validation/admin/owner/OwnerFinanceValidation";
import { ownerBootstrapSchema } from "@/validation/admin/owner/OwnerValidation";
import { unitHandoverSchema } from "@/validation/admin/unit/UnitHandoverValidation";

const API_ROOT = path.resolve(__dirname, "..", "..", "..");
export const INVENTORY = "scripts/p2/core-writes/inventory.json";

export type Exclusion = { reason: string; pinnedBy?: string };
export type Binding = {
  route: string;
  scenarios: string;
  /** The roles the route's authorize(...) admits, and where that is written. */
  admits: { roles: string[]; file: string; text: string };
  /** The route's request-body schema, or null for a route that reads no body (#134: DELETE). */
  zod: z.ZodTypeAny | null;
  handlerBranches: Record<string, string>;
  exclusions: Record<string, Exclusion>;
  auxiliary: Record<string, string>;
};

const BINDINGS_CONFIG_ERROR: Exclusion = { reason: "answered only when JWT_SECRET_KEY is unset at boot - an arm without a secret cannot mint the tokens every other scenario needs; it is a deployment state, not a request" };

export const BINDINGS: Record<string, Binding> = {
  "POST /api/v1/admin/facilities": {
    route: "POST /api/v1/admin/facilities",
    scenarios: "scripts/p2/write-comparator/scenarios-admin-facilities.json",
    admits: { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" },
    zod: facilityCompanyCreateSchema,
    handlerBranches: {
      "handler:2xx": "createCompanyFacility answers 201 (FacilityCompanyController.ts)",
      "handler:unique-violation-409": "P2002 on @@unique([companyId, name]) answers 409 (isUniqueConstraintViolation)",
      "handler:audit-write-fails-after-row": "prisma.facility.create, THEN createAuditLog, no transaction: a failing audit write leaves the row and answers 500",
      "handler:text-is-sanitised": "sanitizeAll (legacy-express-app.ts) rewrites HTML-significant characters before the handler stores them",
    },
    exclusions: {
      "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR,
    },
    auxiliary: {
      "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED",
    },
  },
  ...facilityBindingsOnBothMounts(),
  ...buildingToggleStatusBindings(),
  ...buildingDeleteBindings(),
  ...buildingPutBindings(),
  /*
   * #134 made :param routes comparable; #104 ports PUT and DELETE /facilities/:facilityId on both mounts, so
   * their scenario files are now the gate files: every derived cover tag has its scenario.
   */
  ...facilityByIdBindingsOnBothMounts(),
  ...personBindings(),
  ...buildingPictureUploadBindings(),
  ...unitTypeBindings(),
  ...unitBindings(),
  ...buildingRegistrationBindings(),
  ...companyOverrideBindings(),
  ...businessDoorBindings(),
  ...maintenanceBindings(),
  ...salesTitleBindings(),
  ...referenceListBindings(),
  ...cashAndBankBindings(),
  ...platformCatalogueBindings(),
  ...tenantBindings(),
  ...staffBindings(),
  ...ownershipBindings(),
  ...settingsABindings(),
  ...invoiceBindings(),
  ...settingsBBindings(),
};

/*
 * #221 (P2-18): COMPANY SETTINGS A - THE E-MAIL, E-MAIL TEMPLATE, SMS AND WHATSAPP SETTINGS' FIFTEEN WRITES, admin mount
 * only, behind the mount's own chain (no pm gate). Both arms run with scripts/p2/fake-providers (fake-providers.cjs): no
 * provider is called and no credential is real.
 *
 * WHAT THIS COMPARATOR CANNOT COMPARE, each excluded by name and held by src/gateway/company-settings-a-handover.test.ts
 * and on real PostgreSQL by src/platform/company-settings/infrastructure/prisma-company-settings.postgres.test.ts:
 *   - a write that ENCRYPTS a credential (PUT /email with a key, every PUT /sms): AES-GCM under a random IV, and a first
 *     PUT /sms makes a random webhook secret - never the same bytes on two arms. PUT /email's other writes run here on a
 *     stored credential a setup edit puts in (one fixed IV, encrypted under the harness's fake key);
 *   - every write of a CompanyWhatsAppSettings row: webClientId is "company_<the Company's id>", and the frozen judge
 *     names an id inside a string only as a colon-separated segment (R3). The fixture holds no such row, so the refusals
 *     and the unlink of nothing run here.
 */
function settingsABindings(): Record<string, Binding> {
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const handover = (what: string): Exclusion => ({ reason: `${what}; held by src/gateway/company-settings-a-handover.test.ts` });
  const noDelta = (pinnedBy: string): Exclusion => ({ reason: "run.ts tagMet's 2xx kind needs a row delta, and this route writes NOTHING (observed, core-writes set settings-a)", pinnedBy });
  const ENCRYPTS = "it encrypts a credential under a random IV, never the same bytes on two arms";
  const CLIENT_ID = "the CompanyWhatsAppSettings row holds webClientId company_<the Company's id>, an id the frozen judge cannot name inside a string";
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const S = "/api/v1/admin/settings";
  const at = (controller: string) => `${controller} at the pinned ref; the NestJS controllers of src/platform/company-settings at HEAD`;
  const E = at("EmailSettingsController.ts"), T = at("EmailTemplateController.ts"), M = at("SmsSettingsController.ts"), W = at("WhatsAppSettingsController.ts");
  const out: Record<string, Binding> = {};
  const bind = (route: string, file: string, zod: z.ZodTypeAny | null, branches: Record<string, string>, exclusions: Record<string, Exclusion>, auxiliary: Record<string, string> = LOGOUT) => {
    out[route] = {
      route,
      scenarios: `scripts/p2/write-comparator/${file}`,
      admits: ADMIN,
      zod,
      handlerBranches: branches,
      exclusions: { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR, ...exclusions },
      auxiliary,
    };
  };
  const arrayIsEmpty = (pinnedBy: string): Exclusion => ({
    reason: "every field of the schema is optional and sanitizeAll turns an array body into an object: it parses as an EMPTY body on both arms (Express behaviour, kept), so the 400 the tag reads is not the parse's",
    pinnedBy,
  });

  bind(`PUT ${S}/email`, "scenarios-admin-settings-email-put.json", emailSettingsPutSchema, {
    "handler:2xx": `updateSettings saves the row, verifies the key and stamps emailLastVerifiedAt (${E})`,
    "handler:saved-before-verified-400": "the provider refuses the stored key: 400 with its message, and the fields sent are ALREADY saved",
    "handler:no-key-400": "no key stored and none sent: 400 'Resend API key is required', and the fields sent are ALREADY saved",
    "handler:2xx-new-key": "a key in the body is stored encrypted",
  }, {
    "validation:body:not-an-object": arrayIsEmpty("an-array-body-is-read-as-an-empty-body"),
    "handler:saved-before-verified-400": noTag("a handler 400 that leaves a write", "save-then-the-key-is-refused"),
    "handler:no-key-400": noTag("a handler 400 that leaves a write", "save-then-no-key"),
    "handler:2xx-new-key": handover(ENCRYPTS),
  });
  bind(`POST ${S}/email/test`, "scenarios-admin-settings-email-test.json", emailSettingsTestSchema, {
    "handler:2xx": `testEmail verifies the key, sends and stamps emailLastVerifiedAt (${E})`,
    "handler:incomplete-400": "no key or no from address: 400 'Complete Resend settings ...', nothing sent",
    "handler:provider-refuses-400": "the provider refuses the key or the e-mail: 400 with its message, nothing written",
  }, {
    "handler:incomplete-400": noTag("a handler 400", "refuse-incomplete-settings"),
    "handler:provider-refuses-400": noTag("a handler 400", "refuse-when-the-provider-refuses"),
  });

  const makeTemplate = { ...LOGOUT, [`POST ${S}/email-templates`]: "creates the template the scenario then addresses" };
  bind(`POST ${S}/email-templates`, "scenarios-admin-settings-email-templates-post.json", createEmailTemplateSchema, {
    "handler:2xx": `createTemplate answers 201 after it writes one EmailTemplate, switching the active one of its type off first when activate is sent (${T})`,
    "handler:defaults-made-first": "a Company with no template gets the three defaults first (ensureDefaultEmailTemplates)",
  }, {
    "handler:defaults-made-first": handover("the fixture Company has its templates, and no route deletes a default"),
  });
  bind(`POST ${S}/email-templates/preview`, "scenarios-admin-settings-email-templates-preview.json", previewEmailTemplateSchema, {
    "handler:2xx": `previewTemplate renders the text with sample values and writes nothing (${T})`,
  }, { "handler:2xx": noDelta("preview-with-sample-values") });
  bind(`PUT ${S}/email-templates/:id`, "scenarios-admin-settings-email-templates-put.json", null, {
    "handler:2xx": `updateTemplate answers 200 after it writes the fields sent (${T})`,
    "handler:nothing-sent-400": "updateEmailTemplateSchema's refine: no field sent is a 400 with an EMPTY fieldErrors (the schema is a refined object, so its tags are these scenarios')",
    "handler:wrong-type-400": "a field that is not text: 400 naming it",
    "handler:not-found-404": "no template of the Company has the id: 404 (read AFTER the zod parse)",
  }, {
    "handler:nothing-sent-400": noTag("a handler 400", "refuse-nothing-sent"),
    "handler:wrong-type-400": noTag("a refined schema's 400", "refuse-fields-of-the-wrong-type"),
    "handler:not-found-404": noTag("a handler 404", "refuse-not-a-template"),
  }, makeTemplate);
  bind(`POST ${S}/email-templates/:id/activate`, "scenarios-admin-settings-email-templates-activate.json", null, {
    "handler:2xx": `activateTemplate switches the other active template of the type off and this one on, one transaction (${T})`,
    "handler:not-found-404": "no template of the Company has the id: 404",
  }, { "handler:not-found-404": noTag("a handler 404", "refuse-not-a-template") }, makeTemplate);
  bind(`POST ${S}/email-templates/:id/restore-default`, "scenarios-admin-settings-email-templates-restore.json", null, {
    "handler:2xx": `restoreTemplate rewrites a default's name, subject and body (${T})`,
    "handler:not-found-404": "no template of the Company has the id: 404",
    "handler:not-a-default-400": "the Company's own template: 400 'Only default templates can be restored'",
  }, {
    "handler:not-found-404": noTag("a handler 404", "refuse-not-a-template"),
    "handler:not-a-default-400": noTag("a handler 400", "refuse-a-template-of-its-own"),
  }, makeTemplate);
  bind(`DELETE ${S}/email-templates/:id`, "scenarios-admin-settings-email-templates-delete.json", null, {
    "handler:2xx": `removeTemplate REMOVES the row (a hard delete, Express behaviour kept) (${T})`,
    "handler:not-found-404": "no template of the Company has the id: 404",
    "handler:a-default-400": "a default template: 400 'Default templates cannot be deleted'",
    "handler:the-active-400": "the active template of its type: 400 'Activate another template before deleting the active one'",
  }, {
    "handler:not-found-404": noTag("a handler 404", "refuse-not-a-template"),
    "handler:a-default-400": noTag("a handler 400", "refuse-a-default"),
    "handler:the-active-400": noTag("a handler 400", "refuse-the-active-one"),
  }, makeTemplate);

  bind(`PUT ${S}/sms`, "scenarios-admin-settings-sms-put.json", smsSettingsPutSchema, {
    "handler:2xx": `putSmsSettings checks the credentials with the provider, then writes the row, the password encrypted (${M})`,
    "handler:provider-refuses-500": "the provider refuses the credentials: 500 with its message (Express behaviour, kept), nothing written",
  }, {
    "validation:body:not-an-object": { reason: "an array body parses as an EMPTY edit, which re-checks the STORED credential: on the fixture that is one the harness key cannot decrypt, a 500 the judge never reads as identical (R1); held by src/gateway/company-settings-a-handover.test.ts" },
    "handler:2xx": handover(ENCRYPTS),
    "handler:provider-refuses-500": handover("R1: the judge never reads an undeclared 5xx on both arms as identical"),
  });
  bind(`POST ${S}/sms/test`, "scenarios-admin-settings-sms-test.json", smsSettingsTestSchema, {
    "handler:2xx": `postSmsSettingsTest asks the provider for a token and writes nothing (${M})`,
    "handler:provider-refuses-400": "the provider refuses the credentials: 400 with its message",
  }, {
    "validation:body:not-an-object": { reason: "an array body parses as an EMPTY body, which tests the STORED credential; held by src/gateway/company-settings-a-handover.test.ts" },
    "handler:2xx": noDelta("test-the-credentials-sent"),
    "handler:provider-refuses-400": noTag("a handler 400", "refuse-when-the-provider-refuses"),
  });
  bind(`POST ${S}/sms/send-test`, "scenarios-admin-settings-sms-send-test.json", smsSettingsSendTestSchema, {
    "handler:2xx": `postSmsSettingsSendTest sends one SMS from the stored sender id and writes nothing (${M})`,
    "handler:invalid-phone-400": "a phone with fewer than eight digits: 400 'Invalid phone number'",
    "handler:provider-refuses-400": "the provider refuses the message: 400 with its message",
  }, {
    "handler:2xx": noDelta("send-with-the-credentials-sent"),
    "handler:invalid-phone-400": noTag("a handler 400", "refuse-an-invalid-phone"),
    "handler:provider-refuses-400": noTag("a handler 400", "refuse-when-the-provider-refuses"),
  });

  bind(`PUT ${S}/whatsapp`, "scenarios-admin-settings-whatsapp-put.json", whatsAppWebEnabledSchema, {
    "handler:2xx": `putWhatsAppSettings writes enabled on a linked phone's row (${W})`,
    "handler:not-linked-400": "no linked phone: 400 'Link WhatsApp Web with the QR code before enabling messaging.'",
  }, { "handler:2xx": handover(CLIENT_ID), "handler:not-linked-400": noTag("a handler 400", "refuse-not-linked") });
  bind(`POST ${S}/whatsapp/web/connect`, "scenarios-admin-settings-whatsapp-connect.json", null, {
    "handler:2xx": `postWhatsAppWebConnect marks the row initializing and starts the session (${W})`,
    "handler:session-fails-400": "the session does not start: 400 with its message, the row left initializing",
  }, { "handler:2xx": handover(CLIENT_ID), "handler:session-fails-400": handover(CLIENT_ID) });
  bind(`POST ${S}/whatsapp/web/disconnect`, "scenarios-admin-settings-whatsapp-disconnect.json", null, {
    "handler:2xx": `postWhatsAppWebDisconnect ends the session and writes the row disconnected (${W})`,
    "handler:nothing-linked-200": "no row: 200 all the same, nothing written",
  }, { "handler:2xx": handover(CLIENT_ID), "handler:nothing-linked-200": noTag("a 2xx that writes nothing", "unlink-nothing") });
  bind(`POST ${S}/whatsapp/send-test`, "scenarios-admin-settings-whatsapp-send-test.json", whatsAppSettingsSendTestSchema, {
    "handler:2xx": `postWhatsAppSettingsSendTest sends one message, then logs it in OutboundMessage, SENT (${W})`,
    "handler:send-fails-400": "the send fails: 400 with its message, and the message logged FAILED",
    "handler:not-linked-400": "no linked phone: 400 'WhatsApp Web is not connected. Link your device first.', nothing logged",
  }, { "handler:2xx": handover(CLIENT_ID), "handler:send-fails-400": handover(CLIENT_ID), "handler:not-linked-400": noTag("a handler 400", "refuse-not-linked") });
  return out;
}

/*
 * #233 (P2-19): COMPANY SETTINGS B (admin mount) AND THE UTILITY PORTAL'S SETTINGS, SIXTEEN WRITES. Both arms run with
 * scripts/p2/fake-providers. The portal is the first mount of its own chain: authenticate, requireWritableCompany, then
 * checkRole([UTILITY_ADMIN]). The fixture holds no UTILITY_ADMIN: every lane's source copy gets the four service providers
 * and users of scripts/p2/utility-portal-seed.cjs.
 *
 * WHAT THIS COMPARATOR CANNOT COMPARE, each excluded by name and held by src/gateway/company-settings-b-handover.test.ts
 * and on real PostgreSQL by the two modules' *.postgres.test.ts:
 *   - a write that ENCRYPTS a credential (random IV) and the first PUT /sms (random webhook secret);
 *   - a connect: it writes webClientId utility_<the provider's id>, an id the frozen judge cannot name inside a string;
 *   - the logo's 2xx: the fallback store names the file with a nanoid;
 *   - a changed UtilityCompany row (PUT /utility/settings): MongoDB's parentCompanyId is PostgreSQL's companyId, so the
 *     two rows never compare equal;
 *   - a request that names a provider by id in its body, query or header: the frozen runner fills ids into paths only.
 */
function settingsBBindings(): Record<string, Binding> {
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const PORTAL = { roles: ["UTILITY_ADMIN"], file: "src/routes/nest/binders/portal-settings.ts", text: "const portal = ctx.legacyChain([ctx.authn, requireWritableCompany, checkRole([UserRole.UTILITY_ADMIN])]" };
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const handover = (what: string): Exclusion => ({ reason: `${what}; held by src/gateway/company-settings-b-handover.test.ts` });
  const noDelta = (pinnedBy: string): Exclusion => ({ reason: "run.ts tagMet's 2xx kind needs a row delta, and this route writes NOTHING (observed, core-writes set settings-b)", pinnedBy });
  const ENCRYPTS = "it encrypts a credential under a random IV, never the same bytes on two arms";
  const BY_ID = "the request names the provider by id in its body, and the frozen runner fills an arm's ids into paths only";
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const S = "/api/v1/admin/settings", U = "/api/v1/utility";
  const at = (controller: string) => `${controller} at the pinned ref; the NestJS controllers at HEAD`;
  const defaults = z.boolean().optional();
  const out: Record<string, Binding> = {};
  const bind = (admits: Binding["admits"], route: string, file: string, schema: z.ZodTypeAny | null, branches: Record<string, string>, exclusions: Record<string, Exclusion>) => {
    out[route] = {
      route,
      scenarios: `scripts/p2/write-comparator/${file}`,
      admits,
      zod: schema,
      handlerBranches: branches,
      exclusions: { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR, ...exclusions },
      auxiliary: LOGOUT,
    };
  };
  const arrayIsEmpty = (pinnedBy: string): Exclusion => ({
    reason: "every field of the schema is optional and sanitizeAll turns an array body into an object: it parses as an EMPTY body on both arms (Express behaviour, kept), so the 400 the tag reads is not the parse's",
    pinnedBy,
  });
  const defaultsRefused = { "handler:defaults-refused-400": "an outside provider asks for the Company's settings: 400, nothing removed" };
  const defaultsRefusedPin = { "handler:defaults-refused-400": noTag("a handler 400", "refuse-the-company-settings-for-an-outside-provider") };

  bind(ADMIN, `PUT ${S}/notifications`, "scenarios-admin-settings-notifications-put.json", null, {
    "handler:2xx": `updateSettings writes maintenanceAlertsEnabled (${at("NotificationSettingsController.ts")})`,
    "handler:wrong-type-400": "maintenanceAlertsEnabled is not a boolean: 400 with a sentence, not a field map",
    "handler:row-made-first": "a Company with no CompanySettings row gets one with the column defaults",
  }, {
    "handler:wrong-type-400": noTag("a 400 whose error is a sentence", "refuse-not-a-boolean"),
    "handler:row-made-first": handover("the fixture Company has its row and no route deletes it"),
  });
  bind(ADMIN, `PUT ${S}/pdf`, "scenarios-admin-settings-pdf-put.json", null, {
    "handler:2xx": `updatePdfSettings writes the fields sent (${at("PdfSettingsController.ts")})`,
    "handler:refuses-a-field-400": "a text, flag, size, subtitle or colour that fails its check: 400 with a sentence naming the field, nothing written",
  }, { "handler:refuses-a-field-400": noTag("a 400 whose error is a sentence", "refuse-a-text-that-is-not-text") });
  bind(ADMIN, `POST ${S}/job-demo`, "scenarios-admin-settings-job-demo-post.json", scheduleDemoMessageSchema, {
    "handler:2xx": `scheduleJobDemo writes one PENDING ScheduledDemoMessage (${at("JobDemoController.ts")})`,
  }, {});
  bind(ADMIN, `POST ${S}/company-profile/logo`, "scenarios-admin-settings-company-logo-post.json", null, {
    "handler:2xx": `uploadCompanyLogo stores the file, then writes a Document, Company.logo and an AuditLog row (${at("CompanyProfileController.ts")})`,
    "handler:no-file-400": "no file in a field named logo or file: 400 NO_FILE",
    "handler:too-large-400": "more than 5 MB: 400 FILE_TOO_LARGE",
    "handler:content-400": "the bytes are not what the part says: 400 INVALID_FILE_CONTENT",
  }, {
    "handler:2xx": handover("the store has no bucket in the harness and the fallback names the file with a nanoid, never the same on two arms"),
    "handler:no-file-400": noTag("a handler 400", "refuse-no-file"),
    "handler:too-large-400": handover("a committed fixture of more than 5 MB"),
    "handler:content-400": noTag("a middleware 400", "refuse-a-file-that-is-not-what-it-says"),
  });

  bind(PORTAL, `PUT ${U}/active-company`, "scenarios-utility-active-company-put.json", null, {
    "handler:2xx": `setMyActiveUtilityCompany writes User.utilityCompanyId (${at("UtilityPortalController.ts")})`,
    "handler:validation-400": "no utilityCompanyId: 400 'Validation failed' with details",
    "handler:not-assigned-403": "a provider the user is not assigned to: 403",
  }, {
    "handler:2xx": handover(BY_ID),
    "handler:validation-400": noTag("a 400 whose error is a sentence", "refuse-nothing-sent"),
    "handler:not-assigned-403": noTag("a handler 403", "refuse-a-provider-not-assigned"),
  });
  bind(PORTAL, `PUT ${U}/settings`, "scenarios-utility-settings-put.json", null, {
    "handler:2xx": `updateUtilitySettings writes the UtilityCompany row (${at("UtilityPortalController.ts")})`,
    "handler:validation-400": "a negative rate, or a unit label of the wrong length: 400 'Validation failed' with details",
    "handler:provider-inactive-403": "the provider is switched off: 403",
  }, {
    "handler:2xx": handover("a changed UtilityCompany row never compares equal: MongoDB's parentCompanyId is PostgreSQL's companyId"),
    "handler:validation-400": noTag("a 400 whose error is a sentence", "refuse-a-negative-rate"),
    "handler:provider-inactive-403": noTag("a handler 403", "refuse-an-inactive-provider"),
  });

  bind(PORTAL, `PUT ${U}/settings/email`, "scenarios-utility-settings-email-put.json", emailSettingsPutSchema.extend({ useCompanyDefaults: defaults }), {
    "handler:2xx": `putUtilityEmailSettings saves the row, verifies the key and stamps it; useCompanyDefaults REMOVES the row (a hard delete, kept) (${at("UtilityEmailSettingsController.ts")})`,
    "handler:saved-before-verified-400": "the provider refuses the stored key: 400 with its message, and the fields sent are ALREADY saved",
    "handler:row-made-then-no-key-400": "no row and no key: the row is MADE, then 400 'Resend API key is required ...'",
    "handler:2xx-new-key": "a key in the body is stored encrypted",
    ...defaultsRefused,
  }, {
    "validation:body:not-an-object": arrayIsEmpty("an-array-body-is-read-as-an-empty-body"),
    "handler:saved-before-verified-400": noTag("a handler 400 that leaves a write", "save-then-the-key-is-refused"),
    "handler:row-made-then-no-key-400": noTag("a handler 400 that leaves a write", "make-the-row-then-no-key"),
    "handler:2xx-new-key": handover(ENCRYPTS),
    ...defaultsRefusedPin,
  });
  bind(PORTAL, `POST ${U}/settings/email/test`, "scenarios-utility-settings-email-test.json", emailSettingsTestSchema, {
    "handler:2xx": `postUtilityEmailSettingsTest verifies the key, sends and stamps the provider's own row (${at("UtilityEmailSettingsController.ts")})`,
    "handler:incomplete-400": "no key or no from address: 400 'Complete Resend settings ...', nothing sent",
    "handler:provider-refuses-400": "the provider refuses the e-mail: 400 with its message, nothing written",
  }, {
    "handler:incomplete-400": noTag("a handler 400", "refuse-incomplete-settings"),
    "handler:provider-refuses-400": noTag("a handler 400", "refuse-when-the-provider-refuses"),
  });
  bind(PORTAL, `PUT ${U}/settings/sms`, "scenarios-utility-settings-sms-put.json", smsSettingsPutSchema.extend({ useCompanyDefaults: defaults }), {
    "handler:2xx": `useCompanyDefaults REMOVES the provider's row (a hard delete, kept) (${at("UtilitySmsSettingsController.ts")})`,
    "handler:2xx-credentials": "the credentials are checked with the provider, then written, the password encrypted",
    "handler:incomplete-400": "no username, sender id or password on a first save: 400 naming it",
    "handler:provider-refuses-500": "the provider refuses the credentials: 500 with its message (Express behaviour, kept), nothing written",
    ...defaultsRefused,
  }, {
    "validation:body:not-an-object": arrayIsEmpty("an-array-body-is-read-as-an-empty-body"),
    "handler:2xx-credentials": handover(ENCRYPTS),
    "handler:incomplete-400": noTag("a 400 whose error is a sentence", "refuse-a-first-save-with-no-password"),
    "handler:provider-refuses-500": handover("R1: the judge never reads an undeclared 5xx on both arms as identical"),
    ...defaultsRefusedPin,
  });
  bind(PORTAL, `POST ${U}/settings/sms/test`, "scenarios-utility-settings-sms-test.json", smsSettingsTestSchema, {
    "handler:2xx": `postUtilitySmsSettingsTest asks the provider for a token and writes nothing (${at("UtilitySmsSettingsController.ts")})`,
    "handler:provider-refuses-400": "the provider refuses the credentials: 400 with its message",
  }, {
    "validation:body:not-an-object": arrayIsEmpty("an-array-body-tests-the-stored-credentials"),
    "handler:2xx": noDelta("test-the-stored-credentials"),
    "handler:provider-refuses-400": noTag("a handler 400", "refuse-when-the-provider-refuses"),
  });
  bind(PORTAL, `POST ${U}/settings/sms/send-test`, "scenarios-utility-settings-sms-send-test.json", smsSettingsSendTestSchema, {
    "handler:2xx": `postUtilitySmsSettingsSendTest sends one SMS and writes nothing (${at("UtilitySmsSettingsController.ts")})`,
    "handler:invalid-phone-400": "the number is not one the provider can reach: 400 'Invalid phone number'",
    "handler:provider-refuses-400": "the provider refuses the message: 400 with its message",
  }, {
    "handler:2xx": noDelta("send-with-the-stored-credentials"),
    "handler:invalid-phone-400": noTag("a handler 400", "refuse-an-invalid-phone"),
    "handler:provider-refuses-400": noTag("a handler 400", "refuse-when-the-provider-refuses"),
  });
  const W = at("UtilityWhatsAppSettingsController.ts");
  bind(PORTAL, `PUT ${U}/settings/whatsapp`, "scenarios-utility-settings-whatsapp-put.json", whatsAppWebEnabledSchema.extend({ useCompanyDefaults: defaults }), {
    "handler:2xx": `putUtilityWhatsAppSettings writes enabled; useCompanyDefaults REMOVES the row (a hard delete, kept) (${W})`,
    "handler:not-linked-400": "no phone is linked: 400 'Link WhatsApp Web with the QR code ...'",
    ...defaultsRefused,
  }, { "handler:not-linked-400": noTag("a handler 400", "refuse-not-linked"), ...defaultsRefusedPin });
  bind(PORTAL, `POST ${U}/settings/whatsapp/web/connect`, "scenarios-utility-settings-whatsapp-connect.json", null, {
    "handler:2xx": `postUtilityWhatsAppWebConnect starts a session and writes the row (${W})`,
  }, { "handler:2xx": handover("the row holds webClientId utility_<the provider's id>, an id the frozen judge cannot name inside a string") });
  bind(PORTAL, `POST ${U}/settings/whatsapp/web/disconnect`, "scenarios-utility-settings-whatsapp-disconnect.json", null, {
    "handler:2xx": `postUtilityWhatsAppWebDisconnect unlinks the phone (${W})`,
    "handler:uses-the-company-400": "the Company's own service with no row of its own: 400 'Using ... WhatsApp settings ...'",
  }, { "handler:uses-the-company-400": noTag("a handler 400", "refuse-while-it-uses-the-company-settings") });
  bind(PORTAL, `POST ${U}/settings/whatsapp/send-test`, "scenarios-utility-settings-whatsapp-send-test.json", whatsAppSettingsSendTestSchema, {
    "handler:2xx": `postUtilityWhatsAppSettingsSendTest sends one message and writes nothing (${W})`,
    "handler:not-linked-400": "no phone is linked: 400 'WhatsApp Web is not connected. ...'",
    "handler:session-refuses-400": "the session refuses the message: 400 with its message",
  }, {
    "handler:2xx": noDelta("send-a-message"),
    "handler:not-linked-400": noTag("a handler 400", "refuse-not-linked"),
    "handler:session-refuses-400": noTag("a handler 400", "refuse-when-the-session-refuses"),
  });
  bind(PORTAL, `PUT ${U}/settings/pdf`, "scenarios-utility-settings-pdf-put.json", null, {
    "handler:2xx": `putUtilityPdfSettings writes the fields sent, the row made first when there is none (${at("UtilityPdfSettingsController.ts")})`,
    "handler:own-service-400": "the Company's own service inherits its documents' look: 400",
    "handler:refuses-a-field-400": "a text, flag, size, subtitle or colour that fails its check: 400 with a sentence naming the field, nothing written",
  }, {
    "handler:own-service-400": noTag("a handler 400", "refuse-the-company-s-own-service"),
    "handler:refuses-a-field-400": noTag("a 400 whose error is a sentence", "refuse-a-text-that-is-not-text"),
  });
  return out;
}

/*
 * #204 (P3 M25, platform billing A - the catalogue): THE PLANS' TEN WRITES AND THE PROMO CODES' FOUR on the GLOBAL
 * mount (src/routes/global/plansRoutes.ts and promoCodesRoutes.ts at the pin), behind the mount's chain: authenticate,
 * then authorize(GLOBAL_ADMIN) (src/routes/global/index.ts). As for the overrides (#153) there is no
 * requireWritableCompany, so its derived reasons are excluded by name.
 *
 * THREE THINGS THIS COMPARATOR CANNOT SEND, each excluded with what proves it instead:
 *   - a :key that is a featureKey. path-params.ts resolves every :param to a ROW'S ID, so PUT and DELETE
 *     /plans/features/:key can be sent only a key no definition has (a 404, or an upsert keyed by that id). Their
 *     2xx is recorded in src/gateway/platform-catalogue-handover.test.ts.
 *   - an id in a BODY. A body is sent as written, and a row has a different id on each arm, so PUT
 *     /plans/memberships/:membershipId/version (planVersionId) and a promo code's companyIds or preview companyId can
 *     name a real row on neither arm alike. The membership move's 2xx and a COMPANY_LIST code with a real Company are
 *     recorded in the handover test and run on real PostgreSQL (platform-catalogue.postgres.test.ts).
 *   - a plan with no version (RECORD_VERSION_ONE_FIRST): every fixture plan has its version 1, and no route deletes one.
 *
 * Every scenario that reads a plan back (GET /plans/:id) reads a plan whose rows were written in the SAME scenario or
 * are the fixture's, so every instant in the answer is either masked by R4 or the fixture's own (#153: a read-back of
 * an earlier scenario's row carries that row's real createdAt).
 */
function platformCatalogueBindings(): Record<string, Binding> {
  const GLOBAL = { roles: ["GLOBAL_ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const global = legacyChain(input.front, [authn, authorize(UserRole.GLOBAL_ADMIN)]);" };
  const reasons = [...new Set([...fs.readFileSync(path.join(API_ROOT, "src/utils/company-access.ts"), "utf8").matchAll(/readOnly:\s*true,\s*reason:\s*"([A-Z_]+)"/g)].map((m) => m[1]))].sort();
  const writable = Object.fromEntries(
    reasons.map((r) => [`guard:writable-company:${r}`, { reason: `the global mount runs no requireWritableCompany (src/routes/nest/ported-routes.ts: authenticate, authorize(GLOBAL_ADMIN)); ${r} is a reason only that guard gives, on the admin and manager mounts` }]),
  );
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const AUDIT_FAULT = (what: string): Exclusion => ({ reason: `run.ts tagMet's audit-write-fails-after-row kind reads an INSERTED Facility; this write ${what}`, pinnedBy: "partial-failure-audit-write" });
  // sanitizeAll spreads the body ({ ...obj }), so an array arrives as an object of its indexes: an all-optional schema
  // reads it as an EMPTY body and answers its 2xx (measured at the pin, both arms), so the 400 the tag reads never comes.
  const EMPTY_BODY: Exclusion = {
    reason: "the schema's fields are all optional: an array body is read as an EMPTY body (sanitizeAll spreads it) and answers 200 on both arms (Express behaviour, kept), so the 400 the tag reads never comes",
    pinnedBy: "an-array-body-is-read-as-an-empty-body",
  };
  const HANDOVER = "src/gateway/platform-catalogue-handover.test.ts";
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const PLAN_READ = { "GET /api/v1/global/plans/:id": "the READ-BACK: the plan, its features and every version (getPlan), after the write" };
  const BILL_READ = { "GET /api/v1/global/selling/:companyId/billing": "the READ-BACK: what the fixture Company is charged (companyBillingPicture) - a price change must NOT move it" };
  const PROMO_MAKE = { "POST /api/v1/global/promo-codes": "the fixture holds no promo code: the scenario makes the one it then amends, previews or deletes" };
  const P = "PlansController.ts / subscription-plan.service.ts at the pinned ref";
  const Q = "PromoCodesController.ts / promo-code.service.ts at the pinned ref";
  const out: Record<string, Binding> = {};
  const bind = (route: string, file: string, zod: z.ZodTypeAny | null, handlerBranches: Record<string, string>, exclusions: Record<string, Exclusion>, auxiliary: Record<string, string>) => {
    out[route] = {
      route,
      scenarios: `scripts/p2/write-comparator/${file}`,
      admits: GLOBAL,
      zod,
      handlerBranches,
      exclusions: { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR, ...writable, ...exclusions },
      auxiliary: { ...LOGOUT, ...auxiliary },
    };
  };
  const G = "/api/v1/global";
  bind(`POST ${G}/plans`, "scenarios-global-plans-post.json", createPlanSchema, {
    "handler:2xx": `postPlan answers 201 after createPlan writes the SubscriptionPlan and its version 1 in one transaction (and the feature values when given), then createAuditLog (${P})`,
    "handler:name-taken-400": "a live plan (retired or not) already has the name: 400 NAME_TAKEN, nothing written",
    "handler:audit-write-fails-after-row": "the plan and its version are written, THEN createAuditLog, no transaction: a failing audit write leaves them and answers 500",
  }, {
    "handler:name-taken-400": noTag("a handler 400 with a code", "refuse-name-taken"),
    "handler:audit-write-fails-after-row": AUDIT_FAULT("inserts a SubscriptionPlan and its version"),
  }, PLAN_READ);
  bind(`PUT ${G}/plans/:id`, "scenarios-global-plans-put.json", updatePlanSchema, {
    "handler:2xx": `putPlan answers 200 after updatePlanIdentity writes the name, order or on-sale switch - no version, no price (${P})`,
    "handler:plan-not-found-404": "no live plan has the id (a deleted one): 404 PLAN_NOT_FOUND",
    "handler:name-taken-400": "another live plan has the new name: 400 NAME_TAKEN",
  }, {
    "handler:plan-not-found-404": noTag("a handler 404", "refuse-deleted-plan"),
    "handler:name-taken-400": noTag("a handler 400 with a code", "refuse-rename-to-a-taken-name"),
    "validation:body:not-an-object": EMPTY_BODY,
  }, PLAN_READ);
  bind(`PUT ${G}/plans/:id/pricing`, "scenarios-global-plans-pricing.json", changePricingSchema, {
    "handler:2xx": `putPlanPricing answers 200 after changePlanPricing appends a version and moves the plan's mirror in one transaction - no Company's membership is touched - then createAuditLog (${P})`,
    "handler:plan-not-found-404": "no live plan has the id: 404 PLAN_NOT_FOUND",
    "handler:plan-retired-400": "a retired plan that has a version: 400 PLAN_RETIRED",
    "handler:no-change-409": "the plan already has exactly these prices and allowances: 409 NO_CHANGE",
    "handler:record-version-one-first-409": "a plan with no version, priced at anything but its own prices: 409 RECORD_VERSION_ONE_FIRST",
    "handler:audit-write-fails-after-row": "the version is written, THEN createAuditLog, no transaction: a failing audit write leaves it and answers 500",
  }, {
    "handler:plan-not-found-404": noTag("a handler 404", "refuse-deleted-plan"),
    "handler:plan-retired-400": noTag("a handler 400 with a code", "refuse-retired-plan"),
    "handler:no-change-409": noTag("a handler 409 with a code", "reprice-the-companys-plan"),
    "handler:record-version-one-first-409": { reason: `NOT REACHABLE ON THIS FIXTURE: every fixture plan has its version 1, POST /plans always writes one and no route deletes one. Recorded in ${HANDOVER} and run in platform-catalogue.postgres.test.ts` },
    "handler:audit-write-fails-after-row": {
      reason: `NOT REACHABLE FROM A SCENARIO: a row may be written by one scenario only (R4 masks only the instants a scenario wrote), the fixture's only plan on sale with a version is the Company's (reprice-the-companys-plan writes it), and a declared fault fails every AuditLog write of its scenario, so the scenario cannot make its own plan first. Recorded in ${HANDOVER} and run in platform-catalogue.postgres.test.ts`,
    },
  }, { ...PLAN_READ, ...BILL_READ, [`POST ${G}/plans`]: "each later price change is made on a plan its scenario first makes (rows persist across scenarios)" });
  bind(`POST ${G}/plans/:id/retire`, "scenarios-global-plans-retire.json", null, {
    "handler:2xx": `postPlanRetire answers 200 after retirePlan sets retiredAt and isActive false, then createAuditLog; the Companies on it keep it (${P})`,
    "handler:plan-not-found-404": "no live plan has the id: 404 PLAN_NOT_FOUND",
    "handler:already-retired-409": "the plan is retired already: 409 NO_CHANGE",
    "handler:audit-write-fails-after-row": "the plan is retired, THEN createAuditLog, no transaction: a failing audit write leaves it retired and answers 500",
  }, {
    "handler:plan-not-found-404": noTag("a handler 404", "refuse-deleted-plan"),
    "handler:already-retired-409": noTag("a handler 409 with a code", "refuse-already-retired"),
    "handler:audit-write-fails-after-row": AUDIT_FAULT("updates a SubscriptionPlan"),
  }, BILL_READ);
  bind(`POST ${G}/plans/:id/unretire`, "scenarios-global-plans-unretire.json", null, {
    "handler:2xx": `postPlanUnretire answers 200 after unretirePlan clears retiredAt and sets isActive; no audit row (${P})`,
    "handler:plan-not-found-404": "no live plan has the id: 404 PLAN_NOT_FOUND",
    "handler:not-retired-409": "the plan is not retired: 409 NO_CHANGE",
  }, {
    "handler:plan-not-found-404": noTag("a handler 404", "refuse-deleted-plan"),
    "handler:not-retired-409": noTag("a handler 409 with a code", "refuse-not-retired"),
  }, PLAN_READ);
  bind(`PUT ${G}/plans/:id/features`, "scenarios-global-plans-features-put.json", bulkPlanFeaturesSchema, {
    "handler:2xx": `putPlanFeatures answers 200 after bulkUpdatePlanFeatures deletes the plan's values and writes the given ones in one transaction (${P})`,
    "handler:plan-not-found-404": "no live plan has the id: 404 PLAN_NOT_FOUND",
  }, {
    "handler:plan-not-found-404": noTag("a handler 404", "refuse-deleted-plan"),
  }, {});
  bind(`POST ${G}/plans/features`, "scenarios-global-plans-features-post.json", createFeatureDefSchema, {
    "handler:2xx": `postFeatureDefinition answers 201 after upsertFeatureDefinition creates the definition, or relabels and revives the one the key already names (${P})`,
  }, {}, {});
  bind(`PUT ${G}/plans/features/:key`, "scenarios-global-plans-features-key-put.json", updateFeatureDefSchema, {
    "handler:2xx": `putFeatureDefinition answers 200 after upsertFeatureDefinition relabels (or creates) the definition the key names (${P})`,
  }, {
    "handler:2xx": { reason: `NOT SENDABLE BY THIS COMPARATOR: :key is a featureKey, and path-params.ts resolves every :param to a row's id, so no request can name a definition by its key. Recorded in ${HANDOVER} (relabel, create, revive)` },
    "validation:body:not-an-object": EMPTY_BODY,
  }, {});
  bind(`DELETE ${G}/plans/features/:key`, "scenarios-global-plans-features-key-delete.json", null, {
    "handler:2xx": `deleteFeatureDefinition answers 200 after removeFeatureDefinition deletes every plan's value for the key, then marks the definition deleted - two writes, no transaction (${P})`,
    "handler:not-found-404": "no live definition has the key: 404",
  }, {
    "handler:2xx": { reason: `NOT SENDABLE BY THIS COMPARATOR: :key is a featureKey, and path-params.ts resolves every :param to a row's id. Recorded in ${HANDOVER}` },
    "handler:not-found-404": noTag("a handler 404", "refuse-a-key-no-definition-has"),
  }, {});
  bind(`PUT ${G}/plans/memberships/:membershipId/version`, "scenarios-global-plans-membership-version.json", movePlanVersionSchema, {
    "handler:2xx": `putMembershipPlanVersion answers 200 after movePlanVersion points the membership at the version, then createAuditLog (${P})`,
    "handler:version-not-found-404": "no version has the id: 404 VERSION_NOT_FOUND",
    "handler:not-this-plans-version-400": "the version belongs to another plan: 400 NOT_THIS_PLANS_VERSION",
  }, {
    "handler:2xx": { reason: `NOT SENDABLE BY THIS COMPARATOR: planVersionId is a row id in the BODY, which is sent as written, and a version has a different id on each arm. Recorded in ${HANDOVER} and run in platform-catalogue.postgres.test.ts` },
    "handler:version-not-found-404": noTag("a handler 404", "refuse-a-version-no-row-has"),
    "handler:not-this-plans-version-400": { reason: `NOT SENDABLE BY THIS COMPARATOR: it needs a real version id in the body. Recorded in ${HANDOVER}` },
  }, {});
  bind(`POST ${G}/promo-codes`, "scenarios-global-promo-codes-post.json", createPromoCodeSchema, {
    "handler:2xx": `postPromoCode answers 201 after createPromoCode upper-cases and trims the code and writes it; no audit row (${Q})`,
    "handler:code-taken-400": "a live promo code has the code: 400 'Promo code already exists'",
  }, {
    "handler:code-taken-400": noTag("a handler 400", "refuse-code-taken"),
  }, { [`DELETE ${G}/promo-codes/:id`]: "the ruled file deletes a code before it is made again (ruling 8)" });
  bind(`PUT ${G}/promo-codes/:id`, "scenarios-global-promo-codes-put.json", updatePromoCodeSchema, {
    "handler:2xx": `putPromoCode answers 200 after updatePromoCode writes the fields given, as given (${Q})`,
  }, { "validation:body:not-an-object": EMPTY_BODY }, PROMO_MAKE);
  bind(`DELETE ${G}/promo-codes/:id`, "scenarios-global-promo-codes-delete.json", null, {
    "handler:2xx": `deletePromoCode answers 200 after deactivatePromoCode sets isActive false and isDeleted (${Q})`,
  }, {}, PROMO_MAKE);
  bind(`POST ${G}/promo-codes/:id/apply`, "scenarios-global-promo-codes-apply.json", applyPromoSchema, {
    "handler:2xx": `applyPromoCodePreview answers 200 with the discount and the final amount, and writes nothing (${Q})`,
    "handler:promo-refused-400": "validatePromoForCompany: deleted or inactive, expired, outside its Company list: 400 with the PromoCodeError code",
  }, {
    "handler:2xx": { reason: "run.ts tagMet's 2xx kind needs a row delta, and the preview writes NOTHING (observed, PC4)", pinnedBy: "preview-fixed-discount" },
    "handler:promo-refused-400": noTag("a handler 400 with a code", "refuse-a-deleted-code"),
  }, {
    ...PROMO_MAKE,
    [`PUT ${G}/promo-codes/:id`]: "switches the code off before it is previewed",
    [`DELETE ${G}/promo-codes/:id`]: "deletes the code before it is previewed",
  });
  return out;
}

/*
 * #194 (P2-15, plan 03 slice 4): SALES' TITLE CHAIN AND INVENTORY ITEMS - six no-money writes on the admin mount, each
 * behind the admin chain (authorize(ADMIN)) and the sales Module switch (requireModule("sales"), Sales.Routes.ts and
 * Title.Routes.ts). As for the doors (#110), a switch's refusal and the handlers' own 4xx have no tag kind in run.ts
 * tagMet (frozen), so each is excluded WITH THE SCENARIO THAT PINS IT.
 *
 * Every schema here but the link's and the evidence's is all-optional: an array body (sanitizeAll -> an object keyed by
 * index) is read as an EMPTY body and answers its 2xx, not 400. That is Express behaviour, kept; pinned by a scenario.
 *
 * What no scenario can carry, src/gateway/sales-title-handover.test.ts records at the pin and replays at HEAD: a :param
 * naming no row or another Company's (path-params.ts always names a row on both arms), a body that names a row by id
 * (a Person, a title link, a Document, an Address), an uploaded file's 2xx (its private object key is random:
 * generatePrivateFileKey's nanoid), a Unit with an open Listing (a money route writes it), and the five reads.
 */
function salesTitleBindings(): Record<string, Binding> {
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const AUTH = { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR };
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const handover = (what: string): Exclusion => ({ reason: `${what}: unreachable from a scenario; held byte for byte by src/gateway/sales-title-handover.test.ts` });
  const auditAfter = (row: string, pinnedBy: string): Exclusion => ({ reason: `run.ts tagMet's audit-write-fails-after-row kind reads an INSERTED Facility; this write ${row}`, pinnedBy });
  const arrayIsEmpty = (status: number): Exclusion => ({
    reason: `the schema's fields are all optional: an array body is read as an EMPTY body and answers ${status} on both arms (Express behaviour, kept), so the 400 the tag reads never comes`,
    pinnedBy: "an-array-body-is-read-as-an-empty-body",
  });
  const A = "/api/v1/admin";
  const W = "scripts/p2/write-comparator";
  const SA = "sales.controller.ts at the pinned ref; the NestJS sales title controller at HEAD";
  const TI = "TitleController.ts at the pinned ref; the NestJS sales title controller at HEAD";
  const b = (route: string, file: string, zod: z.ZodTypeAny, handlerBranches: Record<string, string>, exclusions: Record<string, Exclusion>, auxiliary: Record<string, string> = {}): [string, Binding] => [
    route,
    { route, scenarios: `${W}/${file}`, admits: ADMIN, zod, handlerBranches, exclusions: { ...AUTH, ...exclusions }, auxiliary: { ...LOGOUT, ...auxiliary } },
  ];
  const salesSwitch = { "guard:module:MODULE_DISABLED": "requireModule(\"sales\") refuses 403 MODULE_DISABLED while the Company does not hold the sales Module, before the body is read" };
  const switchPinned = { "guard:module:MODULE_DISABLED": noTag("a Module switch's refusal", "refuse-sales-suspended-before-validation") };
  const attachAux = { "POST /api/v1/admin/sales/units/:unitId/inventory-item": "puts the Unit into sales inventory (the route compared beside this one), so there is a period to close" };
  const chainAux = { "POST /api/v1/admin/sales/title/units/:unitId/chain": "opens the Unit's title chain (the route compared beside this one), so there is a chain to write to" };
  const detachAux = { "POST /api/v1/admin/sales/units/:unitId/inventory-item/detach": "closes the Unit's inventory period (the route compared beside this one), so a later day can fall inside a closed period" };
  const unitGone = handover("a Unit outside the Company");
  const chainGone = handover("a chain that is not there or not the Company's (a :chainId always names a chain on both arms)");
  return Object.fromEntries([
    b(`POST ${A}/sales/units/:unitId/inventory-item`, "scenarios-admin-sales-inventory-item.json", inventoryAttachSchema, {
      "handler:2xx": `a SalesInventoryItem period opened with its Unit Event in one transaction, then the audit row: 201 { success, data } (${SA})`,
      "handler:already-attached-409": "the Unit already holds an open inventory period: 409 ALREADY_ATTACHED",
      "handler:inside-past-period-409": "a day inside a period already closed: 409 ATTACH_INSIDE_PAST_PERIOD",
      "handler:unit-deleted-404": "a soft-deleted Unit: 404 UNIT_NOT_FOUND",
      "handler:unit-not-in-company-404": "a Unit of another Company: 404 UNIT_NOT_FOUND",
      ...salesSwitch,
      "handler:audit-write-fails-after-row": "the period commits, THEN createAuditLog, outside the transaction: a failing audit write leaves the period open and answers 500",
    }, {
      "validation:body:not-an-object": arrayIsEmpty(201),
      "handler:already-attached-409": noTag("a handler 409", "refuse-already-in-inventory"),
      "handler:inside-past-period-409": noTag("a handler 409", "refuse-a-day-inside-a-closed-period"),
      "handler:unit-deleted-404": noTag("a handler 404", "refuse-unit-deleted"),
      "handler:unit-not-in-company-404": unitGone,
      ...switchPinned,
      "handler:audit-write-fails-after-row": auditAfter("inserts a SalesInventoryItem", "partial-failure-audit-write"),
    }, detachAux),
    b(`POST ${A}/sales/units/:unitId/inventory-item/detach`, "scenarios-admin-sales-inventory-item-detach.json", inventoryDetachSchema, {
      "handler:2xx": `the open period closed with its Unit Event in one transaction, then the audit row: 200 { success, data } (${SA})`,
      "handler:not-attached-409": "the Unit holds no inventory period: 409 NOT_ATTACHED",
      "handler:already-detached-409": "the Unit's last period is closed: 409 ALREADY_DETACHED",
      "handler:detach-before-attach-409": "a day before the period began: 409 DETACH_BEFORE_ATTACH",
      "handler:open-listing-409": "the open period has a DRAFT, LISTED or UNDER_OFFER Listing: 409 OPEN_LISTING",
      "handler:unit-deleted-404": "a soft-deleted Unit: 404 UNIT_NOT_FOUND",
      "handler:unit-not-in-company-404": "a Unit of another Company: 404 UNIT_NOT_FOUND",
      ...salesSwitch,
      "handler:audit-write-fails-after-row": "the close commits, THEN createAuditLog: a failing audit write leaves the period closed and answers 500",
    }, {
      "validation:body:not-an-object": arrayIsEmpty(200),
      "handler:not-attached-409": noTag("a handler 409", "refuse-not-in-inventory"),
      "handler:already-detached-409": noTag("a handler 409", "refuse-already-out-of-inventory"),
      "handler:detach-before-attach-409": noTag("a handler 409", "refuse-a-day-before-the-period-began"),
      "handler:open-listing-409": handover("a Unit with an open Listing (POST /sales/listings writes an asking price: a money route, and Listing is outside this lane's model set)"),
      "handler:unit-deleted-404": noTag("a handler 404", "refuse-unit-deleted"),
      "handler:unit-not-in-company-404": unitGone,
      ...switchPinned,
      "handler:audit-write-fails-after-row": auditAfter("updates a SalesInventoryItem", "partial-failure-audit-write"),
    }, attachAux),
    b(`POST ${A}/sales/title/units/:unitId/chain`, "scenarios-admin-sales-title-unit-chain.json", titleChainCreateSchema, {
      "handler:2xx": `the TitleChain and its Unit Event in one transaction: 201 { success, data: the chain view with its completeness } (${TI})`,
      "handler:already-has-a-chain-409": "the Unit already has a title chain: 409",
      "handler:coordinates-outside-country-400": "a map pin outside the Company's country: 400",
      "handler:coordinates-half-given-400": "a latitude without a longitude: 400",
      "handler:decimals-from-the-reading": "coordinateDecimals omitted: read from the values as typed, at most 8",
      "handler:address-not-in-company-404": "an addressId of no Address of the Company: 404",
      "handler:address-written": "an address in the body writes an Address and points the chain at it",
      "handler:unit-deleted-404": "a soft-deleted Unit: 404",
      "handler:unit-not-in-company-404": "a Unit of another Company: 404",
      "handler:transaction-rolls-back": "the Unit Event write fails inside the transaction: 500, and the chain is not written",
      ...salesSwitch,
    }, {
      "validation:body:not-an-object": arrayIsEmpty(201),
      "handler:already-has-a-chain-409": handover("a Unit that already has a chain: the 409 names that chain by its id (title-chain.service.ts \"This Unit already has a title chain (<id>)\"), a MongoDB ObjectId on one arm and a cuid on the other, so no two arms answer it alike (dry run 3, docs/docs/findings/P2-15-sales-title-chain)"),
      "handler:coordinates-outside-country-400": noTag("a handler 400", "refuse-coordinates-outside-somalia"),
      "handler:coordinates-half-given-400": noTag("a handler 400", "refuse-latitude-without-longitude"),
      "handler:decimals-from-the-reading": noTag("a 2xx's stored value", "chain-with-eight-decimal-pin"),
      "handler:address-not-in-company-404": noTag("a handler 404", "refuse-address-not-in-the-company"),
      "handler:address-written": handover("an Address written from the body (Address is outside this lane's model set)"),
      "handler:unit-deleted-404": noTag("a handler 404", "refuse-unit-deleted"),
      "handler:unit-not-in-company-404": unitGone,
      "handler:transaction-rolls-back": noTag("a declared fault inside a transaction", "partial-failure-unit-event-rolls-back"),
      ...switchPinned,
    }),
    b(`PATCH ${A}/sales/title/chains/:chainId`, "scenarios-admin-sales-title-chain-patch.json", titleChainUpdateSchema, {
      "handler:2xx": `the changed fields written with a Unit Event of the values before and after, in one transaction: 200 { success, data: the chain view } (${TI})`,
      "handler:nothing-changed-200": "a body that changes nothing: 200 with the chain, nothing written",
      "handler:coordinates-outside-country-400": "a map pin outside the Company's country: 400",
      "handler:coordinates-half-given-400": "a latitude given on a chain with no longitude: 400",
      "handler:address-not-in-company-404": "an addressId of no Address of the Company: 404",
      "handler:address-written": "an address in the body writes an Address and points the chain at it",
      "handler:chain-not-found-404": "a chain that is not the Company's: 404",
      ...salesSwitch,
    }, {
      "validation:body:not-an-object": arrayIsEmpty(200),
      "handler:nothing-changed-200": noTag("a 2xx that writes nothing", "a-body-that-changes-nothing"),
      "handler:coordinates-outside-country-400": noTag("a handler 400", "refuse-coordinates-outside-somalia"),
      "handler:coordinates-half-given-400": noTag("a handler 400", "refuse-latitude-without-longitude"),
      "handler:address-not-in-company-404": noTag("a handler 404", "refuse-address-not-in-the-company"),
      "handler:address-written": handover("an Address written from the body (Address is outside this lane's model set)"),
      "handler:chain-not-found-404": chainGone,
      ...switchPinned,
    }, chainAux),
    b(`POST ${A}/sales/title/chains/:chainId/links`, "scenarios-admin-sales-title-links.json", titleLinkCreateSchema, {
      "handler:2xx": `the next owner (sequence = last + 1) and its Unit Event in one transaction: 201 { success, data: the link } (${TI})`,
      "handler:new-person-recorded": "an owner given by identity records a new Person",
      "handler:company-self-owner": "{ companySelf: true }: the Company's own Person, recorded before the transaction on first need",
      "handler:relinquished-before-acquired-400": "an owner giving up title before acquiring it: 400",
      "handler:owner-ambiguous-400": "the company AND a Person as one owner: 400 (the schema's union)",
      "handler:person-not-in-company-404": "a personId of no Person of the Company: 404",
      "handler:person-by-id": "an owner named by the id of an existing Person",
      "handler:chain-not-found-404": "a chain that is not the Company's: 404",
      ...salesSwitch,
    }, {
      "handler:new-person-recorded": noTag("a 2xx's written Person", "owner-by-identity-a-new-person"),
      "handler:company-self-owner": noTag("a 2xx's owner", "owner-the-company-itself"),
      "handler:relinquished-before-acquired-400": noTag("a handler 400", "refuse-relinquished-before-acquired"),
      "handler:owner-ambiguous-400": noTag("a schema union's 400", "refuse-company-and-person-as-one-owner"),
      "handler:person-not-in-company-404": noTag("a handler 404", "refuse-person-not-in-the-company"),
      "handler:person-by-id": handover("a Person named by id in the BODY (a PostgreSQL id is not the MongoDB id)"),
      "handler:chain-not-found-404": chainGone,
      ...switchPinned,
    }, chainAux),
    b(`POST ${A}/sales/title/chains/:chainId/evidence`, "scenarios-admin-sales-title-unit-evidence.json", titleEvidenceCreateSchema, {
      "handler:2xx": `the TitleEvidence and its Unit Event in one transaction: 201 { success, data: the evidence } (${TI})`,
      "handler:multipart-text-only-2xx": "a multipart body with no file: its text fields read as JSON, nested objects as JSON strings (TitleController.ts body())",
      "handler:multipart-file-2xx": "a multipart body with a file: stored private, a TITLE_<kind> Document recorded, then the evidence",
      "handler:multipart-refused-before-upload": "a multipart body with a file that the schema refuses: 400 before anything is stored",
      "handler:new-person-recorded": "evidence naming a new Person by identity records that Person",
      "handler:issued-in-the-future-400": "an issuedOn more than a day ahead of now: 400",
      "handler:witness-without-link-400": "a WITNESS without a title link: 400",
      "handler:link-not-on-chain-404": "a titleLinkId of no link of this chain: 404",
      "handler:document-not-in-company-404": "a documentId of no Document of the Company: 404",
      "handler:document-not-private-409": "an existing Document that is not private: refused (assertCompanyDocumentPrivate)",
      "handler:document-by-id": "an existing private Document named by id",
      "handler:chain-not-found-404": "a chain that is not the Company's: 404",
      ...salesSwitch,
    }, {
      "handler:multipart-text-only-2xx": noTag("a multipart 2xx", "multipart-text-fields-only"),
      "handler:multipart-file-2xx": handover("an uploaded file's 2xx: its private object key is random (generatePrivateFileKey's nanoid), so Document.url differs between any two runs"),
      "handler:multipart-refused-before-upload": noTag("a multipart 400", "refuse-multipart-file-with-no-kind"),
      "handler:new-person-recorded": noTag("a 2xx's written Person", "identity-document-of-a-new-person"),
      "handler:issued-in-the-future-400": noTag("a handler 400", "refuse-issued-in-the-future"),
      "handler:witness-without-link-400": noTag("a handler 400", "refuse-witness-without-a-link"),
      "handler:link-not-on-chain-404": noTag("a handler 404", "refuse-link-not-on-this-chain"),
      "handler:document-not-in-company-404": noTag("a handler 404", "refuse-document-not-in-the-company"),
      "handler:document-not-private-409": handover("a fixture Document named by id in the BODY"),
      "handler:document-by-id": handover("a Document named by id in the BODY (a PostgreSQL id is not the MongoDB id)"),
      "handler:chain-not-found-404": chainGone,
      ...switchPinned,
    }, chainAux),
  ]);
}

/*
 * #163 (P2-13, plan 03 slice 2): PM'S MAINTENANCE REQUESTS - POST, PUT and DELETE on the five registrations of the two
 * Express routers: MaintenanceCompany.Routes.ts at /maintenance-requests (admin and manager mounts) and
 * BuildingMaintenance.Routes.ts at /buildings/:buildingId/maintenance-requests (admin and manager) and the
 * /branches/:branchId alias (admin). The admin mount puts requirePmForWrites in front of each (src/routes/admin/index.ts);
 * the manager mount puts nothing but its own guards (Manager.Routes.ts).
 *
 * WHAT THE COMPARATOR CANNOT SEND (PR #152 finding 14): an id in a BODY. The company router's POST names its Building in
 * the body, so its 2xx and everything past the Building lookup (a Unit of the Building, the manager's scope, the audit
 * write) is compared in src/gateway/maintenance-handover.test.ts; so are a PUT that names a Unit or an assignee BY ID.
 * An id no row has on either arm (000000000000000000000000) IS sent: it is refused identically by both. Every PUT and
 * DELETE 2xx addresses a row the same scenario created (the building router's POST, an auxiliary request) or an
 * untouched fixture request, so no row is judged after two scenarios wrote it.
 */
function maintenanceBindings(): Record<string, Binding> {
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const managerScope = {
    "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
    "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
  };
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const managerScopePinned: Record<string, Exclusion> = {
    "guard:manager-scope:MANAGER_NO_BUILDING": noTag("the manager-scope guard", "refuse-manager-no-building"),
    "guard:manager-scope:BUILDING_NOT_FOUND": noTag("the manager-scope guard", "refuse-manager-building-not-found"),
  };
  const pmGate = { "guard:pm-write-gate:MODULE_DISABLED": "requirePmForWrites (src/platform/access/pm-write-gate.ts, on both mounts; read here on the admin's): a write while the Company does not hold pm answers 403 MODULE_DISABLED before the body is read" };
  const pmGatePinned: Record<string, Exclusion> = { "guard:pm-write-gate:MODULE_DISABLED": noTag("the pm write gate", "refuse-pm-suspended-before-validation") };
  const auditPinned: Exclusion = { reason: "run.ts tagMet's audit-write-fails-after-row kind reads an INSERTED Facility; this write's row is a MaintenanceRequest", pinnedBy: "partial-failure-audit-write" };
  const handover = (what: string): Exclusion => ({ reason: `${what}: the request names a row BY ID in its body, which the comparator sends verbatim while the ids differ by design across the arms (ADR-055); compared in src/gateway/maintenance-handover.test.ts` });
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const CO = "MaintenanceCompanyController.ts at the pinned ref; NestJS MaintenanceRequestController at HEAD";
  const BU = "BuildingMaintenanceController.ts at the pinned ref; NestJS MaintenanceRequestController at HEAD";
  const out: Record<string, Binding> = {};

  // ---- the company router, /maintenance-requests, both mounts
  for (const mount of ["admin", "manager"] as const) {
    const manager = mount === "manager";
    const base = `/api/v1/${mount}/maintenance-requests`;
    const aux = { ...LOGOUT, [`POST /api/v1/${mount}/buildings/:buildingId/maintenance-requests`]: "the building router's create (body ids none): the request the scenario then addresses" };
    const guards = { branches: { ...(manager ? managerScope : pmGate) }, exclusions: { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR, ...(manager ? managerScopePinned : pmGatePinned) } };
    const scope = manager ? { "handler:request-outside-scope-403": `a request in a Building outside the manager's assignments answers 403 BUILDING_ACCESS_DENIED, after the request is found (${CO})` } : {};
    const scopeX = manager ? { "handler:request-outside-scope-403": noTag("a 403", "refuse-request-outside-scope") } : {};
    out[`POST ${base}`] = {
      route: `POST ${base}`,
      scenarios: `scripts/p2/write-comparator/scenarios-${mount}-maintenance-requests.json`,
      admits: manager ? MANAGER : ADMIN,
      zod: maintenanceCompanyCreateSchema,
      handlerBranches: {
        "handler:2xx": `createCompanyMaintenanceRequest answers 201 after it writes the request, THEN its AuditLog, and starts the staff alerts detached (${CO})`,
        "handler:building-not-found-404": "the body's buildingId names no live Building of the Company: 404 'Building not found' (read AFTER the zod parse)",
        "handler:unit-not-in-building-400": "a unitId that is no live Unit of that Building: 400 'Unit does not belong to this building.'",
        "handler:audit-write-fails-after-row": "maintenanceRequest.create, THEN createAuditLog, no transaction: a failing audit write leaves the row and answers 500",
        ...(manager ? { "handler:building-outside-scope-403": "a Building outside the manager's assignments: 403 BUILDING_ACCESS_DENIED, after the Building is found" } : {}),
        ...guards.branches,
      },
      exclusions: {
        ...guards.exclusions,
        "handler:2xx": handover("the 2xx: the Building is named by buildingId in the BODY"),
        "handler:building-not-found-404": noTag("a 404", "refuse-building-not-in-the-company"),
        "handler:unit-not-in-building-400": handover("reached only past a Building found by its body id"),
        "handler:audit-write-fails-after-row": handover("reached only past a Building found by its body id"),
        ...(manager ? { "handler:building-outside-scope-403": handover("reached only past a Building found by its body id") } : {}),
      },
      auxiliary: LOGOUT,
    };
    out[`PUT ${base}/:maintenanceId`] = {
      route: `PUT ${base}/:maintenanceId`,
      scenarios: `scripts/p2/write-comparator/scenarios-${mount}-maintenance-requests-put.json`,
      admits: manager ? MANAGER : ADMIN,
      zod: maintenanceUpdateSchema,
      handlerBranches: {
        "handler:2xx": `updateCompanyMaintenanceRequest answers 200 after it writes the request's defined fields, THEN its AuditLog, and starts the staff alerts detached (${CO})`,
        "handler:not-found-404": "no live request of the Company has that id: 404 'Maintenance request not found' (read AFTER the zod parse)",
        "handler:unit-not-in-building-400": "a unitId that is no live Unit of the request's Building: 400",
        "handler:assignee-not-in-company-400": "an assignedToId that is no live User of the Company: 400 'Assignee must be a user in your company.'",
        "handler:unit-assigned": "a unitId of the Building moves the request to that Unit",
        "handler:assignee-assigned": "an assignedToId of the Company assigns the request (and the assignee is alerted, detached)",
        "handler:audit-write-fails-after-row": "maintenanceRequest.update, THEN createAuditLog, no transaction: a failing audit write leaves the change and answers 500",
        ...scope,
        ...guards.branches,
      },
      exclusions: {
        ...guards.exclusions,
        "handler:not-found-404": noTag("a 404", "refuse-soft-deleted-request"),
        "handler:unit-not-in-building-400": noTag("a handler 400", "refuse-unit-not-in-the-building"),
        "handler:assignee-not-in-company-400": noTag("a handler 400", "refuse-assignee-not-in-the-company"),
        "handler:unit-assigned": handover("a request moved to a Unit by unitId (clearing it, unitId null, IS compared: update-clear-unit-and-assignee)"),
        "handler:assignee-assigned": handover("a request assigned by assignedToId (clearing it, null, IS compared: update-clear-unit-and-assignee)"),
        "handler:audit-write-fails-after-row": auditPinned,
        ...scopeX,
      },
      auxiliary: aux,
    };
    out[`DELETE ${base}/:maintenanceId`] = {
      route: `DELETE ${base}/:maintenanceId`,
      scenarios: `scripts/p2/write-comparator/scenarios-${mount}-maintenance-requests-delete.json`,
      admits: manager ? MANAGER : ADMIN,
      zod: null,
      handlerBranches: {
        "handler:2xx": `deleteCompanyMaintenanceRequest answers 200 after it marks the request deleted - nothing is removed, and the Expenses and supply usages that point at it are not touched - THEN writes its AuditLog (${CO})`,
        "handler:not-found-404": "no live request of the Company has that id: 404 'Maintenance request not found'",
        "handler:audit-write-fails-after-row": "the request is marked deleted, THEN createAuditLog, no transaction: a failing audit write leaves it deleted and answers 500",
        ...scope,
        ...guards.branches,
      },
      exclusions: {
        ...guards.exclusions,
        "handler:not-found-404": noTag("a 404", "refuse-soft-deleted-request"),
        "handler:audit-write-fails-after-row": auditPinned,
        ...scopeX,
      },
      auxiliary: aux,
    };
  }

  // ---- the building router: /buildings/:buildingId/... on both mounts, and the /branches/:branchId alias
  const mounts = [
    { key: "admin", base: "/api/v1/admin/buildings/:buildingId/maintenance-requests", slug: "admin-buildings", admits: ADMIN },
    { key: "branches", base: "/api/v1/admin/branches/:branchId/maintenance-requests", slug: "admin-branches", admits: ADMIN },
    { key: "manager", base: "/api/v1/manager/buildings/:buildingId/maintenance-requests", slug: "manager-buildings", admits: MANAGER },
  ] as const;
  for (const m of mounts) {
    const manager = m.key === "manager";
    const guards = { branches: { ...(manager ? managerScope : pmGate) }, exclusions: { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR, ...(manager ? managerScopePinned : pmGatePinned) } };
    const scope = manager ? { "handler:building-outside-scope-403": `a Building outside the manager's assignments answers 403 BUILDING_ACCESS_DENIED before anything is read (${BU})` } : {};
    const scopeX = manager ? { "handler:building-outside-scope-403": noTag("a 403", "refuse-building-outside-scope") } : {};
    const aux = { ...LOGOUT, [`POST ${m.base}`]: "creates the request the scenario then addresses" };
    out[`POST ${m.base}`] = {
      route: `POST ${m.base}`,
      scenarios: `scripts/p2/write-comparator/scenarios-${m.slug}-maintenance-requests.json`,
      admits: m.admits,
      zod: maintenanceCreateSchema,
      handlerBranches: {
        "handler:2xx": `createMaintenanceRequest answers 201 after it writes the request, THEN its AuditLog, and starts the staff alerts detached (${BU})`,
        "handler:unit-not-in-building-400": "a unitId that is no live Unit of the Building: 400 'Unit does not belong to this building.'",
        "handler:unit-assigned": "a unitId of the Building puts the request on that Unit",
        "handler:audit-write-fails-after-row": "maintenanceRequest.create, THEN createAuditLog, no transaction: a failing audit write leaves the row and answers 500",
        ...(manager ? {} : { "handler:building-not-found-404": "no live Building of the Company has the path's id: 404 'Building not found' (read BEFORE the zod parse)" }),
        ...scope,
        ...guards.branches,
      },
      exclusions: {
        ...guards.exclusions,
        "handler:unit-not-in-building-400": noTag("a handler 400", "refuse-unit-not-in-the-building"),
        "handler:unit-assigned": handover("a request put on a Unit by unitId"),
        "handler:audit-write-fails-after-row": auditPinned,
        ...(manager ? {} : { "handler:building-not-found-404": noTag("a 404", "refuse-building-soft-deleted") }),
        ...scopeX,
      },
      auxiliary: LOGOUT,
    };
    out[`PUT ${m.base}/:maintenanceId`] = {
      route: `PUT ${m.base}/:maintenanceId`,
      scenarios: `scripts/p2/write-comparator/scenarios-${m.slug}-maintenance-requests-put.json`,
      admits: m.admits,
      zod: maintenanceUpdateSchema,
      handlerBranches: {
        "handler:2xx": `updateMaintenanceRequest answers 200 after it writes the request's defined fields, THEN its AuditLog, and starts the staff alerts detached (${BU})`,
        "handler:not-found-404": "no live request of the Building and Company has that id: 404 'Maintenance request not found' (read AFTER the zod parse)",
        "handler:request-in-another-building-404": "a request of another Building of the Company, addressed under this one: 404",
        "handler:unit-not-in-building-400": "a unitId that is no live Unit of the Building: 400",
        "handler:assignee-not-in-company-400": "an assignedToId that is no live User of the Company: 400 'Assignee must be a user in your company.'",
        "handler:unit-assigned": "a unitId of the Building moves the request to that Unit",
        "handler:assignee-assigned": "an assignedToId of the Company assigns the request (and the assignee is alerted, detached)",
        "handler:audit-write-fails-after-row": "maintenanceRequest.update, THEN createAuditLog, no transaction: a failing audit write leaves the change and answers 500",
        ...scope,
        ...guards.branches,
      },
      exclusions: {
        ...guards.exclusions,
        "handler:not-found-404": noTag("a 404", "refuse-soft-deleted-request"),
        "handler:request-in-another-building-404": noTag("a 404", "refuse-request-in-another-building"),
        "handler:unit-not-in-building-400": noTag("a handler 400", "refuse-unit-not-in-the-building"),
        "handler:assignee-not-in-company-400": noTag("a handler 400", "refuse-assignee-not-in-the-company"),
        "handler:unit-assigned": handover("a request moved to a Unit by unitId (clearing it, unitId null, IS compared: update-clear-unit-and-assignee)"),
        "handler:assignee-assigned": handover("a request assigned by assignedToId (clearing it, null, IS compared: update-clear-unit-and-assignee)"),
        "handler:audit-write-fails-after-row": auditPinned,
        ...scopeX,
      },
      auxiliary: aux,
    };
    out[`DELETE ${m.base}/:maintenanceId`] = {
      route: `DELETE ${m.base}/:maintenanceId`,
      scenarios: `scripts/p2/write-comparator/scenarios-${m.slug}-maintenance-requests-delete.json`,
      admits: m.admits,
      zod: null,
      handlerBranches: {
        "handler:2xx": `deleteMaintenanceRequest answers 200 after it marks the request deleted - nothing is removed, and the Expenses and supply usages that point at it are not touched - THEN writes its AuditLog (${BU})`,
        "handler:not-found-404": "no live request of the Building and Company has that id: 404 'Maintenance request not found'",
        "handler:request-in-another-building-404": "a request of another Building of the Company, addressed under this one: 404",
        "handler:audit-write-fails-after-row": "the request is marked deleted, THEN createAuditLog, no transaction: a failing audit write leaves it deleted and answers 500",
        ...scope,
        ...guards.branches,
      },
      exclusions: {
        ...guards.exclusions,
        "handler:not-found-404": noTag("a 404", "refuse-soft-deleted-request"),
        "handler:request-in-another-building-404": noTag("a 404", "refuse-request-in-another-building"),
        "handler:audit-write-fails-after-row": auditPinned,
        ...scopeX,
      },
      auxiliary: aux,
    };
  }
  return out;
}

/*
 * #104: THE REST OF THE FACILITY WRITES WITHOUT A PATH PARAMETER, ON BOTH MOUNTS, and the manager mount of
 * POST /facilities (a follow-up of the #132 review: that mount had no binding). Both mounts serve ONE
 * Express router (FacilityCompany.Routes.ts), so a route's two bindings differ only in the mount's guard
 * chain: the admin mount authorize(ADMIN) (src/routes/admin/index.ts), the manager mount checkRole([MANAGER])
 * then requireManagerScope (Manager.Routes.ts) - whose two refusals no derivation produces, so they are
 * named here as the mount's own branches and pinned by a scenario each.
 *
 * A branch the frozen tag vocabulary (run.ts tagMet) cannot judge is EXCLUDED WITH THE SCENARIO THAT PINS
 * IT: run.ts then fails the run unless that scenario passed - identical on both arms, with the status its
 * request expects. Nothing is dropped; the judgement is the scenario's own instead of a tag's.
 */
function facilityBindingsOnBothMounts(): Record<string, Binding> {
  const AUTH_EXCLUSION = { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR };
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const managerScope = {
    "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
    "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
  };
  const managerScopePinned = {
    "guard:manager-scope:MANAGER_NO_BUILDING": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-no-building" },
    "guard:manager-scope:BUILDING_NOT_FOUND": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-building-not-found" },
  };
  const createBranches = {
    "handler:2xx": "createCompanyFacility answers 201 (FacilityCompanyController.ts at the pinned ref; NestJS FacilityController at HEAD)",
    "handler:unique-violation-409": "P2002 on @@unique([companyId, name]) answers 409 (isUniqueConstraintViolation)",
    "handler:audit-write-fails-after-row": "prisma.facility.create, THEN createAuditLog, no transaction: a failing audit write leaves the row and answers 500",
    "handler:text-is-sanitised": "sanitizeAll (legacy-express-app.ts) rewrites HTML-significant characters before the handler stores them",
  };
  const bulkBranches = {
    "handler:2xx": "createCompanyFacilitiesBulk answers 201 with every row (FacilityCompanyController.ts at the pinned ref; NestJS FacilityController at HEAD)",
    "handler:unique-violation-409": "P2002 inside the array transaction - a stored name or a name twice in the batch - answers 409 and writes nothing",
    "handler:audit-write-fails-after-row": "the array transaction commits, THEN createAuditLog runs outside it: a failing audit write leaves the rows and answers 500 (a one-item batch, so the tag's one-row check reads it)",
    "handler:text-is-sanitised-in-items": "sanitizeAll rewrites HTML-significant characters inside items[] before the handler stores them",
  };
  const bulkExclusions = {
    "validation:items:too-short": { reason: "items is an array: its min(1) refusal is an EMPTY ARRAY, which run.ts tagMet's too-short kind (a string) cannot read", pinnedBy: "refuse-items-empty" },
    "handler:text-is-sanitised-in-items": { reason: "run.ts tagMet reads a top-level `name`; the bulk body carries the names in items[]", pinnedBy: "create-html-significant-characters" },
  };
  const bind = (route: string, scenarios: string, admits: Binding["admits"], zod: z.ZodTypeAny, branches: Record<string, string>, exclusions: Record<string, Exclusion>): Binding => ({
    route, scenarios, admits, zod, handlerBranches: branches, exclusions: { ...AUTH_EXCLUSION, ...exclusions }, auxiliary: LOGOUT,
  });
  return {
    "POST /api/v1/manager/facilities": bind("POST /api/v1/manager/facilities", "scripts/p2/write-comparator/scenarios-manager-facilities.json", MANAGER, facilityCompanyCreateSchema, { ...createBranches, ...managerScope }, managerScopePinned),
    "POST /api/v1/admin/facilities/bulk": bind("POST /api/v1/admin/facilities/bulk", "scripts/p2/write-comparator/scenarios-admin-facilities-bulk.json", ADMIN, facilityBulkCreateSchema, bulkBranches, bulkExclusions),
    "POST /api/v1/manager/facilities/bulk": bind("POST /api/v1/manager/facilities/bulk", "scripts/p2/write-comparator/scenarios-manager-facilities-bulk.json", MANAGER, facilityBulkCreateSchema, { ...bulkBranches, ...managerScope }, { ...bulkExclusions, ...managerScopePinned }),
  };
}

/*
 * #107 (P2-09, B4): PATCH .../toggle-status ON ITS THREE REGISTRATIONS - the canonical /buildings router on
 * the admin and manager mounts, and the legacy /branches alias on the admin mount (Building.Routes.ts
 * buildCoreRoutes: one handler, toggleBuildingStatus, under :buildingId or :branchId). It reads no body, so
 * no validation tag is derived. Every branch the frozen tag vocabulary (run.ts tagMet) cannot judge is
 * excluded WITH THE SCENARIO THAT PINS IT, as #104 did.
 */
function buildingToggleStatusBindings(): Record<string, Binding> {
  const AUTH_EXCLUSION = { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR };
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const branches = {
    "handler:2xx": "toggleBuildingStatus answers 200 with the toggled row (BuildingController.ts at the pinned ref; NestJS BuildingController at HEAD)",
    "handler:not-found-404": "no live Building of the actor's company has that id (findFirst with isDeleted: false) answers 404 \"<Building|Branch> not found\"",
    "handler:audit-write-fails-after-row": "prisma.building.update, THEN createAuditLog, no transaction: a failing audit write leaves the Building toggled and answers 500",
  };
  const pinned = {
    "handler:audit-write-fails-after-row": { reason: "run.ts tagMet's audit-write-fails-after-row kind reads an INSERTED Facility; this write MODIFIES a Building", pinnedBy: "partial-failure-audit-write" },
  };
  const adminPinned = {
    ...pinned,
    "handler:not-found-404": { reason: "no tag kind for a 404 in run.ts tagMet (frozen)", pinnedBy: "refuse-not-found-soft-deleted" },
  };
  const managerBranches = {
    ...branches,
    "handler:building-outside-scope-403": "denyIfManagerBuildingDenied answers 403 BUILDING_ACCESS_DENIED for a Building outside the manager's scope, before any read",
    "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
    "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
  };
  const managerPinned = {
    ...pinned,
    "handler:not-found-404": { reason: "unreachable on the manager mount: requireManagerScope keeps only LIVE Buildings in req.managerScope, so a deleted or unknown id is refused 403 BUILDING_ACCESS_DENIED by denyIfManagerBuildingDenied before the handler's findFirst (pinned by refuse-building-outside-scope)" },
    "handler:building-outside-scope-403": { reason: "no tag kind for a handler 403 in run.ts tagMet (frozen)", pinnedBy: "refuse-building-outside-scope" },
    "guard:manager-scope:MANAGER_NO_BUILDING": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-no-building" },
    "guard:manager-scope:BUILDING_NOT_FOUND": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-building-not-found" },
  };
  const bind = (route: string, scenarios: string, admits: Binding["admits"], b: Record<string, string>, x: Record<string, Exclusion>): Binding => ({
    route, scenarios, admits, zod: null, handlerBranches: b, exclusions: { ...AUTH_EXCLUSION, ...x }, auxiliary: LOGOUT,
  });
  const W = "scripts/p2/write-comparator";
  return {
    "PATCH /api/v1/admin/buildings/:buildingId/toggle-status": bind("PATCH /api/v1/admin/buildings/:buildingId/toggle-status", `${W}/scenarios-admin-buildings-toggle-status.json`, ADMIN, branches, adminPinned),
    "PATCH /api/v1/admin/branches/:branchId/toggle-status": bind("PATCH /api/v1/admin/branches/:branchId/toggle-status", `${W}/scenarios-admin-branches-toggle-status.json`, ADMIN, branches, adminPinned),
    "PATCH /api/v1/manager/buildings/:buildingId/toggle-status": bind("PATCH /api/v1/manager/buildings/:buildingId/toggle-status", `${W}/scenarios-manager-buildings-toggle-status.json`, MANAGER, managerBranches, managerPinned),
  };
}

/*
 * #107 (P2-09, B6): DELETE /buildings/:buildingId ON ITS THREE REGISTRATIONS - the same three routers as
 * toggle-status (Building.Routes.ts buildCoreRoutes: one handler, deleteBuilding). It reads no body, so no
 * validation tag is derived. The fixture's Buildings all carry dependencies, so an admin scenario that
 * deletes one clears them by setup first (one row per edit, restored after). On the manager mount
 * no DELETE can pass the handler: the manager's own active StaffAssignment is what puts a Building in scope,
 * and the handler counts it as a dependency - so the 2xx and the audit failure are unreachable there.
 */
function buildingDeleteBindings(): Record<string, Binding> {
  const AUTH_EXCLUSION = { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR };
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const branches = {
    "handler:2xx": "deleteBuilding answers 200 after setting isDeleted and flagging its Property and Address (BuildingController.ts at the pinned ref; NestJS BuildingController at HEAD)",
    "handler:not-found-404": "no live Building of the actor's company has that id (findFirst with isDeleted: false) answers 404 \"<Building|Branch> not found\"",
    "handler:has-dependencies-400": "an active staff assignment, a live unit or a live maintenance request on the Building answers 400 \"Cannot delete <building|branch>: remove dependencies first (...)\"",
    "handler:audit-write-fails-after-row": "prisma.building.update (isDeleted), the Property and Address synced, THEN createAuditLog, no transaction: a failing audit write leaves the Building deleted and answers 500",
  };
  const adminPinned = {
    "handler:not-found-404": { reason: "no tag kind for a 404 in run.ts tagMet (frozen)", pinnedBy: "refuse-already-deleted" },
    "handler:has-dependencies-400": { reason: "no tag kind for a handler 400 in run.ts tagMet (frozen)", pinnedBy: "refuse-has-dependencies" },
    "handler:audit-write-fails-after-row": { reason: "run.ts tagMet's audit-write-fails-after-row kind reads an INSERTED Facility; this write MODIFIES a Building", pinnedBy: "partial-failure-audit-write" },
  };
  const managerBranches = {
    ...branches,
    "handler:building-outside-scope-403": "denyIfManagerBuildingDenied answers 403 BUILDING_ACCESS_DENIED for a Building outside the manager's scope, before any read",
    "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
    "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
  };
  const UNREACHABLE_PAST_DEPENDENCIES = "unreachable on the manager mount: a Building is in the manager's scope only through the manager's own active StaffAssignment (resolveStaffBuildingIdsForUser), which the handler counts as a dependency, so every DELETE that passes the guards answers 400 (pinned by refuse-has-dependencies)";
  const managerPinned = {
    "handler:2xx": { reason: UNREACHABLE_PAST_DEPENDENCIES },
    "handler:audit-write-fails-after-row": { reason: UNREACHABLE_PAST_DEPENDENCIES },
    "handler:not-found-404": { reason: "unreachable on the manager mount: requireManagerScope keeps only LIVE Buildings in req.managerScope, so a deleted or unknown id is refused 403 BUILDING_ACCESS_DENIED by denyIfManagerBuildingDenied before the handler's findFirst (pinned by refuse-building-outside-scope)" },
    "handler:has-dependencies-400": { reason: "no tag kind for a handler 400 in run.ts tagMet (frozen)", pinnedBy: "refuse-has-dependencies" },
    "handler:building-outside-scope-403": { reason: "no tag kind for a handler 403 in run.ts tagMet (frozen)", pinnedBy: "refuse-building-outside-scope" },
    "guard:manager-scope:MANAGER_NO_BUILDING": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-no-building" },
    "guard:manager-scope:BUILDING_NOT_FOUND": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-building-not-found" },
  };
  const bind = (route: string, scenarios: string, admits: Binding["admits"], b: Record<string, string>, x: Record<string, Exclusion>): Binding => ({
    route, scenarios, admits, zod: null, handlerBranches: b, exclusions: { ...AUTH_EXCLUSION, ...x }, auxiliary: LOGOUT,
  });
  const W = "scripts/p2/write-comparator";
  return {
    "DELETE /api/v1/admin/buildings/:buildingId": bind("DELETE /api/v1/admin/buildings/:buildingId", `${W}/scenarios-admin-buildings-delete.json`, ADMIN, branches, adminPinned),
    "DELETE /api/v1/admin/branches/:branchId": bind("DELETE /api/v1/admin/branches/:branchId", `${W}/scenarios-admin-branches-delete.json`, ADMIN, branches, adminPinned),
    "DELETE /api/v1/manager/buildings/:buildingId": bind("DELETE /api/v1/manager/buildings/:buildingId", `${W}/scenarios-manager-buildings-delete.json`, MANAGER, managerBranches, managerPinned),
  };
}

/*
 * #107 (P2-09, B5): PUT /buildings/:buildingId ON ITS THREE REGISTRATIONS - the same three routers as
 * toggle-status and DELETE (Building.Routes.ts buildCoreRoutes: one handler, updateBuilding). Its body is
 * read by buildingUpdateSchema, so the validation tags are derived from that schema. The handler's own
 * 400s (a second head office, a refused pin) and its 404 have no tag kind in run.ts tagMet (frozen), so each
 * is excluded WITH THE SCENARIO THAT PINS IT, as B4 and B6 did. On the manager mount the out-of-scope 403
 * comes BEFORE the schema (denyIfManagerBuildingDenied, then safeParse): its scenario sends an invalid body.
 */
function buildingPutBindings(): Record<string, Binding> {
  const AUTH_EXCLUSION = { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR };
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const branches = {
    "handler:2xx": "updateBuilding answers 200 with the edited row after writing the patch, syncing the Address and applying the pin (BuildingController.ts at the pinned ref; NestJS BuildingController at HEAD)",
    "handler:not-found-404": "no live Building of the actor's company has that id (findFirst with isDeleted: false) answers 404 \"<Building|Branch> not found\"",
    "handler:head-office-taken-400": "isHeadOffice: true while another live Building of the company is its head office answers 400 \"Company already has a head office building\"",
    "handler:pin-refused-400": "a pin outside the Building's country (validateBuildingPin) answers 400 { error, code: PIN_OUT_OF_COUNTRY } before anything is saved",
    "handler:audit-write-fails-after-row": "prisma.building.update and the Address sync, THEN createAuditLog, no transaction: a failing audit write leaves the Building edited and answers 500",
  };
  const pinned = {
    "handler:head-office-taken-400": { reason: "no tag kind for a handler 400 in run.ts tagMet (frozen)", pinnedBy: "refuse-second-head-office" },
    "handler:pin-refused-400": { reason: "no tag kind for a handler 400 in run.ts tagMet (frozen)", pinnedBy: "refuse-pin-out-of-country" },
    "handler:audit-write-fails-after-row": { reason: "run.ts tagMet's audit-write-fails-after-row kind reads an INSERTED Facility; this write MODIFIES a Building", pinnedBy: "partial-failure-audit-write" },
  };
  const adminPinned = {
    ...pinned,
    "handler:not-found-404": { reason: "no tag kind for a 404 in run.ts tagMet (frozen)", pinnedBy: "refuse-not-found-soft-deleted" },
  };
  const managerBranches = {
    ...branches,
    "handler:building-outside-scope-403": "denyIfManagerBuildingDenied answers 403 BUILDING_ACCESS_DENIED for a Building outside the manager's scope, before the body is validated and before any read",
    "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
    "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
  };
  const managerPinned = {
    ...pinned,
    "handler:not-found-404": { reason: "unreachable on the manager mount: requireManagerScope keeps only LIVE Buildings in req.managerScope, so a deleted or unknown id is refused 403 BUILDING_ACCESS_DENIED by denyIfManagerBuildingDenied before the handler's findFirst (pinned by refuse-building-outside-scope)" },
    "handler:building-outside-scope-403": { reason: "no tag kind for a handler 403 in run.ts tagMet (frozen)", pinnedBy: "refuse-building-outside-scope" },
    "guard:manager-scope:MANAGER_NO_BUILDING": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-no-building" },
    "guard:manager-scope:BUILDING_NOT_FOUND": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-building-not-found" },
  };
  const bind = (route: string, scenarios: string, admits: Binding["admits"], b: Record<string, string>, x: Record<string, Exclusion>): Binding => ({
    route, scenarios, admits, zod: buildingUpdateSchema, handlerBranches: b, exclusions: { ...AUTH_EXCLUSION, ...x }, auxiliary: LOGOUT,
  });
  const W = "scripts/p2/write-comparator";
  return {
    "PUT /api/v1/admin/buildings/:buildingId": bind("PUT /api/v1/admin/buildings/:buildingId", `${W}/scenarios-admin-buildings-put.json`, ADMIN, branches, adminPinned),
    "PUT /api/v1/admin/branches/:branchId": bind("PUT /api/v1/admin/branches/:branchId", `${W}/scenarios-admin-branches-put.json`, ADMIN, branches, adminPinned),
    "PUT /api/v1/manager/buildings/:buildingId": bind("PUT /api/v1/manager/buildings/:buildingId", `${W}/scenarios-manager-buildings-put.json`, MANAGER, managerBranches, managerPinned),
  };
}

/*
 * #104: PUT AND DELETE /facilities/:facilityId ON BOTH MOUNTS. One Express router served both (FacilityCompany.Routes.ts),
 * so a route's two bindings differ only in the mount's guard chain, exactly as facilityBindingsOnBothMounts' do.
 * The 404 a missing or soft-deleted row answers has no tag kind in run.ts tagMet, so it is excluded WITH the
 * scenario that pins it; so are the manager mount's two scope refusals.
 */
function facilityByIdBindingsOnBothMounts(): Record<string, Binding> {
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const managerScope = {
    "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
    "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
  };
  const managerScopePinned = {
    "guard:manager-scope:MANAGER_NO_BUILDING": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-no-building" },
    "guard:manager-scope:BUILDING_NOT_FOUND": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-building-not-found" },
  };
  const putBranches = {
    "handler:2xx": "updateCompanyFacility answers 200 (FacilityCompanyController.ts at the pinned ref; NestJS FacilityController at HEAD)",
    "handler:not-found-404": "no live Facility of the actor's company has that id (findFirst with isDeleted: false) answers 404",
    "handler:unique-violation-409": "P2002 on @@unique([companyId, name]) answers 409 (isUniqueConstraintViolation)",
    "handler:audit-write-fails-after-row": "prisma.facility.update, THEN createAuditLog, no transaction: a failing audit write leaves the change and answers 500",
  };
  const deleteBranches = {
    "handler:2xx": "deleteCompanyFacility answers 200 after setting isDeleted (FacilityCompanyController.ts at the pinned ref; NestJS FacilityController at HEAD)",
    "handler:not-found-404": "no live Facility of the actor's company has that id (findFirst with isDeleted: false) answers 404",
    "handler:audit-write-fails-after-row": "prisma.facility.update (isDeleted), THEN createAuditLog, no transaction: a failing audit write leaves the row deleted and answers 500",
  };
  const notFound = (pinnedBy: string) => ({ "handler:not-found-404": { reason: "no tag kind for a 404 in run.ts tagMet (frozen)", pinnedBy } });
  const aux = (mount: "admin" | "manager") => ({
    [`POST /api/v1/${mount}/facilities`]: "creates the Facility the scenario then addresses: the fixture holds none",
    "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED",
  });
  const bind = (verb: "PUT" | "DELETE", mount: "admin" | "manager"): Binding => {
    const route = `${verb} /api/v1/${mount}/facilities/:facilityId`;
    return {
      route,
      scenarios: `scripts/p2/write-comparator/scenarios-${mount}-facilities-${verb.toLowerCase()}.json`,
      admits: mount === "admin" ? ADMIN : MANAGER,
      zod: verb === "PUT" ? facilityUpdateSchema : null,
      handlerBranches: { ...(verb === "PUT" ? putBranches : deleteBranches), ...(mount === "manager" ? managerScope : {}) },
      exclusions: {
        "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR,
        ...notFound(verb === "PUT" ? "refuse-soft-deleted-row" : "refuse-already-deleted"),
        ...(mount === "manager" ? managerScopePinned : {}),
      },
      auxiliary: aux(mount),
    };
  };
  const out: Record<string, Binding> = {};
  for (const verb of ["PUT", "DELETE"] as const) for (const mount of ["admin", "manager"] as const) out[`${verb} /api/v1/${mount}/facilities/:facilityId`] = bind(verb, mount);
  return out;
}

/*
 * #106 (P2-08, P1): POST /persons, on the admin mount only (src/routes/admin/index.ts mounts Person.Routes.ts; the
 * manager mount has no /persons). The schema is the route's own (PersonValidation.ts, moved verbatim out of the
 * Express controller). Every branch the frozen tag vocabulary (run.ts tagMet) cannot judge is excluded WITH THE
 * SCENARIO THAT PINS IT, as #104 and #107 did.
 *
 * BACKLOG ITEM 1 - THE OWNER FIELD ON THE THREE DOORS (plan 01-buildings-core.md section 5; owner ruling Q4).
 * POST /persons is the inline "add them here" of the building owner field: each door refuses an attachment that
 * names no owner with core's OWNER_REQUIRED (building-owner.ts assertOwnerGiven, 409), and the form then records the
 * owner here. Each door is an AUXILIARY request of a scenario that ends by recording that owner, so the refusal of
 * each door is compared on both arms, byte for byte, in this route's report. The doors themselves stay on Express
 * (slice 12 classifies and ports them); the assoc and sales doors stand behind their Module switch (layer 0
 * ENABLED_MODULES, set for both arms by the as-run script; layer 1 the Entitlement, made active by a setup edit).
 */
function personBindings(): Record<string, Binding> {
  const route = "POST /api/v1/admin/persons";
  const doorPinned = (door: string, pinnedBy: string): Exclusion => ({
    reason: `no tag kind for a door's refusal in run.ts tagMet (frozen); the ${door} door is an auxiliary request of the scenario that pins it`,
    pinnedBy,
  });
  return {
    [route]: {
      route,
      scenarios: "scripts/p2/write-comparator/scenarios-admin-persons.json",
      admits: { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" },
      zod: personRecordSchema,
      handlerBranches: {
        "handler:2xx": "recordPersonHandler answers 201 { success, data: <the Person row>, warnings: { possibleDuplicates } } (person-directory.controller.ts at the pinned ref; NestJS PersonController at HEAD)",
        "handler:needs-contact-400": "recordPerson refuses a Person with neither a phone nor an email after trimming: 400 PERSON_NEEDS_CONTACT (R10-B11 (a))",
        "handler:possible-duplicates-warning": "a Person with the same phone, ID or passport number in the Company is reported under warnings.possibleDuplicates and never blocks (R10-B10 (a))",
        "handler:audit-write-fails-after-row": "the Person is created, THEN createAuditLog, no transaction: a failing audit write leaves the Person and answers 500",
        "handler:text-is-sanitised": "sanitizeAll (legacy-express-app.ts) rewrites HTML-significant characters before the handler stores them",
        "door:pm:OWNER_REQUIRED": "POST /api/v1/admin/pm/buildings/:buildingId/attachment with no owner answers 409 OWNER_REQUIRED (building-owner.ts assertOwnerGiven)",
        "door:assoc:OWNER_REQUIRED": "POST /api/v1/admin/associations/buildings/:buildingId/attachment with no head owner answers 409 OWNER_REQUIRED",
        "door:sales:OWNER_REQUIRED": "POST /api/v1/admin/sales/buildings/:buildingId/attachment with no seller answers 409 OWNER_REQUIRED",
      },
      exclusions: {
        "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR,
        "handler:needs-contact-400": { reason: "no tag kind for a service rule's 400 in run.ts tagMet (frozen)", pinnedBy: "refuse-no-phone-or-email" },
        "handler:possible-duplicates-warning": { reason: "no tag kind for a 2xx body's warning in run.ts tagMet (frozen)", pinnedBy: "create-duplicate-phone-warns" },
        "handler:audit-write-fails-after-row": { reason: "run.ts tagMet's audit-write-fails-after-row kind reads an INSERTED Facility; this write inserts a Person", pinnedBy: "partial-failure-audit-write" },
        "door:pm:OWNER_REQUIRED": doorPinned("pm", "door-pm-owner-required-then-record"),
        "door:assoc:OWNER_REQUIRED": doorPinned("assoc", "door-assoc-owner-required-then-record"),
        "door:sales:OWNER_REQUIRED": doorPinned("sales", "door-sales-owner-required-then-record"),
      },
      auxiliary: {
        "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED",
        "POST /api/v1/admin/pm/buildings/:buildingId/attachment": "the pm door, refused OWNER_REQUIRED before anything is written; its owner is then recorded here",
        "POST /api/v1/admin/associations/buildings/:buildingId/attachment": "the assoc door, refused OWNER_REQUIRED before anything is written; its head owner is then recorded here",
        "POST /api/v1/admin/sales/buildings/:buildingId/attachment": "the sales door, refused OWNER_REQUIRED before anything is written; its seller is then recorded here",
      },
    },
  };
}

/*
 * #141: THE BUILDING PICTURE UPLOADS (B2 image, B3 gallery, #107). They read multer's form-data, so their
 * scenarios send a `multipart` body (multipart.ts) and the stored pictures - data URLs while no object store is
 * configured (uploaded-image-url.ts; owner ruling of 6 Dec, #122) - are compared by fingerprint (large-fields.ts).
 * Neither route has a request-body schema: multer reads the parts, the handler picks them by field name.
 *
 * #107 (P2-09, B2/B3): ON THEIR THREE REGISTRATIONS - the same three routers as the other Building edits
 * (Building.Routes.ts buildCoreRoutes; the /branches alias kept `:buildingId` for these two). A branch the frozen
 * tag vocabulary (run.ts tagMet) cannot judge is excluded WITH THE SCENARIO THAT PINS IT; a branch no scenario can
 * reach on this lane is excluded with the reason and the test that holds it instead.
 */
function buildingPictureUploadBindings(): Record<string, Binding> {
  const AUTH_EXCLUSION = { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR };
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const HELD_BY_HANDOVER = "src/gateway/building-pictures-handover.test.ts (raw bytes against the Express recording at the pin)";
  const branchesOf = (kind: "image" | "gallery"): Record<string, string> =>
    kind === "image"
      ? {
          "handler:2xx": "uploadBuildingImage answers 200 { success, url, message } after a BUILDING_COVER Document and Building.imageUrl are written (BuildingController.ts at the pinned ref; NestJS BuildingController at HEAD)",
          "handler:not-found-404": "no live Building of the actor's company has that id (findFirst with isDeleted: false) answers 404 \"Building not found\" - on every mount",
          "handler:no-picture-400": "no part named image, file or logo answers 400 \"No image file uploaded\", writing nothing",
          "handler:too-large-400": "a cover over 5 MB answers 400 \"Building image must be 5MB or smaller\", writing nothing",
          "handler:not-stored-500": "the object store refusing the picture answers 500 with its error",
        }
      : {
          "handler:2xx": "uploadBuildingGallery answers 200 { success, data: [{ id, url, name }], message }, one BUILDING_GALLERY Document per gallery part (BuildingController.ts at the pinned ref; NestJS BuildingController at HEAD)",
          "handler:not-found-404": "no live Building of the actor's company has that id (findFirst with isDeleted: false) answers 404 \"Building not found\" - on every mount",
          "handler:no-picture-400": "no part named gallery or file, or starting gallery_ or document_, answers 400 \"No gallery files uploaded\", writing nothing",
          "handler:too-large-400": "a gallery picture over 2 MB answers 400 \"Each gallery image must be 2MB or smaller (<name>)\", writing nothing",
          "handler:not-stored-500": "the object store refusing a picture answers 500 with its error, the pictures before it left recorded",
          "handler:no-uploader-401": "no req.user.id answers 401 \"Authenticated user is required to upload gallery images\"",
        };
  const pinnedOf = (kind: "image" | "gallery"): Record<string, Exclusion> => ({
    "handler:no-picture-400": { reason: "no tag kind for a handler 400 in run.ts tagMet (frozen)", pinnedBy: kind === "image" ? "refuse-form-with-no-picture" : "refuse-form-with-no-gallery-picture" },
    "handler:too-large-400": { reason: `multipart.ts sends committed fixtures/ files only, and the limit needs a picture over ${kind === "image" ? "5" : "2"} MB in the repository; held by ${HELD_BY_HANDOVER}, which builds one in memory, and by the service's unit test` },
    "handler:not-stored-500": { reason: "unreachable on this lane: the arms run with no object store configured (DO_SPACES_* empty), and uploadFile's fallback then always succeeds; held by the service's unit test (a refusing store)" },
    ...(kind === "gallery" ? { "handler:no-uploader-401": { reason: "unreachable behind authenticate, which sets req.user.id on every request it lets through; held by the service's unit test" } } : {}),
  });
  const managerScope = {
    "handler:building-outside-scope-403": "denyIfManagerBuildingDenied answers 403 BUILDING_ACCESS_DENIED for a Building outside the manager's scope, before any read",
    "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
    "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
  };
  const managerPinned = {
    "handler:not-found-404": { reason: "unreachable on the manager mount: requireManagerScope keeps only LIVE Buildings in req.managerScope, so a deleted or unknown id is refused 403 BUILDING_ACCESS_DENIED by denyIfManagerBuildingDenied before the handler's findFirst (pinned by refuse-building-outside-scope)" },
    "handler:building-outside-scope-403": { reason: "no tag kind for a handler 403 in run.ts tagMet (frozen)", pinnedBy: "refuse-building-outside-scope" },
    "guard:manager-scope:MANAGER_NO_BUILDING": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-no-building" },
    "guard:manager-scope:BUILDING_NOT_FOUND": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-building-not-found" },
  };
  const bind = (mount: "admin" | "branches" | "manager", kind: "image" | "gallery"): Binding => {
    const base = { admin: "/api/v1/admin/buildings", branches: "/api/v1/admin/branches", manager: "/api/v1/manager/buildings" }[mount];
    const file = { admin: "admin-buildings", branches: "admin-branches", manager: "manager-buildings" }[mount];
    return {
      route: `POST ${base}/upload/:buildingId/${kind}`,
      scenarios: `scripts/p2/write-comparator/scenarios-${file}-upload-${kind}.json`,
      admits: mount === "manager" ? MANAGER : ADMIN,
      zod: null,
      handlerBranches: { ...branchesOf(kind), ...(mount === "manager" ? managerScope : {}) },
      exclusions: {
        ...AUTH_EXCLUSION,
        ...pinnedOf(kind),
        ...(mount === "manager" ? managerPinned : { "handler:not-found-404": { reason: "no tag kind for a 404 in run.ts tagMet (frozen)", pinnedBy: "refuse-not-found-soft-deleted" } }),
      },
      auxiliary: LOGOUT,
    };
  };
  const out: Record<string, Binding> = {};
  for (const mount of ["admin", "branches", "manager"] as const) for (const kind of ["image", "gallery"] as const) { const b = bind(mount, kind); out[b.route] = b; }
  return out;
}

/*
 * #105 (P2-07, T1-T4): THE UNIT-TYPE WRITES, ON BOTH MOUNTS. One Express router served both
 * (UnitTypeCompany.Routes.ts), so a route's two bindings differ only in the mount's guard chain, as the facility
 * bindings do. The schemas are the routes' own (UnitTypeValidation.ts, unchanged by the port).
 *
 * THE MONEY TERM. UnitType.serviceChargeRate is the Management Charge rate (MONEY-VERDICTS.md:80) that
 * resolveServiceChargeRate (services/service-charge-rate.service.ts) charges every Unit of the type that has no
 * override. Each PUT and DELETE file carries scenarios whose auxiliary read is an Owner's Units tab
 * (GET /owners/:ownerId/units, Express on both arms), which answers each Unit's RESOLVED serviceCharge - so the
 * resolution after the write is compared on both arms, not only the stored rate. The stored rate itself is a
 * column of the declared model UnitType, compared in every changed row (R2-R6).
 *
 * Every branch the frozen tag vocabulary (run.ts tagMet) cannot judge is excluded WITH THE SCENARIO THAT PINS IT.
 */
function unitTypeBindings(): Record<string, Binding> {
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const managerScope = {
    "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
    "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
  };
  const managerScopePinned = {
    "guard:manager-scope:MANAGER_NO_BUILDING": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-no-building" },
    "guard:manager-scope:BUILDING_NOT_FOUND": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-building-not-found" },
  };
  const auditPinned: Exclusion = { reason: "run.ts tagMet's audit-write-fails-after-row kind reads an INSERTED Facility; this write's row is a UnitType", pinnedBy: "partial-failure-audit-write" };
  const notFoundPinned = (pinnedBy: string): Exclusion => ({ reason: "no tag kind for a 404 in run.ts tagMet (frozen)", pinnedBy });
  const branches = {
    create: {
      "handler:2xx": "createCompanyUnitType answers 201 (UnitTypeCompanyController.ts at the pinned ref; NestJS UnitTypeController at HEAD)",
      "handler:unique-violation-409": "P2002 on @@unique([companyId, name]) answers 409 (isUniqueConstraintViolation)",
      "handler:audit-write-fails-after-row": "prisma.unitType.create, THEN createAuditLog, no transaction: a failing audit write leaves the row and answers 500",
      "handler:text-is-sanitised": "sanitizeAll (legacy-express-app.ts) rewrites HTML-significant characters before the handler stores them",
    },
    bulk: {
      "handler:2xx": "createCompanyUnitTypesBulk answers 201 { success, data: { created, errors: [] } } when every item is created",
      "handler:partial-207": "some items created, some refused: 207 { success, data: { created, errors }, message: 'Created n ...; m failed' }",
      "handler:batch-duplicate": "a name twice in the batch, compared trimmed and lower-cased, refuses the later item: 'Duplicate name in this batch (same as row k)'",
      "handler:existing-includes-soft-deleted": "the pre-read of the Company's names has no isDeleted filter, so a name only a soft-deleted type holds is refused",
      "handler:unique-violation-409": "nothing created: 409 { success: false, data: { created: [], errors }, error: <the first error> }",
      "handler:audit-write-fails-after-row": "each item's row is created and listed under `created` BEFORE its audit write; a failing audit write is caught per item, so the item is listed under `errors` too and the batch answers 207",
      "handler:text-is-sanitised-in-items": "sanitizeAll rewrites HTML-significant characters inside items[] before the handler stores them",
    },
    put: {
      "handler:2xx": "updateCompanyUnitType answers 200 (UnitTypeCompanyController.ts at the pinned ref; NestJS UnitTypeController at HEAD)",
      "handler:not-found-404": "no live UnitType of the actor's company has that id (findFirst with isDeleted: false) answers 404",
      "handler:unique-violation-409": "P2002 on @@unique([companyId, name]) answers 409 (isUniqueConstraintViolation)",
      "handler:audit-write-fails-after-row": "prisma.unitType.update, THEN createAuditLog, no transaction: a failing audit write leaves the change and answers 500",
    },
    delete: {
      "handler:2xx": "deleteCompanyUnitType answers 200 after setting isDeleted true and isActive false (UnitTypeCompanyController.ts at the pinned ref; NestJS UnitTypeController at HEAD)",
      "handler:not-found-404": "no live UnitType of the actor's company has that id (findFirst with isDeleted: false) answers 404",
      "handler:audit-write-fails-after-row": "prisma.unitType.update (isDeleted, isActive), THEN createAuditLog, no transaction: a failing audit write leaves the row deleted and answers 500",
    },
  };
  const exclusions = {
    create: { "handler:audit-write-fails-after-row": auditPinned } as Record<string, Exclusion>,
    bulk: {
      "validation:items:too-short": { reason: "items is an array: its min(1) refusal is an EMPTY ARRAY, which run.ts tagMet's too-short kind (a string) cannot read", pinnedBy: "refuse-items-empty" },
      "handler:partial-207": { reason: "no tag kind for a 207 in run.ts tagMet (frozen)", pinnedBy: "bulk-partial-207" },
      "handler:batch-duplicate": { reason: "no tag kind for a per-item refusal in run.ts tagMet (frozen)", pinnedBy: "bulk-duplicate-in-batch-case-insensitive" },
      "handler:existing-includes-soft-deleted": { reason: "no tag kind for a per-item refusal in run.ts tagMet (frozen)", pinnedBy: "refuse-name-of-a-soft-deleted-type" },
      "handler:audit-write-fails-after-row": auditPinned,
      "handler:text-is-sanitised-in-items": { reason: "run.ts tagMet reads a top-level `name`; the bulk body carries the names in items[]", pinnedBy: "bulk-html-significant-characters" },
    } as Record<string, Exclusion>,
    put: { "handler:not-found-404": notFoundPinned("refuse-soft-deleted-row"), "handler:audit-write-fails-after-row": auditPinned } as Record<string, Exclusion>,
    delete: { "handler:not-found-404": notFoundPinned("refuse-already-deleted"), "handler:audit-write-fails-after-row": auditPinned } as Record<string, Exclusion>,
  };
  const zod = { create: unitTypeCreateSchema, bulk: unitTypeBulkCreateSchema, put: unitTypeUpdateSchema, delete: null };
  const ownerUnits = (mount: "admin" | "manager") => ({
    [`GET /api/v1/${mount}/owners/:ownerId/units?limit=50`]:
      "the Owner's Units tab (OwnerProfileController.listOwnerUnits, Express on both arms): each Unit's RESOLVED Management Charge (resolveServiceChargeRate) after the unit-type write - the read-back of the money term",
  });
  const aux = (kind: "create" | "bulk" | "put" | "delete", mount: "admin" | "manager"): Record<string, string> => ({
    "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED",
    ...(kind === "put" || kind === "delete" ? { [`POST /api/v1/${mount}/unit-types`]: "creates the UnitType the scenario then addresses" } : {}),
    ...(kind === "put" || kind === "delete" ? ownerUnits(mount) : {}),
  });
  const out: Record<string, Binding> = {};
  for (const mount of ["admin", "manager"] as const) {
    for (const kind of ["create", "bulk", "put", "delete"] as const) {
      const base = `/api/v1/${mount}/unit-types`;
      const route = { create: `POST ${base}`, bulk: `POST ${base}/bulk`, put: `PUT ${base}/:unitTypeId`, delete: `DELETE ${base}/:unitTypeId` }[kind];
      const slug = { create: "", bulk: "-bulk", put: "-put", delete: "-delete" }[kind];
      out[route] = {
        route,
        scenarios: `scripts/p2/write-comparator/scenarios-${mount}-unit-types${slug}.json`,
        admits: mount === "admin" ? ADMIN : MANAGER,
        zod: zod[kind],
        handlerBranches: { ...branches[kind], ...(mount === "manager" ? managerScope : {}) },
        exclusions: { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR, ...exclusions[kind], ...(mount === "manager" ? managerScopePinned : {}) },
        auxiliary: aux(kind, mount),
      };
    }
  }
  return out;
}

/*
 * #108 (P2-10): EVERY UNIT WRITE ON THE THREE BUILDING-UNIT REGISTRATIONS AND ON /units OF BOTH MOUNTS - 18 routes.
 * Building.Routes.ts built ONE units router (buildUnitsRoutes) and src/routes/admin/index.ts mounted it at
 * /buildings/:buildingId/units and at the legacy alias /branches/:branchId/units, Manager.Routes.ts at
 * /buildings/:buildingId/units; UnitCompany.Routes.ts served /units on both mounts. A route's bindings differ only
 * in the mount's guard chain.
 *
 * THE MONEY TERMS. A Unit's five rents and its serviceChargeOverride (the Management Charge override) are written
 * to the Unit (the ADR-018 mirror) and to its pm RentalProfile in one transaction; unitTypeId decides the rate it
 * resolves to when it has no override (resolveServiceChargeRate). The PUT files read the Owner's Units tab
 * (GET /owners/:ownerId/units, Express on both arms) after each override or type write, so the RESOLVED charge is
 * compared as a response; as-run.sh adds a per-database checksum over every Unit's money columns.
 *
 * WHAT THE COMPARATOR CANNOT SEND. It sends a body verbatim, and a row's id differs by design across the arms
 * (ADR-055): a body naming a row by id (bulk-assign-type's unitIds and unitTypeId; a facilityId or unitTypeId on
 * a create or update) cannot name the same row on both. So those successes are EXCLUDED here, each with its reason,
 * and compared instead - with the resolved charge read back - in src/gateway/units-handover.test.ts at the pin.
 *
 * Every branch the frozen tag vocabulary (run.ts tagMet) cannot judge is excluded WITH THE SCENARIO THAT PINS IT.
 */
function unitBindings(): Record<string, Binding> {
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const managerScope = {
    "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
    "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
  };
  const managerScopePinned: Record<string, Exclusion> = {
    "guard:manager-scope:MANAGER_NO_BUILDING": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-no-building" },
    "guard:manager-scope:BUILDING_NOT_FOUND": { reason: "no tag kind for the manager-scope guard in run.ts tagMet (frozen)", pinnedBy: "refuse-manager-building-not-found" },
  };
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const auditPinned: Exclusion = { reason: "run.ts tagMet's audit-write-fails-after-row kind reads an INSERTED Facility; this write's row is a Unit", pinnedBy: "partial-failure-audit-write" };
  const planLimit: Exclusion = { reason: "UNREACHABLE ON BOTH ARMS: checkPlanLimit(companyId, 'units') returns without refusing whatever the plan holds (owner un-record ruling 4, 16 Nov 2026: units are never counted - utils/plan-limits.ts). The branch stays in the handler; src/gateway/units-handover.test.ts records a Company whose plan caps units at ONE creating units with no refusal" };
  const bodyIds = (what: string): Exclusion => ({ reason: `${what}: the request names rows BY ID in its body, which the comparator sends verbatim while the ids differ by design across the arms (ADR-055); compared in src/gateway/units-handover.test.ts` });
  const H = "BuildingUnitController.ts at the pinned ref; NestJS UnitController at HEAD";
  const C = "UnitCompanyController.ts at the pinned ref; NestJS UnitController at HEAD";
  const scopeOrNotFound = (manager: boolean): [Record<string, string>, Record<string, Exclusion>] =>
    manager
      ? [{ "handler:building-outside-scope-403": `a Building outside the manager's assignments answers 403 BUILDING_ACCESS_DENIED before anything else is read (${H})` }, { "handler:building-outside-scope-403": noTag("a 403", "refuse-building-outside-scope") }]
      : [{ "handler:building-not-found-404": `no live Building of the Company has that id: 404 'Building not found' (${H})` }, { "handler:building-not-found-404": noTag("a 404", "refuse-building-soft-deleted") }];

  const out: Record<string, Binding> = {};
  const mounts = [
    { key: "admin", base: "/api/v1/admin/buildings/:buildingId/units", slug: "admin-buildings", admits: ADMIN, owners: "/api/v1/admin/owners/:ownerId/units?limit=50" },
    { key: "branches", base: "/api/v1/admin/branches/:branchId/units", slug: "admin-branches", admits: ADMIN, owners: "/api/v1/admin/owners/:ownerId/units?limit=50" },
    { key: "manager", base: "/api/v1/manager/buildings/:buildingId/units", slug: "manager-buildings", admits: MANAGER, owners: "/api/v1/manager/owners/:ownerId/units?limit=50" },
  ] as const;
  for (const m of mounts) {
    const manager = m.key === "manager";
    const [scopeB, scopeX] = scopeOrNotFound(manager);
    const common = (kind: string) => ({
      branches: { ...(manager ? managerScope : {}) } as Record<string, string>,
      exclusions: { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR, ...(manager ? managerScopePinned : {}) } as Record<string, Exclusion>,
      aux: {
        "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED",
        ...(kind === "put" || kind === "delete" ? { [`POST ${m.base}`]: "creates the Unit the scenario then addresses" } : {}),
        ...(kind === "put"
          ? { [`GET ${m.owners}`]: "the Owner's Units tab (OwnerProfileController.listOwnerUnits, Express on both arms): each Unit's RESOLVED Management Charge after the unit write - the read-back of the money term" }
          : {}),
      } as Record<string, string>,
    });
    const kinds = {
      create: {
        route: `POST ${m.base}`,
        file: "",
        zod: unitCreateSchema,
        branches: {
          "handler:2xx": `createUnit answers 201 after ONE transaction writes the Unit and its pm RentalProfile, the Building's Property first created when it has none (${H})`,
          "handler:unique-violation-409": "P2002 on (buildingId, unitNumber) answers 409 (isUniqueConstraintViolation)",
          "handler:audit-write-fails-after-row": "the transaction commits, THEN createAuditLog, outside it: a failing audit write leaves the Unit and answers 500",
          "handler:plan-limit-403": "checkPlanLimit(companyId, 'units') would refuse 403 { code, limit, current, planName, requested } before the Building is read; it never does (units are never counted)",
          "handler:floor-400": "validateUnitFloor: a floor outside 1..floors answers 400",
          "handler:facility-400": "assertFacilityInCompany: no live Facility of the Company answers 400",
          "handler:unit-type-400": "assertUnitTypeInCompany: no live, active Unit Type of the Company answers 400",
          ...scopeB,
        },
        exclusions: {
          "handler:audit-write-fails-after-row": auditPinned,
          "handler:plan-limit-403": planLimit,
          "handler:floor-400": noTag("a handler 400", "refuse-floor-above-the-building"),
          "handler:facility-400": noTag("a handler 400", "refuse-facility-not-found"),
          "handler:unit-type-400": noTag("a handler 400", "refuse-unit-type-not-found"),
          ...scopeX,
        },
      },
      bulk: {
        route: `POST ${m.base}/bulk`,
        file: "-bulk",
        zod: bulkUnitCreateSchema,
        branches: {
          "handler:2xx": `createUnitsBulk answers 201 { created, skipped } after ONE transaction writes every Unit and its RentalProfile (${H})`,
          "handler:unique-violation-409": "a number a live Unit holds, without skipExisting: 409 with conflictingUnitNumbers (P2002 in the transaction answers 409 too)",
          "handler:nothing-to-create-409": "skipExisting with every number taken: 409 'No units to create' with the skipped list",
          "handler:batch-duplicate-400": "a number twice in the batch answers 400",
          "handler:floors-not-set-400": "a Building with no floor count answers 400 before the body is validated",
          "handler:floor-400": "a row's floor outside 1..floors answers 400 'Row n: floor must be between 1 and N'",
          "handler:facility-400": "a row's facility not live in the Company answers 400",
          "handler:unit-type-400": "a row's Unit Type not live and active in the Company answers 400",
          "handler:plan-limit-403": "checkPlanLimit(companyId, 'units', toCreate.length) would refuse 403 after the rows are resolved; it never does (units are never counted)",
          "handler:audit-write-fails-after-row": "the transaction commits, THEN the one audit row, outside it: a failing audit write leaves the Units and answers 500",
          ...scopeB,
        },
        exclusions: {
          "handler:nothing-to-create-409": noTag("this 409", "refuse-nothing-left-to-create"),
          "handler:batch-duplicate-400": noTag("a handler 400", "refuse-duplicate-in-batch"),
          "handler:floors-not-set-400": noTag("a handler 400", "refuse-building-floors-not-set"),
          "handler:floor-400": noTag("a handler 400", "refuse-row-floor-out-of-range"),
          "handler:facility-400": noTag("a handler 400", "refuse-row-facility-not-found"),
          "handler:unit-type-400": noTag("a handler 400", "refuse-row-unit-type-not-found"),
          "handler:plan-limit-403": planLimit,
          "handler:audit-write-fails-after-row": auditPinned,
          ...scopeX,
        },
      },
      put: {
        route: `PUT ${m.base}/:unitId`,
        file: "-put",
        zod: unitUpdateSchema,
        branches: {
          "handler:2xx": `updateUnit answers 200 after ONE transaction writes the Unit and hands its changed rental values to pm (${H})`,
          "handler:unique-violation-409": "P2002 on (buildingId, unitNumber) answers 409",
          "handler:unit-not-found-404": "no live Unit of the Building and Company has that id: 404 'Unit not found' (read BEFORE the Building)",
          "handler:floor-400": "validateUnitFloor on the floor the Unit will have (the body's, else its own) answers 400",
          "handler:facility-400": "a facility not live in the Company answers 400",
          "handler:unit-type-400": "a Unit Type not live and active in the Company answers 400",
          "handler:unit-type-assigned": "a unitTypeId in the body re-points the Unit at that type's rate",
          "handler:audit-write-fails-after-row": "the transaction commits, THEN createAuditLog, outside it: a failing audit write leaves the change and answers 500",
          ...scopeB,
        },
        exclusions: {
          "handler:unit-not-found-404": noTag("a 404", "refuse-unit-soft-deleted"),
          "handler:floor-400": noTag("a handler 400", m.key === "branches" ? "refuse-ground-floor-unit-without-a-floor" : "refuse-floor-above-the-building"),
          "handler:facility-400": noTag("a handler 400", "refuse-facility-not-found"),
          "handler:unit-type-400": noTag("a handler 400", "refuse-unit-type-not-found"),
          "handler:unit-type-assigned": bodyIds("a Unit re-typed by unitTypeId (clearing it, unitTypeId null, IS compared: update-clear-unit-type-reads-back)"),
          "handler:audit-write-fails-after-row": auditPinned,
          ...scopeX,
        },
      },
      delete: {
        route: `DELETE ${m.base}/:unitId`,
        file: "-delete",
        zod: null,
        branches: {
          "handler:2xx": `deleteUnit answers 200 after marking the Unit deleted - nothing is removed (${H})`,
          "handler:unit-not-found-404": "no live Unit of the Building and Company has that id: 404",
          "handler:dependencies-400": "a live Ownership or maintenance request on the Unit answers 400 with both counts",
          "handler:audit-write-fails-after-row": "the Unit is marked deleted, THEN createAuditLog, no transaction: a failing audit write leaves it deleted and answers 500",
          ...(manager ? scopeB : {}),
        },
        exclusions: {
          "handler:unit-not-found-404": noTag("a 404", "refuse-unit-soft-deleted"),
          "handler:dependencies-400": noTag("a handler 400", "refuse-unit-with-an-ownership"),
          "handler:audit-write-fails-after-row": auditPinned,
          ...(manager ? scopeX : {}),
        },
      },
    };
    for (const [kind, k] of Object.entries(kinds)) {
      const c = common(kind);
      out[k.route] = {
        route: k.route,
        scenarios: `scripts/p2/write-comparator/scenarios-${m.slug}-units${k.file}.json`,
        admits: m.admits,
        zod: k.zod,
        handlerBranches: { ...k.branches, ...c.branches },
        exclusions: { ...c.exclusions, ...k.exclusions },
        auxiliary: c.aux,
      };
    }
  }

  for (const mount of ["admin", "manager"] as const) {
    const manager = mount === "manager";
    const base = `/api/v1/${mount}/units`;
    const logout = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
    const scopeBranch = manager ? { "handler:unit-outside-scope-403": "a Unit in a Building outside the manager's assignments answers 403 BUILDING_ACCESS_DENIED (denyIfManagerUnitDenied)" } : {};
    out[`POST ${base}/bulk-assign-type`] = {
      route: `POST ${base}/bulk-assign-type`,
      scenarios: `scripts/p2/write-comparator/scenarios-${mount}-units-bulk-assign-type.json`,
      admits: manager ? MANAGER : ADMIN,
      zod: bulkAssignUnitTypeSchema,
      handlerBranches: {
        "handler:2xx": `bulkAssignUnitType answers 200 { updatedCount, unitTypeId, unitTypeName } after one updateMany copies the type and its attributes onto every Unit (${C})`,
        "handler:unit-type-not-found-404": "no live, active Unit Type of the Company has that id: 404 'Unit type not found'",
        "handler:no-matching-units-404": "none of the ids is a live Unit of the Company: 404 'No matching units found'",
        "handler:not-all-units-400": "some but not all of the ids are: 400 'One or more units were not found in your company'",
        ...(manager ? { "handler:unit-outside-scope-403": "a Unit in a Building outside the manager's assignments: 403 BUILDING_ACCESS_DENIED, nothing written" } : {}),
        ...(manager ? managerScope : {}),
      },
      exclusions: {
        "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR,
        "validation:unitIds:too-short": { reason: "unitIds is an array: its min(1) refusal is an EMPTY ARRAY, which run.ts tagMet's too-short kind (a string) cannot read", pinnedBy: "refuse-unit-ids-empty" },
        "handler:2xx": bodyIds("the re-typing itself"),
        "handler:unit-type-not-found-404": noTag("a 404", "refuse-unit-type-not-found"),
        "handler:no-matching-units-404": bodyIds("reached only past a Unit Type found by its id"),
        "handler:not-all-units-400": bodyIds("reached only past a Unit Type found by its id"),
        ...(manager ? { "handler:unit-outside-scope-403": bodyIds("reached only past a Unit Type and Units found by their ids") } : {}),
        ...(manager ? managerScopePinned : {}),
      },
      auxiliary: logout,
    };
    for (const kind of ["image", "gallery"] as const) {
      const image = kind === "image";
      out[`POST ${base}/upload/:unitId/${kind}`] = {
        route: `POST ${base}/upload/:unitId/${kind}`,
        scenarios: `scripts/p2/write-comparator/scenarios-${mount}-units-upload-${kind}.json`,
        admits: manager ? MANAGER : ADMIN,
        zod: null,
        handlerBranches: {
          "handler:2xx": image
            ? `uploadUnitImage answers 200 { success, url, message } after a UNIT_COVER Document and Unit.imageUrl are written (${C})`
            : `uploadUnitGallery answers 200 { success, data: [{ id, url, name }], message }, one UNIT_GALLERY Document per file part (${C})`,
          "handler:no-picture-400": image ? "no part named image, file or logo: 400 'No image file uploaded'" : "no gallery part: 400 'No gallery files uploaded'",
          "handler:unit-not-found-404": "no live Unit of the Company has that id: 404 'Unit not found'",
          "handler:too-large-400": "a picture over 2 MB answers 400",
          "handler:storage-fails-500": "the object store refuses the upload: 500 with its error",
          ...scopeBranch,
          ...(manager ? managerScope : {}),
        },
        exclusions: {
          "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR,
          "handler:no-picture-400": noTag("a handler 400", image ? "refuse-form-with-no-picture" : "refuse-form-with-no-gallery-picture"),
          "handler:unit-not-found-404": manager
            ? { reason: "UNREACHABLE ON THE MANAGER MOUNT, both arms: denyIfManagerUnitDenied reads the Unit's Building through the LIVE Unit before the Company's Unit is read, so a Unit that is not live answers 403 BUILDING_ACCESS_DENIED, and a live Unit in scope is always the Company's; refuse-unit-soft-deleted pins the 403 that answers instead", pinnedBy: "refuse-unit-soft-deleted" }
            : noTag("a 404", "refuse-unit-soft-deleted"),
          "handler:too-large-400": { reason: "fixtures/ holds no picture over 2 MB (the tooling's fixtures are frozen with it); recorded in src/gateway/units-handover.test.ts" },
          "handler:storage-fails-500": { reason: "the arms run with no object store configured (uploadFile's fallback:// store cannot fail); recorded in src/gateway/units-handover.test.ts" },
          ...(manager ? { "handler:unit-outside-scope-403": noTag("a 403", "refuse-unit-outside-scope") } : {}),
          ...(manager ? managerScopePinned : {}),
        },
        auxiliary: logout,
      };
    }
  }
  return out;
}

// ---- the derivations ------------------------------------------------------------------------------------
const read = (rel: string) => fs.readFileSync(path.join(API_ROOT, rel), "utf8");

/*
 * #109 (P2-11, B1): POST /buildings - the registration, on the admin mount, and the manager router's create stub
 * (an inline 403, Building.Routes.ts managerBuildingCoreRoutes). The legacy /branches alias's POST is RETIRED by
 * the owner's ruling of 6 Dec (RUN.md section 4: the ownerless registration door), not ported: it has no binding,
 * and src/gateway/building-post-handover.test.ts records its Express answer at the pin and its legacy 404 after.
 *
 * The handler's own refusals (the plan limit, a second head office, a refused pin, the auto-generation refusals)
 * have no tag kind in run.ts tagMet (frozen), so each is excluded WITH THE SCENARIO THAT PINS IT. Both partial
 * failures are declared faults: the unit generation's own transaction failing after the Building's committed
 * (RentalProfile.create), and the audit write failing after both (AuditLog.create). The manager stub reads no
 * body, so it has no schema and no 2xx.
 */
function buildingRegistrationBindings(): Record<string, Binding> {
  const AUTH_EXCLUSION = { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR };
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const H = "BuildingController.ts createBuilding at the pinned ref; NestJS BuildingController at HEAD";
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const admin: Binding = {
    route: "POST /api/v1/admin/buildings",
    scenarios: "scripts/p2/write-comparator/scenarios-admin-buildings-post.json",
    admits: ADMIN,
    zod: buildingCreateSchema,
    handlerBranches: {
      "handler:2xx": `createBuilding answers 201 after ONE transaction writes the Property, the Address (the pin on it) and the Building, then generates its Units with their pm RentalProfiles in a second, then writes the audit row (${H})`,
      "handler:plan-limit-403": "checkPlanLimit(companyId, 'buildings') refuses 403 PLAN_LIMIT_EXCEEDED { limit, current, planName, requested } when the live Buildings fill the plan, before anything is written",
      "handler:head-office-taken-400": "isHeadOffice: true while a live Building of the company is its head office answers 400 'Company already has a head office building'",
      "handler:pin-refused-400": "a pin outside the country sent (validateBuildingPin) answers 400 { error, code: PIN_OUT_OF_COUNTRY } before anything is saved",
      "handler:auto-generate-400": "autoGenerate enabled without unit counts, without floors, or over 500 Units answers 400 before anything is saved",
      "handler:units-plan-limit-403": "checkPlanLimit(companyId, 'units', n) would refuse 403 before anything is saved; it never does (units are never counted)",
      "handler:units-fail-after-building": "the Building's transaction commits, THEN the unit generation's own transaction: a failure there rolls the Units back, leaves the Building, its Property and Address, writes no audit row and answers 500",
      "handler:audit-write-fails-after-row": "both transactions commit, THEN createAuditLog, outside them: a failing audit write leaves the Building and its Units and answers 500",
    },
    exclusions: {
      ...AUTH_EXCLUSION,
      "handler:plan-limit-403": noTag("a handler 403", "refuse-plan-limit"),
      "handler:head-office-taken-400": noTag("a handler 400", "refuse-second-head-office"),
      "handler:pin-refused-400": noTag("a handler 400", "refuse-pin-out-of-country"),
      "handler:auto-generate-400": noTag("a handler 400", "refuse-auto-generate-without-counts"),
      "handler:units-plan-limit-403": {
        reason: "UNREACHABLE ON BOTH ARMS: checkPlanLimit(companyId, 'units') returns without refusing whatever the plan holds (owner un-record ruling 4, 16 Nov 2026: units are never counted - utils/plan-limits.ts). The branch stays in the handler; src/gateway/building-post-handover.test.ts records a plan capping units at one registering a Building with two generated Units",
      },
      "handler:units-fail-after-building": { reason: "no tag kind for a failure after the first of two transactions in run.ts tagMet (frozen)", pinnedBy: "partial-failure-unit-generation" },
      "handler:audit-write-fails-after-row": { reason: "run.ts tagMet's audit-write-fails-after-row kind reads an INSERTED Facility; this write inserts a Building", pinnedBy: "partial-failure-audit-write" },
    },
    auxiliary: LOGOUT,
  };
  const manager: Binding = {
    route: "POST /api/v1/manager/buildings",
    scenarios: "scripts/p2/write-comparator/scenarios-manager-buildings-post.json",
    admits: MANAGER,
    zod: null,
    handlerBranches: {
      "handler:manager-create-forbidden-403": "the manager router's create stub answers 403 MANAGER_CREATE_BUILDING_FORBIDDEN 'Building managers cannot create buildings' and reads no body (Building.Routes.ts at the pinned ref; NestJS BuildingController at HEAD)",
      "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
      "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
    },
    exclusions: {
      ...AUTH_EXCLUSION,
      "handler:manager-create-forbidden-403": noTag("a handler 403", "refuse-manager-create-forbidden"),
      "guard:manager-scope:MANAGER_NO_BUILDING": noTag("the manager-scope guard", "refuse-manager-no-building"),
      "guard:manager-scope:BUILDING_NOT_FOUND": noTag("the manager-scope guard", "refuse-manager-building-not-found"),
    },
    auxiliary: LOGOUT,
  };
  return { [admin.route]: admin, [manager.route]: manager };
}

/*
 * #153 (P3-1, M4 - the first money write on PostgreSQL): THE COMPANY OVERRIDES on the GLOBAL mount - grant
 * (POST /:companyId/overrides) and revoke (POST /overrides/:overrideId/revoke), src/routes/global/overridesRoutes.ts at
 * the pinned ref. The global mount's chain is authenticate then authorize(GLOBAL_ADMIN) (src/routes/global/index.ts):
 * there is NO requireWritableCompany, so its derived reasons are excluded, each by name. Every 2xx scenario reads the
 * Company's bill back (GET /:companyId/billing, and its list of overrides) before its last request, so the discount
 * is seen to reach what the Company is charged on both arms, not only the row.
 */
function companyOverrideBindings(): Record<string, Binding> {
  const GLOBAL = { roles: ["GLOBAL_ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const global = legacyChain(input.front, [authn, authorize(UserRole.GLOBAL_ADMIN)]);" };
  const NO_WRITABLE_COMPANY = (reason: string): Exclusion => ({
    reason: `the global mount runs no requireWritableCompany (src/routes/nest/ported-routes.ts: authenticate, authorize(GLOBAL_ADMIN)); ${reason} is a reason only that guard gives, on the admin and manager mounts`,
  });
  // Read here and not through readOnlyReasons(): BINDINGS is built when this module loads, before `read` is defined.
  // The same file and the same expression, so the excluded set is exactly the derived one (requiredCovers refuses a
  // stale exclusion).
  const reasons = [...new Set([...fs.readFileSync(path.join(API_ROOT, "src/utils/company-access.ts"), "utf8").matchAll(/readOnly:\s*true,\s*reason:\s*"([A-Z_]+)"/g)].map((m) => m[1]))].sort();
  const writable = Object.fromEntries(reasons.map((r) => [`guard:writable-company:${r}`, NO_WRITABLE_COMPANY(r)]));
  const READS = {
    "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED",
    "GET /api/v1/global/selling/:companyId/billing": "the READ-BACK: what the Company is charged after the write (companyBillingPicture), the money the write moves",
    "GET /api/v1/global/selling/:companyId/overrides": "the READ-BACK: the Company's overrides, revoked included, each with its granter, and the bill",
  };
  const H = "OverridesController.ts at the pinned ref (company-override.service.ts); NestJS OverridesController at HEAD";
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const grant: Binding = {
    route: "POST /api/v1/global/selling/:companyId/overrides",
    scenarios: "scripts/p2/write-comparator/scenarios-global-selling-overrides.json",
    admits: GLOBAL,
    zod: grantOverrideSchema,
    handlerBranches: {
      "handler:2xx": `postCompanyOverride answers 201 with the row after grantOverride writes ONE CompanyOverride, then createAuditLog (${H})`,
      "handler:value-required-by-kind-400": "the schema's refinements: a money discount without an amount, a per cent discount without a percent, extra buildings without a number answer 400 { error: { <field>: [...] } }",
      "handler:company-not-found-404": "grantOverride: a Company that is deleted (or absent) answers 404 COMPANY_NOT_FOUND, before anything is written",
      "handler:bad-value-400": "grantOverride: a discount of nothing, or zero extra buildings, answers 400 BAD_VALUE",
      "handler:bad-dates-400": "grantOverride: an end on or before the start answers 400 BAD_DATES",
      "handler:unknown-kind-400": "grantOverride's own UNKNOWN_KIND - unreachable through the route, whose schema's z.enum refuses first",
      "handler:reason-required-400": "grantOverride's own REASON_REQUIRED - unreachable through the route, whose schema trims and requires the reason first",
      "handler:audit-write-fails-after-row": "the row is written, THEN createAuditLog, no transaction: a failing audit write leaves the row and answers 500",
    },
    exclusions: {
      "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR,
      ...writable,
      "handler:value-required-by-kind-400": noTag("a schema refinement", "refuse-amount-missing-for-money-discount"),
      "handler:company-not-found-404": noTag("a handler 404", "refuse-company-deleted"),
      "handler:bad-value-400": noTag("a handler 400", "refuse-discount-of-nothing"),
      "handler:bad-dates-400": noTag("a handler 400", "refuse-end-before-start"),
      "handler:unknown-kind-400": { reason: "UNREACHABLE THROUGH THE ROUTE on both arms: grantOverrideSchema's z.enum(kind) refuses an unknown kind with 400 first (validation:kind:wrong-type is its scenario)" },
      "handler:reason-required-400": { reason: "UNREACHABLE THROUGH THE ROUTE on both arms: grantOverrideSchema's reason is z.string().trim().min(1), which refuses first (validation:reason:too-short is its scenario)" },
      "handler:audit-write-fails-after-row": { reason: "run.ts tagMet's audit-write-fails-after-row kind reads an INSERTED Facility; this write inserts a CompanyOverride", pinnedBy: "partial-failure-audit-write" },
    },
    auxiliary: READS,
  };
  const revoke: Binding = {
    route: "POST /api/v1/global/selling/overrides/:overrideId/revoke",
    scenarios: "scripts/p2/write-comparator/scenarios-global-selling-revoke.json",
    admits: GLOBAL,
    zod: revokeOverrideSchema,
    handlerBranches: {
      "handler:2xx": `postRevokeOverride answers 200 with the row after revokeOverride sets revokedAt, revokedById and revokedReason on it, then createAuditLog (${H})`,
      "handler:already-revoked-409": "revokeOverride: an override already revoked answers 409 ALREADY_REVOKED, and nothing changes",
      "handler:override-not-found-404": "revokeOverride: no override with that id answers 404 OVERRIDE_NOT_FOUND",
      "handler:audit-write-fails-after-row": "the row is updated, THEN createAuditLog, no transaction: a failing audit write leaves it revoked and answers 500",
    },
    exclusions: {
      "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR,
      ...writable,
      "handler:already-revoked-409": noTag("a handler 409 with a code", "refuse-already-revoked"),
      "handler:override-not-found-404": {
        reason: "NOT SENDABLE BY THIS COMPARATOR: a :param is resolved to exactly one existing row on each arm (path-params.ts), so an id naming no row cannot be sent. src/gateway/overrides-handover.test.ts records 'revoke 404 OVERRIDE_NOT_FOUND'",
      },
      "handler:audit-write-fails-after-row": { reason: "run.ts tagMet's audit-write-fails-after-row kind reads an INSERTED Facility; this write updates a CompanyOverride", pinnedBy: "partial-failure-audit-write" },
    },
    auxiliary: READS,
  };
  return { [grant.route]: grant, [revoke.route]: revoke };
}

/*
 * #110 (P2-12): THE BUSINESS DOORS' SEVEN NO-MONEY WRITES - the pm owner change, the association period's
 * amendment, shared parts and committee, the sales period's end, and the building-level title chain and its
 * evidence. Every one sits behind the admin chain (src/routes/admin/index.ts authorize(ADMIN)) and its business's
 * switch: pm's write gate (requirePmForWrites), the association and sales Module switches (requireModule). A
 * switch's refusal has no tag kind in run.ts tagMet (frozen), so each is excluded WITH THE SCENARIO THAT PINS IT,
 * as are the handlers' own 404/409 refusals.
 *
 * The association controller answers a schema refusal as { error: zod.flatten() } - { formErrors, fieldErrors } -
 * so tagMet's field test (`field in body.error`) can never hold there: each of its field tags is pinned by the
 * scenario that sends that field wrong instead, judged identical on both arms with its 400.
 *
 * The building title chain reads an all-optional body: an array body (sanitizeAll -> an object keyed by index)
 * is an EMPTY chain and answers 201, not 400. That is Express behaviour, kept; the tag is pinned by the scenario.
 *
 * A :buildingId always names a row on both arms (path-params.ts), so a Building that is not there, or not the
 * Company's, is never a scenario here: src/gateway/business-doors-handover.test.ts records those answers at the
 * pin and replays them at HEAD byte for byte, as it does the branches reached only through ids in the body.
 */
function businessDoorBindings(): Record<string, Binding> {
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const AUTH = { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR };
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const handover = (what: string): Exclusion => ({ reason: `${what}: unreachable from a scenario (a :param or body id names a row on both arms); held byte for byte by src/gateway/business-doors-handover.test.ts` });
  const flattened = (pinnedBy: string): Exclusion => ({ reason: "the association controller answers { error: zod flatten() }, whose keys are formErrors and fieldErrors, so run.ts tagMet's field test cannot hold (frozen)", pinnedBy });
  const auditAfter = (row: string, pinnedBy: string): Exclusion => ({ reason: `run.ts tagMet's audit-write-fails-after-row kind reads an INSERTED Facility; this write ${row}`, pinnedBy });
  const A = "/api/v1/admin";
  const H = (pin: string) => `${pin} at the pinned ref; the NestJS door controller at HEAD`;
  const W = "scripts/p2/write-comparator";
  const b = (route: string, file: string, zod: z.ZodTypeAny, handlerBranches: Record<string, string>, exclusions: Record<string, Exclusion>, auxiliary: Record<string, string> = {}): [string, Binding] => [
    route,
    { route, scenarios: `${W}/${file}`, admits: ADMIN, zod, handlerBranches, exclusions: { ...AUTH, ...exclusions }, auxiliary: { ...LOGOUT, ...auxiliary } },
  ];
  const PM = H("building-attachment.controller.ts changeOwner");
  const AS = H("BuildingAttachmentController.ts");
  const SA = H("sales.controller.ts endBuilding");
  const TI = H("TitleController.ts");
  const assocCommon = (pinned: Record<string, string>) => ({
    branches: {
      "handler:no-open-period-409": "the Building has no open association period: 409 NOT_ATTACHED (BuildingAttachmentController fail)",
      "guard:module:MODULE_DISABLED": "requireModule(\"assoc\") refuses 403 MODULE_DISABLED while the Company does not hold the association Module, before the body is read",
      "handler:audit-write-is-swallowed": "AuditLogger.log catches its own failure: the change stands, the answer is 2xx and no audit row is written",
      "handler:building-not-found-404": "a Building that is not the Company's answers 404",
    },
    exclusions: {
      "handler:no-open-period-409": noTag("a handler 409", "refuse-no-open-period"),
      "guard:module:MODULE_DISABLED": noTag("a Module switch's refusal", "refuse-assoc-suspended-before-validation"),
      "handler:building-not-found-404": handover("a Building outside the Company"),
      ...Object.fromEntries(Object.entries(pinned).map(([t, s]) => [t, flattened(s)])),
    },
  });
  const patch = assocCommon({
    "validation:bylawsDatedOn:wrong-type": "refuse-bylawsDatedOn-not-a-date",
    "validation:bylawsDocumentId:wrong-type": "refuse-bylawsDocumentId-not-an-id",
    "validation:foundedOn:wrong-type": "refuse-foundedOn-not-a-string",
    "validation:quorumBasisPoints:wrong-type": "refuse-quorumBasisPoints-not-a-number",
    "validation:votingRule:wrong-type": "refuse-votingRule-not-a-string",
  });
  const parts = assocCommon({ "validation:add:wrong-type": "refuse-add-not-an-array", "validation:end:wrong-type": "refuse-end-not-an-array" });
  const committee = assocCommon({ "validation:add:wrong-type": "refuse-add-not-an-array", "validation:end:wrong-type": "refuse-end-not-an-array" });
  const salesSwitch = { "guard:module:MODULE_DISABLED": "requireModule(\"sales\") refuses 403 MODULE_DISABLED while the Company does not hold the sales Module, before the body is read" };
  const salesAux = { "POST /api/v1/admin/sales/buildings/:buildingId/attachment": "puts a Building into sales (a money route, Express on both arms), so there is a period to end" };
  const titleAux = { "POST /api/v1/admin/sales/buildings/:buildingId/title-chain": "writes the Building's title chains (the route compared beside this one), so there are chains to attach evidence to" };
  return Object.fromEntries([
    b(`POST ${A}/pm/buildings/:buildingId/attachment/owner`, "scenarios-admin-pm-building-owner.json", pmBuildingOwnerSchema, {
      "handler:2xx": `the owner on record is closed the day before the new one opens, in one transaction, then the audit row is written: 200 { success, data } (${PM})`,
      "handler:owner-unchanged-409": "the new owner is the owner on record: 409",
      "handler:owner-required-409": "neither ownerPersonId nor companyOwnsIt: 409 OWNER_REQUIRED (assertOwnerGiven)",
      "handler:owner-ambiguous-409": "both ownerPersonId and companyOwnsIt: 409 OWNER_AMBIGUOUS",
      "handler:back-dated-409": "a change dated before the owner on record took it: 409",
      "handler:not-in-pm-409": "the Building has no open pm period: 409",
      "guard:pm-write-gate:MODULE_DISABLED": "requirePmForWrites refuses 403 MODULE_DISABLED while the Company does not hold pm, before the body is read",
      "handler:audit-write-fails-after-row": "the change commits, THEN createAuditLog, outside the transaction: a failing audit write leaves the change and answers 500",
      "handler:person-not-in-company-404": "an ownerPersonId that names no Person of the Company answers 404",
      "handler:building-not-found-404": "a Building that is not the Company's answers 404",
    }, {
      "handler:owner-unchanged-409": noTag("a handler 409", "refuse-owner-unchanged"),
      "handler:owner-required-409": noTag("a handler 409", "refuse-owner-required"),
      "handler:owner-ambiguous-409": noTag("a handler 409", "refuse-owner-ambiguous"),
      "handler:back-dated-409": noTag("a handler 409", "refuse-back-dated"),
      "handler:not-in-pm-409": noTag("a handler 409", "refuse-not-in-property-management"),
      "guard:pm-write-gate:MODULE_DISABLED": noTag("the pm write gate's refusal", "refuse-pm-suspended-before-validation"),
      "handler:audit-write-fails-after-row": auditAfter("inserts a PmBuildingOwner", "partial-failure-audit-write"),
      "handler:person-not-in-company-404": handover("an ownerPersonId of no Person of the Company"),
      "handler:building-not-found-404": handover("a Building outside the Company"),
    }),
    b(`PATCH ${A}/associations/buildings/:buildingId/attachment`, "scenarios-admin-assoc-building-attachment-patch.json", updateAssocBuildingAttachmentSchema, {
      "handler:2xx": `the open period amended in place, then its audit row (oldData = the period as it was): 200 { success, data } (${AS})`,
      ...patch.branches,
    }, { ...patch.exclusions, "handler:audit-write-is-swallowed": noTag("a swallowed audit failure", "audit-write-fails-is-swallowed") }),
    b(`POST ${A}/associations/buildings/:buildingId/attachment/shared-parts`, "scenarios-admin-assoc-shared-parts.json", changeSharedPartsSchema, {
      "handler:2xx": `the parts added and ended in one transaction, then the audit row: 200 { success, data } (${AS})`,
      "handler:part-not-on-building-404": "an end naming a part that is not this period's: 404",
      "handler:named-twice-400": "an end naming one part twice: 400",
      ...parts.branches,
    }, {
      ...parts.exclusions,
      "handler:audit-write-is-swallowed": noTag("a swallowed audit failure", "audit-write-fails-is-swallowed"),
      "handler:part-not-on-building-404": noTag("a handler 404", "refuse-end-not-on-this-building"),
      "handler:named-twice-400": noTag("a schema refine's 400", "refuse-end-named-twice"),
    }),
    b(`POST ${A}/associations/buildings/:buildingId/attachment/committee`, "scenarios-admin-assoc-committee.json", changeCommitteeSchema, {
      "handler:2xx": `the members added and ended in one transaction, then the audit row: 200 { success, data } (${AS})`,
      "handler:person-not-in-company-400": "a personId that names no Person of the Company: 400 COMMITTEE_PERSON_NOT_FOUND",
      "handler:member-not-on-building-404": "an end naming a member that is not this period's: 404",
      "handler:named-twice-400": "an end naming one member twice: 400",
      ...committee.branches,
    }, {
      ...committee.exclusions,
      "handler:2xx": handover("the 2xx: a member names a Person by id in the BODY, and a body id is the same string on both arms only for the fixture's own ObjectId-shaped ids, which PostgreSQL's ids are not"),
      "handler:audit-write-is-swallowed": handover("the swallowed audit failure (it is reached only through a 2xx)"),
      "handler:person-not-in-company-400": noTag("a handler 400", "refuse-person-not-in-the-company"),
      "handler:member-not-on-building-404": noTag("a handler 404", "refuse-end-not-on-this-building"),
      "handler:named-twice-400": noTag("a schema refine's 400", "refuse-end-named-twice"),
    }),
    b(`POST ${A}/sales/buildings/:buildingId/attachment/end`, "scenarios-admin-sales-building-end.json", buildingAttachmentEndSchema, {
      "handler:2xx": `the period and its open inventory items closed, a Unit Event per Unit, in one transaction, then the audit row: 200 (${SA})`,
      "handler:not-in-sales-409": "the Building has no open sales period: 409",
      "handler:end-before-start-409": "an end on or before the period's first day: 409",
      ...salesSwitch,
      "handler:audit-write-fails-after-row": "the end commits, THEN createAuditLog: a failing audit write leaves the period closed and answers 500",
      "handler:building-not-found-404": "a Building that is not the Company's answers 404",
    }, {
      "handler:not-in-sales-409": noTag("a handler 409", "refuse-not-in-sales"),
      "handler:end-before-start-409": noTag("a handler 409", "refuse-end-before-start-then-end-on-the-first-day"),
      "guard:module:MODULE_DISABLED": noTag("a Module switch's refusal", "refuse-sales-suspended-before-validation"),
      "handler:audit-write-fails-after-row": auditAfter("updates a SalesBuildingAttachment", "partial-failure-audit-write"),
      "handler:building-not-found-404": handover("a Building outside the Company"),
    }, salesAux),
    b(`POST ${A}/sales/buildings/:buildingId/title-chain`, "scenarios-admin-sales-title-chain.json", buildingTitleChainSchema, {
      "handler:2xx": `a chain on every Unit of the Building that has none, each with its links and a Unit Event: 201 { created, skipped } (${TI})`,
      "handler:all-skipped-201": "every Unit already has a chain: 201 with each one skipped and nothing written",
      "handler:owner-ambiguous-400": "a link naming the company AND a Person: 400",
      ...salesSwitch,
      "handler:building-not-found-404": "a Building that is not the Company's answers 404",
      "handler:person-in-body": "a link's owner named by personId or created from a new Person in the body",
    }, {
      "validation:body:not-an-object": { reason: "the building chain's fields are all optional: an array body is read as an EMPTY chain and answers 201 on both arms (Express behaviour, kept), so the 400 the tag reads never comes", pinnedBy: "an-array-body-is-read-as-an-empty-chain" },
      "handler:all-skipped-201": noTag("a 2xx that writes nothing", "every-unit-already-has-one"),
      "handler:owner-ambiguous-400": noTag("a schema refine's 400", "refuse-company-and-person-as-one-owner"),
      "guard:module:MODULE_DISABLED": noTag("a Module switch's refusal", "refuse-sales-suspended-before-validation"),
      "handler:building-not-found-404": handover("a Building outside the Company"),
      "handler:person-in-body": handover("a Person named by id, or created, in the body"),
    }),
    b(`POST ${A}/sales/buildings/:buildingId/title-chain/evidence`, "scenarios-admin-sales-title-evidence.json", buildingTitleEvidenceSchema, {
      "handler:2xx": `the evidence attached to every chain of the Building, each with a Unit Event: 201 (${TI})`,
      "handler:document-not-found-404": "a documentId that names no Document of the Company: 404",
      ...salesSwitch,
      "handler:building-not-found-404": "a Building that is not the Company's answers 404",
    }, {
      "handler:2xx": handover("the 2xx: the evidence names its Document by id in the BODY, which is the same string on both arms only for an ObjectId-shaped id"),
      "handler:document-not-found-404": noTag("a handler 404", "refuse-document-not-in-the-company"),
      "guard:module:MODULE_DISABLED": noTag("a Module switch's refusal", "refuse-sales-suspended-before-validation"),
      "handler:building-not-found-404": handover("a Building outside the Company"),
    }, titleAux),
  ]);
}

/*
 * #189 (P2-14, plan 03 slice 3): THE REFERENCE LISTS - the twenty writes of four Express routers, on the admin and the
 * manager mounts (src/routes/admin/index.ts, Manager.Routes.ts):
 *   UnitsOfMeasure.Routes.ts at /units-of-measure       POST, PATCH /:unitId - each behind the route's own authorize(ADMIN)
 *   Supplier.Routes.ts at /suppliers                    POST, PATCH /:supplierId (suppliers use PATCH, not PUT)
 *   Inventory.Routes.ts at /inventory                   POST /categories, PUT and DELETE /categories/:categoryId
 *   Product.Routes.ts at /pos/products (Pos.Routes.ts)  POST /categories, PUT and DELETE /categories/:categoryId
 * None of these mounts has the pm write gate. No handler writes an AuditLog, so there is no partial-failure scenario.
 * Every handler reads its body by hand (no zod schema), so no validation tag is derived; each refusal is a handler branch
 * pinned by its scenario. NOT SENT (compared in src/gateway/reference-lists-handover.test.ts): a category name or
 * description that is not a string (both arms 500 - `name.trim` is not a function); a soft-deleted category's name again
 * (MongoDB's unique index covers deleted rows, PostgreSQL's partial index does not: 400 vs 201, a finding).
 */
function referenceListBindings(): Record<string, Binding> {
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  // The Units of Measure writes on the manager mount: the mount admits MANAGER, the route's own authorize(ADMIN) then
  // refuses him - so NO role reaches the handler (guard:role:MANAGER is the route's refusal, current MANAGER).
  const NOBODY = { roles: [] as string[], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const managerScope = {
    "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
    "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
  };
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const managerScopePinned: Record<string, Exclusion> = {
    "guard:manager-scope:MANAGER_NO_BUILDING": noTag("the manager-scope guard", "refuse-manager-no-building"),
    "guard:manager-scope:BUILDING_NOT_FOUND": noTag("the manager-scope guard", "refuse-manager-building-not-found"),
  };
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const UM = "UnitsOfMeasureController.ts at the pinned ref; NestJS ReferenceListsController at HEAD";
  const SU = "SupplierController.ts at the pinned ref; NestJS ReferenceListsController at HEAD";
  const IC = "InventoryController.ts's category handlers at the pinned ref; NestJS ReferenceListsController at HEAD";
  const PC = "ProductController.ts's category handlers at the pinned ref; NestJS ProductCategoryController at HEAD";
  const SETUP: Exclusion = {
    reason:
      "ensureStockSetup's writes (the ten default Units of Measure for a Company with none; a base unit for a Supply or Shop Product without one) run once per Company per process. The fixture Company holds ten units and every item has a base unit, and a setup edit can set a field but never remove a row, so no scenario can reach them; HEAD calls the same function (src/services/stock/units-of-measure.service.ts), unchanged",
  };
  const out: Record<string, Binding> = {};
  const bind = (route: string, file: string, admits: Binding["admits"], branches: Record<string, string>, exclusions: Record<string, Exclusion>, auxiliary: Record<string, string> = LOGOUT, manager = false) => {
    out[route] = {
      route,
      scenarios: `scripts/p2/write-comparator/${file}`,
      admits,
      zod: null,
      handlerBranches: { ...branches, ...(manager ? managerScope : {}) },
      exclusions: { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR, ...exclusions, ...(manager ? managerScopePinned : {}) },
      auxiliary,
    };
  };

  for (const mount of ["admin", "manager"] as const) {
    const manager = mount === "manager";
    const A = `/api/v1/${mount}`;
    const admits = manager ? MANAGER : ADMIN;

    // ---- units of measure
    if (manager) {
      const refused = "the route's own authorize(UserRole.ADMIN) (UnitsOfMeasure.Routes.ts) refuses the manager after the mount's guards: no request reaches the handler on this mount";
      bind(`POST ${A}/units-of-measure`, `scenarios-${mount}-units-of-measure-post.json`, NOBODY, { "handler:2xx": `createUnitOfMeasure answers 201 (${UM}) - unreachable here` }, {
        "handler:2xx": { reason: refused },
      }, LOGOUT, true);
      bind(`PATCH ${A}/units-of-measure/:unitId`, `scenarios-${mount}-units-of-measure-patch.json`, NOBODY, { "handler:2xx": `updateUnitOfMeasure answers 200 (${UM}) - unreachable here` }, {
        "handler:2xx": { reason: refused },
      }, LOGOUT, true);
    } else {
      bind(`POST ${A}/units-of-measure`, `scenarios-${mount}-units-of-measure-post.json`, admits, {
        "handler:2xx": `createUnitOfMeasure answers 201 after ensureStockSetup, normalizeUnitName and the case-blind duplicate check write one UnitOfMeasure (${UM})`,
        "handler:duplicate-name-400": "a name equal to one of the Company's units ignoring case and spacing (unitNameKey, checked in the service, never the database's collation): 400",
        "handler:name-invalid-400": "a name missing, not a string, blank or over 40 characters (normalizeUnitName): 400 StockRuleError",
        "handler:stock-setup-writes": "ensureStockSetup seeds the defaults or maps legacy item units before the create",
      }, {
        "handler:duplicate-name-400": noTag("a handler 400", "refuse-name-differs-only-by-case"),
        "handler:name-invalid-400": noTag("a handler 400", "refuse-name-missing"),
        "handler:stock-setup-writes": SETUP,
      });
      bind(`PATCH ${A}/units-of-measure/:unitId`, `scenarios-${mount}-units-of-measure-patch.json`, admits, {
        "handler:2xx": `updateUnitOfMeasure answers 200 after setUnitOfMeasureActive writes isActive (parseBool: true, 'true' and '1' are true, anything else false) (${UM})`,
        "handler:is-active-required-400": "no isActive in the body: 400 'isActive is required', before anything is read",
        "handler:not-found-400": "no Unit of Measure of the Company has the id: 400 StockRuleError 'Unit of Measure not found'",
      }, {
        "handler:is-active-required-400": noTag("a handler 400", "refuse-isActive-missing"),
        "handler:not-found-400": noTag("a handler 400", "refuse-not-a-unit"),
      });
    }

    // ---- suppliers (PATCH, not PUT)
    bind(`POST ${A}/suppliers`, `scenarios-${mount}-suppliers-post.json`, admits, {
      "handler:2xx": `createSupplier answers 201 after planSupplier and the case-blind name check write one Supplier (${SU})`,
      "handler:duplicate-name-400": "a name equal to one of the Company's Suppliers ignoring case and spacing (supplierNameKey, in the service): 400",
      "handler:rule-400": "a name missing, blank or over 120 characters, or an email that is not one (planSupplier): 400 SupplierRuleError",
    }, {
      "handler:duplicate-name-400": noTag("a handler 400", "refuse-name-differs-only-by-case"),
      "handler:rule-400": noTag("a handler 400", "refuse-name-missing"),
    }, LOGOUT, manager);
    bind(`PATCH ${A}/suppliers/:supplierId`, `scenarios-${mount}-suppliers-patch.json`, admits, {
      "handler:2xx": `updateSupplier answers 200 after planSupplier over the stored fields (a new name checked case-blind) writes the Supplier (${SU})`,
      "handler:not-found-400": "no Supplier of the Company has the id: 400 SupplierRuleError 'Supplier not found'",
      "handler:duplicate-name-400": "a new name equal to ANOTHER Supplier's ignoring case and spacing: 400",
      "handler:rule-400": "a blank or over-long name, or an email that is not one: 400",
    }, {
      "handler:not-found-400": noTag("a handler 400", "refuse-not-a-supplier"),
      "handler:duplicate-name-400": noTag("a handler 400", "refuse-rename-to-another-by-case"),
      "handler:rule-400": noTag("a handler 400", "refuse-name-blank"),
    }, { ...LOGOUT, [`POST ${A}/suppliers`]: "creates the Supplier the scenario then edits" }, manager);

    // ---- categories: inventory (supplies) and shop (POS products), one shape
    for (const kind of ["inventory", "shop"] as const) {
      const base = kind === "inventory" ? `${A}/inventory/categories` : `${A}/pos/products/categories`;
      const slug = kind === "inventory" ? "inventory-categories" : "shop-categories";
      const src = kind === "inventory" ? IC : PC;
      const items = kind === "inventory" ? "InventoryItem (supplies)" : "SaleProduct (products)";
      const aux = { ...LOGOUT, [`POST ${base}`]: "creates the category the scenario then addresses" };
      bind(`POST ${base}`, `scenarios-${mount}-${slug}-post.json`, admits, {
        "handler:2xx": `the create handler answers 201 after it writes one category, name and description trimmed (a blank description is null) (${src})`,
        "handler:duplicate-name-400": "P2002 on the (name, companyId) unique index - a byte comparison on both arms, so a name differing only by case is NEW: 400",
        "handler:name-required-400": "a name missing or blank after trim: 400 'Category name is required'",
        "handler:name-too-long-400": "#117 (owner ruling, 6 Dec 2026): a name over 200 characters after trim answers 400 'Name must be 200 characters or fewer' on both systems",
      }, {
        "handler:duplicate-name-400": noTag("a P2002 400", "refuse-duplicate-name"),
        "handler:name-required-400": noTag("a handler 400", "refuse-name-missing"),
        "handler:name-too-long-400": noTag("a handler 400", "refuse-name-over-two-hundred"),
      }, LOGOUT, manager);
      bind(`PUT ${base}/:categoryId`, `scenarios-${mount}-${slug}-put.json`, admits, {
        "handler:2xx": `the update handler answers 200 after it writes the defined fields (name stringified and trimmed; isActive by parseBool) (${src})`,
        "handler:not-found-404": "no live category of the Company has the id: 404",
        "handler:name-empty-400": "a name blank after trim: 400 'Category name cannot be empty'",
        "handler:name-too-long-400": "#117: a name over 200 characters after trim: 400",
        "handler:duplicate-name-400": "P2002 on the (name, companyId) unique index: 400",
      }, {
        "handler:not-found-404": noTag("a handler 404", "refuse-soft-deleted-category"),
        "handler:name-empty-400": noTag("a handler 400", "refuse-name-blank"),
        "handler:name-too-long-400": noTag("a handler 400", "refuse-name-over-two-hundred"),
        "handler:duplicate-name-400": noTag("a P2002 400", "refuse-rename-to-a-taken-name"),
      }, aux, manager);
      bind(`DELETE ${base}/:categoryId`, `scenarios-${mount}-${slug}-delete.json`, admits, {
        "handler:2xx": `the delete handler answers 200 after it marks the category deleted (isDeleted, isActive false) - nothing is removed and no ${items} row is touched (${src})`,
        "handler:not-found-404": "no live category of the Company has the id: 404",
        "handler:has-items-400": `a live ${items} row is in the category: 400, nothing written`,
      }, {
        "handler:not-found-404": noTag("a handler 404", "refuse-not-a-category"),
        "handler:has-items-400": noTag("a handler 400", "refuse-a-category-with-items"),
      }, aux, manager);
    }
  }
  return out;
}

/*
 * #205 (P3 M01, plan phase-3/02 section 3): CASH AND BANK CORE - the nine Cash & Bank writes of the /financial router
 * (Financial.Routes.ts), on the admin and the manager mounts: /accounts (POST, PUT /:accountId, POST
 * /:accountId/opening-balance, DELETE /:accountId), /payment-methods (POST, PUT /:methodId, DELETE /:methodId) and
 * /bank-deposits (POST, DELETE /:depositId). The router has no write gate on these nine (the owner's cut of 16 November:
 * the books cannot exist without them) and no route middleware: each mount's guards, then the handler.
 *
 * PROOF DEPTH ON THE MANAGER TWIN (owner ruling 10, batch 2, 17 Dec): the same router file is mounted twice and each
 * route is ONE handler. The admin registration carries the full validation matrix; the manager registration carries its
 * whole guard chain (requireManagerScope included), one success per route and the money checksum. Its derived
 * validation tags are therefore excluded here by name, each pinned by the admin file's scenario of the same name.
 *
 * WHAT NO SCENARIO CAN SEND, AND WHERE IT IS HELD INSTEAD:
 *   - A body naming a row by id (POST /bank-deposits' fromAccountId and toAccountId): a row has a different id on each
 *     arm and run.ts resolves ids only in a path (path-params.ts, frozen). So a Transfer's 2xx and its "source account
 *     not found" refusal are held by the golden master's appended step C1 (MongoDB main against head, and MongoDB
 *     against PostgreSQL at head) and by the real-PostgreSQL tests at head. Its refusals that need no real id (the same
 *     id twice, a destination that is no account) are compared here.
 *   - A duplicate LIVE payment-method name: P2002 on PaymentMethod (companyId, name), caught by the handler's catch-all,
 *     answers 500 on BOTH arms - and run.ts R1 never calls a 5xx on both arms identical. Held by the real-PostgreSQL test.
 *   - A DELETED payment method's name again (owner ruling 8): 500 on MongoDB (its unique index covers deleted rows),
 *     201 / 200 on PostgreSQL (payment_method_company_id_name_live_key is partial). The -ruled.json files.
 *   - An association's account refused by name (ASSOCIATION_ACCOUNT_NOT_DELETABLE): reachable only while the deployment
 *     releases the assoc Module (ENABLED_MODULES), which neither arm does; with it unreleased the account is not visible
 *     and the answer is the 404 compared here. Held by the real-PostgreSQL test.
 */
function cashAndBankBindings(): Record<string, Binding> {
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const managerScope = {
    "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
    "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
  };
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const managerScopePinned: Record<string, Exclusion> = {
    "guard:manager-scope:MANAGER_NO_BUILDING": noTag("the manager-scope guard", "refuse-manager-no-building"),
    "guard:manager-scope:BUILDING_NOT_FOUND": noTag("the manager-scope guard", "refuse-manager-building-not-found"),
  };
  const ruling10 = (schema: z.ZodTypeAny | null): Record<string, Exclusion> =>
    schema
      ? Object.fromEntries(
          validationTags(schema).map((t) => [t, {
            reason: `owner ruling 10 (batch 2, 17 Dec): the manager registration runs the SAME handler as the admin one (Financial.Routes.ts is mounted on both); ${t} is compared by the admin registration's scenario file`,
          }]),
        )
      : {};
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const AC = "AccountController.ts at the pinned ref; NestJS CashAndBankController at HEAD";
  const PM = "PaymentMethodController.ts at the pinned ref; NestJS CashAndBankController at HEAD";
  const BD = "BankDepositController.ts at the pinned ref; NestJS CashAndBankController at HEAD";
  const out: Record<string, Binding> = {};
  for (const mount of ["admin", "manager"] as const) {
    const manager = mount === "manager";
    const F = `/api/v1/${mount}/financial`;
    const admits = manager ? MANAGER : ADMIN;
    // What a scenario may send beside its route: the logout, the router's READ-BACKS, and the two payment-method writes
    // a scenario uses to make (and delete) the row it then addresses - ruling 8's -ruled.json files among them.
    const AUX: Record<string, string> = {
      ...LOGOUT,
      [`GET ${F}/accounts`]: "the READ-BACK: every live account of the Company's own Book, with its balance (listAccounts)",
      [`GET ${F}/accounts/:accountId`]: "the READ-BACK: one account and its latest fifty movements (getAccountById)",
      [`GET ${F}/payment-methods`]: "the READ-BACK: the live, active payment methods (listPaymentMethods)",
      [`GET ${F}/bank-deposits`]: "the READ-BACK: the live Transfers with both accounts' names (listBankDeposits)",
      [`POST ${F}/payment-methods`]: "makes the payment method a scenario then addresses",
      [`DELETE ${F}/payment-methods/:methodId`]: "deletes the payment method a scenario then addresses (ruling 8: its name is then reusable)",
    };
    const bind = (route: string, file: string, zod: z.ZodTypeAny | null, branches: Record<string, string>, exclusions: Record<string, Exclusion>) => {
      const auxiliary = Object.fromEntries(Object.entries(AUX).filter(([k]) => k !== route));
      out[route] = {
        route,
        scenarios: `scripts/p2/write-comparator/${file}`,
        admits,
        zod,
        handlerBranches: { ...branches, ...(manager ? managerScope : {}) },
        exclusions: {
          "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR,
          ...exclusions,
          ...(manager ? { ...managerScopePinned, ...ruling10(zod) } : {}),
        },
        auxiliary,
      };
    };
    const adminOnly = (e: Record<string, Exclusion>, managerReason: string): Record<string, Exclusion> =>
      manager ? Object.fromEntries(Object.keys(e).map((k) => [k, { reason: `owner ruling 10 (batch 2, 17 Dec): ${managerReason} - its scenario there is ${e[k].pinnedBy ?? k}` }])) : e;

    // ---- accounts
    bind(`POST ${F}/accounts`, `scenarios-${mount}-financial-accounts-post.json`, accountCreateSchema, {
      "handler:2xx": `createAccount answers 201 after ONE withCashAndBankTransaction writes the Account, postOpeningBalance its balance, openingBalance and first AccountTransaction, and postCashAndBankOpening its LedgerAccount and (on or after the Books Start Date) its journal entry (${AC})`,
      "handler:duplicate-code-409": "a code (trimmed) that a live account of the Company already has: 409 before anything is written (hasDuplicateCompanyCode)",
      "handler:rule-400": "a Cash & Bank or books rule the posting breaks (an opening date in the future): 400 with its message, nothing written (the transaction rolls back)",
    }, adminOnly({
      "handler:duplicate-code-409": noTag("a handler 409", "refuse-code-of-a-live-account"),
      "handler:rule-400": noTag("a handler 400", "refuse-opening-date-in-the-future"),
    }, "the same handler's refusals are compared on the admin registration"));
    bind(`PUT ${F}/accounts/:accountId`, `scenarios-${mount}-financial-accounts-put.json`, accountUpdateSchema, {
      "handler:2xx": `updateAccount answers 200 after ONE direct prisma.account.update outside any transaction - never the balance (${AC})`,
      "handler:not-found-404": "no live account of the Company has the id, or the account's Book is one the Company may not write: 404",
      "handler:duplicate-code-409": "a code another live account of the Company has: 409, nothing written",
    }, {
      ...(manager ? {} : { "validation:body:not-an-object": { reason: "every field of the schema is optional and sanitizeAll spreads an array body into an object of its indexes, so the handler reads {} and goes on, never answering the 400 the tag reads: the pinning scenario sends it to a row marked deleted and both arms answer the handler's 404", pinnedBy: "an-array-body-is-read-as-an-empty-body" }, }),
      ...adminOnly({
        "handler:not-found-404": noTag("a handler 404", "refuse-a-deleted-account"),
        "handler:duplicate-code-409": noTag("a handler 409", "refuse-code-of-another-account"),
      }, "the same handler's refusals are compared on the admin registration"),
    });
    bind(`POST ${F}/accounts/:accountId/opening-balance`, `scenarios-${mount}-financial-accounts-opening-balance.json`, accountOpeningBalanceSchema, {
      "handler:2xx": `setAccountOpeningBalance answers 200 after ONE withCashAndBankTransaction moves the balance, re-bases the account's movements and posts the Opening Balance (${AC})`,
      "handler:not-found-404": "no live account of the Company has the id: 404",
      "handler:rule-400": "the Opening Balance is already set, or the date is after the account's first movement or in the future: 400 with the rule's message, nothing written",
    }, adminOnly({
      "handler:not-found-404": noTag("a handler 404", "refuse-a-deleted-account"),
      "handler:rule-400": noTag("a handler 400", "refuse-opening-balance-already-set"),
    }, "the same handler's refusals are compared on the admin registration"));
    bind(`DELETE ${F}/accounts/:accountId`, `scenarios-${mount}-financial-accounts-delete.json`, null, {
      "handler:2xx": `deleteAccount answers 200 after ONE direct prisma.account.update (isDeleted, isActive false) outside any transaction; its movements and journal stay (${AC})`,
      "handler:not-found-404": "no live account of the Company has the id, or its Book is not writable by the Company: 404",
      "handler:association-account-400": "an account on an association's Book: 400 ASSOCIATION_ACCOUNT_NOT_DELETABLE",
    }, {
      "handler:not-found-404": noTag("a handler 404", "refuse-a-deleted-account"),
      "handler:association-account-400": {
        reason: "reachable only while the deployment releases the assoc Module (ENABLED_MODULES), which neither arm does; unreleased, an association's account is not visible and answers the 404 of refuse-an-association-books-account. Held by the real-PostgreSQL test at head",
      },
    });

    // ---- payment methods
    bind(`POST ${F}/payment-methods`, `scenarios-${mount}-financial-payment-methods-post.json`, paymentMethodCreateSchema, {
      "handler:2xx": `createPaymentMethod answers 201 after ONE direct prisma.paymentMethod.create; no audit row (${PM})`,
      "handler:duplicate-name-500": "a name a live payment method of the Company has: P2002 on (companyId, name), caught by the catch-all, 500",
    }, {
      "handler:duplicate-name-500": { reason: "500 on BOTH arms, which run.ts R1 never calls identical; held by the real-PostgreSQL test at head" },
    });
    bind(`PUT ${F}/payment-methods/:methodId`, `scenarios-${mount}-financial-payment-methods-put.json`, paymentMethodUpdateSchema, {
      "handler:2xx": `updatePaymentMethod answers 200 after ONE direct prisma.paymentMethod.update; no audit row (${PM})`,
      "handler:not-found-404": "no live payment method of the Company has the id: 404",
      "handler:duplicate-name-500": "a name another live payment method has: P2002, 500",
    }, {
      ...(manager ? {} : { "validation:body:not-an-object": { reason: "every field of the schema is optional and sanitizeAll spreads an array body into an object of its indexes, so the handler reads {} and goes on, never answering the 400 the tag reads: the pinning scenario sends it to a row marked deleted and both arms answer the handler's 404", pinnedBy: "an-array-body-is-read-as-an-empty-body" }, }),
      ...adminOnly({ "handler:not-found-404": noTag("a handler 404", "refuse-a-deleted-method") }, "the same handler's refusals are compared on the admin registration"),
      "handler:duplicate-name-500": { reason: "500 on BOTH arms, which run.ts R1 never calls identical; held by the real-PostgreSQL test at head" },
    });
    bind(`DELETE ${F}/payment-methods/:methodId`, `scenarios-${mount}-financial-payment-methods-delete.json`, null, {
      "handler:2xx": `deletePaymentMethod answers 200 after ONE direct prisma.paymentMethod.update (isDeleted, isActive false); no audit row (${PM})`,
      "handler:not-found-404": "no live payment method of the Company has the id: 404",
    }, adminOnly({ "handler:not-found-404": noTag("a handler 404", "refuse-a-deleted-method") }, "the same handler's refusals are compared on the admin registration"));

    // ---- bank deposits (Transfers)
    bind(`POST ${F}/bank-deposits`, `scenarios-${mount}-financial-bank-deposits-post.json`, bankDepositCreateSchema, {
      "handler:2xx": `createBankDeposit answers 201 after ONE withCashAndBankTransaction writes the BankDeposit and postTransfer moves both accounts and posts the journal entry (${BD})`,
      "handler:same-account-400": "the same account on both sides: 400 before anything is read",
      "handler:destination-not-found-400": "no live, active account of the Company's own Book has the destination id: 400",
      "handler:source-not-found-400": "the destination is found and no live, active account of the Company's own Book has the source id: 400",
      "handler:rule-400": "a books rule the posting breaks (a Transfer dated before the Books Start Date): 400, nothing written",
    }, {
      "handler:2xx": { reason: "every 2xx names two accounts BY ID in the body, and run.ts resolves ids only in a path (path-params.ts, frozen): held by the golden master's appended step C1 (pin and head, both engines) and the real-PostgreSQL tests at head" },
      "handler:source-not-found-400": { reason: "reached only after the destination id is found, so it needs a real id in the body (as handler:2xx): held by the real-PostgreSQL test at head" },
      "handler:rule-400": { reason: "reached only after both ids are found (as handler:2xx): held by the real-PostgreSQL test at head" },
      ...adminOnly({
        "handler:same-account-400": noTag("a handler 400", "refuse-the-same-account-twice"),
        "handler:destination-not-found-400": noTag("a handler 400", "refuse-a-destination-that-is-no-account"),
      }, "the same handler's refusals are compared on the admin registration"),
    });
    bind(`DELETE ${F}/bank-deposits/:depositId`, `scenarios-${mount}-financial-bank-deposits-delete.json`, null, {
      "handler:2xx": `deleteBankDeposit answers 200 after ONE withCashAndBankTransaction (undoTransfer) reverses both accounts and the journal entry and marks the Transfer deleted (${BD})`,
      "handler:not-found-404": "no live Transfer of the Company has the id: 404",
      "handler:rule-400": "a books rule the reversal breaks (the Transfer is dated before the Books Start Date): 400, nothing written",
    }, adminOnly({
      "handler:not-found-404": noTag("a handler 404", "refuse-a-deleted-transfer"),
      "handler:rule-400": noTag("a handler 400", "refuse-a-transfer-before-the-books-start"),
    }, "the same handler's refusals are compared on the admin registration"));
  }
  return out;
}

/*
 * #203 (P2-16, plan 03 slice 5): PM'S TENANTS - create, bulk import, a portal login, edit, delete and a document upload,
 * on the admin and the manager mounts (twelve registrations of two Express routers: Tenant.Routes.ts at /tenants and
 * TenantDocuments.Routes.ts at /tenants/:tenantId/documents). The admin mount puts its pm write gate in front of each
 * (requirePmForWrites("/tenants") and, for the documents, requirePmForWrites("/tenants/:tenantId/documents"),
 * src/routes/admin/index.ts); the manager mount puts nothing but its own guards (Manager.Routes.ts), and the handlers
 * refuse a Tenant outside the manager's Buildings (SECURITY #26: denyIfManagerTenantDenied).
 *
 * WHAT NO SCENARIO CAN CARRY, recorded at the pin and replayed at HEAD by src/gateway/tenants-handover.test.ts:
 *   - the portal login's 2xx: the User row holds a bcrypt hash whose salt is random, so the two arms never write the same
 *     bytes; the handover test runs bcrypt with one fixed salt (in the test only), so its hash is the same bytes each
 *     run, and bcrypt.compareSync proves it is the password's - nothing is masked. Its fake client returns whole rows,
 *     so the real omission of the hash from the answer is proven on PostgreSQL by
 *     src/business/pm/tenants/infrastructure/tenant-login-and-upload.postgres.test.ts;
 *   - a document upload's 2xx: the stored file's url is random (the code's fallback names it with a nanoid); the
 *     handover test's object store is a fake keyed by the bytes;
 *   - a body that names a login by id (userId): the ids differ by design across the arms (ADR-055);
 *   - an edit naming a userId that is no User: the handler's catch answers 500 on both arms, which the comparator fails
 *     whatever the other arm says (R1), so it is recorded instead.
 */
function tenantBindings(): Record<string, Binding> {
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const handover = (what: string): Exclusion => ({ reason: `${what}; held byte for byte by src/gateway/tenants-handover.test.ts` });
  const auditAfter = (row: string, pinnedBy: string): Exclusion => ({ reason: `run.ts tagMet's audit-write-fails-after-row kind reads an INSERTED Facility; this write ${row}`, pinnedBy });
  // run.ts tagMet (frozen) reads a validation tag's field with /^validation:([A-Za-z]+):.../: a field name with a digit
  // (reference2Name, reference2Phone) never matches, so its wrong-type tag is held by its scenario's PASS instead.
  const digitField = (field: string): Record<string, Exclusion> => ({
    [`validation:${field}:wrong-type`]: { reason: `run.ts tagMet (frozen) matches a validation tag's field with [A-Za-z]+, and ${field} carries a digit`, pinnedBy: `refuse-${field}-wrong-type` },
  });
  const digitFields = { ...digitField("reference2Name"), ...digitField("reference2Phone") };
  const managerScope = {
    "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
    "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
  };
  const managerScopePinned: Record<string, Exclusion> = {
    "guard:manager-scope:MANAGER_NO_BUILDING": noTag("the manager-scope guard", "refuse-manager-no-building"),
    "guard:manager-scope:BUILDING_NOT_FOUND": noTag("the manager-scope guard", "refuse-manager-building-not-found"),
  };
  const pmGate = { "guard:pm-write-gate:MODULE_DISABLED": "requirePmForWrites (src/platform/access/pm-write-gate.ts, on both mounts; read here on the admin's): a write while the Company does not hold pm answers 403 MODULE_DISABLED before the body is read" };
  const pmGatePinned: Record<string, Exclusion> = { "guard:pm-write-gate:MODULE_DISABLED": noTag("the pm write gate", "refuse-pm-suspended-before-validation") };
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const TC = "TenantController.ts at the pinned ref; the NestJS tenants controller at HEAD";
  const TD = "TenantDocumentController.ts at the pinned ref; the NestJS tenants controller at HEAD";
  const W = "scripts/p2/write-comparator";
  const out: Record<string, Binding> = {};

  for (const mount of ["admin", "manager"] as const) {
    const manager = mount === "manager";
    const X = `/api/v1/${mount}/tenants`;
    const guard = { branches: manager ? managerScope : pmGate, exclusions: { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR, ...(manager ? managerScopePinned : pmGatePinned) } };
    const scope = manager ? { "handler:tenant-outside-scope-403": "a Tenant of the Company whose leases are all outside the manager's Buildings: 403 BUILDING_ACCESS_DENIED, after the Tenant is found (SECURITY #26, denyIfManagerTenantDenied)" } : {};
    const scopeX = manager ? { "handler:tenant-outside-scope-403": noTag("a 403", "refuse-tenant-outside-scope") } : {};
    const createAux = { ...LOGOUT, [`POST ${X}`]: "creates the Tenant the scenario then addresses (the route compared beside this one)" };
    const bind = (route: string, file: string, zod: z.ZodTypeAny | null, branches: Record<string, string>, exclusions: Record<string, Exclusion>, auxiliary: Record<string, string> = LOGOUT) => {
      out[route] = {
        route,
        scenarios: `${W}/${file}`,
        admits: manager ? MANAGER : ADMIN,
        zod,
        handlerBranches: { ...branches, ...guard.branches },
        exclusions: { ...guard.exclusions, ...exclusions },
        auxiliary,
      };
    };

    bind(`POST ${X}`, `scenarios-${mount}-tenants-post.json`, tenantCreateSchema, {
      "handler:2xx": `createTenant answers 201 after it writes the Tenant, its Person (syncTenantPerson) and THEN its AuditLog, no transaction (${TC})`,
      "handler:nothing-to-identify-400": "the schema's refine: no displayName, contactPhone, contactEmail, nationalId, passportNumber or userId: 400 on displayName",
      "handler:user-not-found-400": "a userId naming no live User: validateUserForTenantProfile throws 'User not found', which the catch answers 400",
      "handler:user-linked": "a userId of a User of the Company: the login is promoted to TENANT if it may be, linked, and its companyId set",
      "handler:user-already-a-tenant-400": "a userId already linked to a live Tenant of the Company: 400",
      "handler:user-role-forbidden-400": "a userId whose role may not be a tenant: 400 'This user role cannot be registered as a tenant'",
      "handler:audit-write-fails-after-row": "the Tenant and its Person are written, THEN createAuditLog, no transaction: a failing audit write leaves both and answers 500",
    }, {
      "handler:2xx": handover("the 2xx: its AuditLog's description is the sentence `Created operational tenant record <the new Tenant's id>`, and R3 (judge.ts, frozen) names an id only as a whole value, never inside text, so the two arms' descriptions differ by design; every row the 2xx writes BEFORE that audit is compared here by the scenarios `<name>-then-the-audit-write-fails` (a declared fault at AuditLog.create)"),
      "handler:nothing-to-identify-400": noTag("a schema refine's 400", "refuse-nothing-to-identify"),
      "handler:user-not-found-400": noTag("a handler 400", "refuse-user-not-found"),
      "handler:user-linked": handover("a body naming a login by userId (the ids differ by design across the arms, ADR-055)"),
      "handler:user-already-a-tenant-400": handover("a body naming a login by userId"),
      "handler:user-role-forbidden-400": handover("a body naming a login by userId"),
      "handler:audit-write-fails-after-row": auditAfter("inserts a Tenant and a Person", "partial-failure-audit-write"),
      ...digitFields,
    });

    bind(`POST ${X}/import`, `scenarios-${mount}-tenants-import.json`, tenantBulkImportSchema, {
      "handler:2xx": `importTenantsBulk answers 200 { created, failed, errors } after one interactive transaction writes each row's Tenant and Person, THEN one BULK_IMPORT AuditLog (${TC})`,
      "handler:row-refused-counted": "a row whose userId names no User fails alone: counted in failed with its index and message, the other rows written, 200",
      "handler:row-user-linked": "a row naming a login by userId: promoted and linked inside the transaction",
      "handler:a-row-with-nothing-to-identify-400": "the row schema's refine applies to every row: one row with nothing to identify refuses the whole body 400, nothing written",
      "handler:audit-write-fails-after-commit": "the rows commit, THEN createAuditLog: a failing audit write leaves them and answers 500",
    }, {
      "handler:row-refused-counted": noTag("a 2xx that counts a refused row", "import-one-row-refused"),
      "handler:row-user-linked": handover("a row naming a login by userId"),
      "handler:a-row-with-nothing-to-identify-400": noTag("a schema refine's 400", "refuse-a-row-with-nothing-to-identify"),
      "validation:tenants:too-short": { reason: "run.ts tagMet (frozen) reads too-short as a STRING value that is too short; tenants is an array (.min(1)), so its empty-array refusal cannot meet the tag", pinnedBy: "refuse-tenants-too-short" },
      "handler:audit-write-fails-after-commit": auditAfter("inserts Tenants and Persons in a committed transaction", "partial-failure-audit-write"),
    });

    bind(`POST ${X}/:tenantId/create-user`, `scenarios-${mount}-tenants-create-user.json`, tenantCreateUserSchema, {
      "handler:2xx": `createTenantUser answers 201 after one transaction writes the User (role TENANT, a bcrypt hash of the password), links it to the Tenant and its Person, THEN two AuditLogs (${TC})`,
      "handler:not-found-404": "no live Tenant of the Company has the id: 404 'Tenant not found' (read AFTER the zod parse)",
      "handler:already-has-a-login-400": "the Tenant already has a login: 400 'This tenant already has a portal user account'",
      "handler:email-registered-400": "a User (any Company) already has the email, lower-cased: 400 'Email already registered'",
      "handler:audit-write-fails-after-commit": "the login commits, THEN createAuditLog: a failing audit write leaves it and answers 500",
      ...scope,
    }, {
      "handler:2xx": handover("the 2xx: the User row's password is a bcrypt hash with a random salt, never the same bytes on two arms; the handover test runs bcrypt with one fixed salt (in the test only) and proves the hash is the password's; the real answer's omission of the hash is proven on PostgreSQL by tenant-login-and-upload.postgres.test.ts"),
      "handler:not-found-404": noTag("a handler 404", "refuse-tenant-not-found"),
      "handler:already-has-a-login-400": noTag("a handler 400", "refuse-tenant-already-has-a-login"),
      "handler:email-registered-400": noTag("a handler 400", "refuse-email-already-registered"),
      "handler:audit-write-fails-after-commit": handover("reached only past a 2xx's random hash"),
      ...scopeX,
    });

    bind(`PUT ${X}/:tenantId`, `scenarios-${mount}-tenants-put.json`, tenantUpdateSchema, {
      "handler:2xx": `updateTenant answers 200 after it writes the Tenant's defined fields, its Person (syncTenantPerson; a Tenant with none gets one) and THEN its AuditLog, no transaction (${TC})`,
      "handler:not-found-404": "no live Tenant of the Company has the id: 404 'Tenant not found' (read AFTER the zod parse)",
      "handler:empty-body-400": "the schema's refine: no field at all: 400 'At least one field is required'",
      "handler:already-linked-400": "a userId other than the Tenant's own login: 400 'Tenant is already linked to a user account', before any User is read",
      "handler:user-linked": "a userId of a User of the Company, on a Tenant with no login: promoted, linked, its companyId set",
      "handler:user-taken-400": "a userId already linked to another live Tenant: 400",
      "handler:user-not-found-500": "a userId naming no User, on a Tenant with no login: validateUserForTenantProfile throws and the catch answers 500 'Failed to update tenant'",
      "handler:audit-write-fails-after-row": "the Tenant and its Person are written, THEN createAuditLog: a failing audit write leaves both and answers 500",
      ...scope,
    }, {
      "handler:not-found-404": noTag("a handler 404", "refuse-tenant-not-found"),
      "handler:empty-body-400": noTag("a schema refine's 400", "refuse-empty-body"),
      "handler:already-linked-400": noTag("a handler 400", "refuse-relink-a-linked-tenant"),
      "handler:user-linked": handover("a body naming a login by userId"),
      "handler:user-taken-400": handover("a body naming a login by userId"),
      "handler:user-not-found-500": handover("a 500 on both arms, which R1 fails whatever the other arm answers"),
      "handler:audit-write-fails-after-row": auditAfter("updates a Tenant and inserts a Person", "partial-failure-audit-write"),
      ...digitFields,
      ...scopeX,
    });

    bind(`DELETE ${X}/:tenantId`, `scenarios-${mount}-tenants-delete.json`, null, {
      "handler:2xx": `deleteTenant answers 200 after it marks the Tenant deleted (isDeleted, isActive false), syncs its Person and THEN writes its AuditLog - nothing is removed (${TC})`,
      "handler:not-found-404": "no live Tenant of the Company has the id: 404 'Tenant not found'",
      "handler:active-lease-400": "the Tenant is on an ACTIVE, live Lease of the Company: 400 'Cannot delete tenant with an active lease', nothing written",
      "handler:audit-write-fails-after-row": "the Tenant is marked deleted, THEN createAuditLog: a failing audit write leaves it deleted and answers 500",
      ...scope,
    }, {
      "handler:not-found-404": noTag("a handler 404", "refuse-tenant-not-found"),
      "handler:active-lease-400": noTag("a handler 400", "refuse-tenant-with-an-active-lease"),
      "handler:audit-write-fails-after-row": auditAfter("updates a Tenant", "partial-failure-audit-write"),
      ...scopeX,
    }, createAux);

    bind(`POST ${X}/:tenantId/documents`, `scenarios-${mount}-tenants-documents.json`, null, {
      "handler:2xx": `uploadTenantDocument answers 200 after it stores the file, writes the Document and THEN its AuditLog (${TD})`,
      "handler:passport-photo": "documentType PASSPORT_PHOTO: the stored url also becomes the Tenant's photoUrl, carried to its Person",
      "handler:not-found-404": "no live Tenant of the Company has the id: 404 'Tenant not found'",
      "handler:no-file-400": "no file in a field named file or document_*: 400 'No document file uploaded'",
      "handler:file-content-400": "validateUploadedFileContent: bytes that are not what the declared type says: 400 INVALID_FILE_CONTENT, before the handler",
      ...scope,
    }, {
      "handler:2xx": handover("the 2xx: the stored file's url is random (the fallback store's nanoid), so the Document row and the answer differ by design across the arms; the handover test's store is a fake keyed by the bytes"),
      "handler:passport-photo": handover("a 2xx (its url is random)"),
      "handler:not-found-404": noTag("a handler 404", "refuse-tenant-not-found"),
      "handler:no-file-400": noTag("a handler 400", "refuse-no-file"),
      "handler:file-content-400": noTag("a middleware 400", "refuse-file-content-not-its-type"),
      ...scopeX,
    });
  }
  return out;
}

/*
 * #214 (P2-17, plan 03 slice 6): HRM PEOPLE - create, edit and delete a Designation, and create, edit and delete a
 * staff member (an Employee, and the login it may carry), on the admin mount's /hrm (six registrations of Hrm.Routes.ts,
 * mounted by src/routes/admin/index.ts as adminRoutes.use("/hrm", hrmRoutes): the admin mount's guards, no pm write gate,
 * no manager twin). The router's other 21 writes are money and stay on Express.
 *
 * WHAT NO SCENARIO CAN CARRY, recorded at the pin and replayed at HEAD by src/gateway/hr-people-handover.test.ts:
 *   - a staff login's 2xx (a create with loginEnabled, an edit that gives a login or a new password): the User row holds a
 *     bcrypt hash whose salt is random, so the two arms never write the same bytes; the handover test runs bcrypt with
 *     one fixed salt (in the test only) and proves with bcrypt.compareSync that the hash is the password's. Its fake
 *     client returns whole rows for a nested select, so the real omission of the hash from the answer is proven on
 *     PostgreSQL by src/business/hr/people/infrastructure/prisma-people.postgres.test.ts;
 *   - THE TWO-ROW WRITE AFTER ITS FIRST ROW (ruling 3, "two-row writes preserved"): the login is written, THEN the
 *     Employee, no transaction. A fault at Employee.create leaves the login - whose hash is random - so it is the
 *     handover test's (fake-prisma failOn "employee"). The comparator pins the ORDER: a fault at User.create writes no
 *     Employee (`partial-failure-the-login-write-fails`);
 *   - a body that names a row by id (a designationId): the ids differ by design across the arms (ADR-055).
 */
function staffBindings(): Record<string, Binding> {
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const handover = (what: string): Exclusion => ({ reason: `${what}; held byte for byte by src/gateway/hr-people-handover.test.ts` });
  // dry3 (docs/docs/findings/P2-17-staff): the judge compares a modified User row column by column, and
  // User.utilityCompanyIds is a MongoDB-only array that PostgreSQL holds as a join table (ADR-055, ticket 18) - [] against
  // null on a write that is identical. No register of the frozen judge names a MongoDB-only column, so a 2xx that writes
  // an EXISTING login is the handover test's.
  const LOGIN_ROW = "it writes an existing login's User row, whose MongoDB-only utilityCompanyIds (a join table on PostgreSQL, ADR-055) the frozen judge reads as [] against null";
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const DC = "DesignationController.ts at the pinned ref; the NestJS HrPeopleController at HEAD";
  const EC = "EmployeeController.ts at the pinned ref; the NestJS HrPeopleController at HEAD";
  const W = "scripts/p2/write-comparator";
  const H = "/api/v1/admin/hrm";
  const out: Record<string, Binding> = {};
  const bind = (route: string, file: string, zod: z.ZodTypeAny | null, branches: Record<string, string>, exclusions: Record<string, Exclusion>, auxiliary: Record<string, string> = LOGOUT) => {
    out[route] = {
      route,
      scenarios: `${W}/${file}`,
      admits: ADMIN,
      zod,
      handlerBranches: branches,
      exclusions: { "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR, ...exclusions },
      auxiliary,
    };
  };
  const arrayIsEmpty: Exclusion = {
    reason: "the edit's schema is all optional (.partial()): an array body parses as an EMPTY edit on both arms (Express behaviour, kept), so the handler goes on and the 400 the tag reads never comes",
    pinnedBy: "an-array-body-is-read-as-an-empty-body",
  };
  const designationAux = { ...LOGOUT, [`POST ${H}/designations`]: "creates the Designation the scenario then addresses (the fixture holds none)" };
  const staffAux = { ...LOGOUT, [`POST ${H}/staff`]: "creates the staff member (no login) the scenario then addresses" };

  bind(`POST ${H}/designations`, "scenarios-admin-hrm-designations-post.json", designationCreateSchema, {
    "handler:2xx": `createDesignation answers 201 after it writes one Designation, a blank code omitted (withOptionalCode) (${DC})`,
    "handler:code-taken-409": "a non-blank code another live Designation of the Company holds (hasDuplicateCompanyCode, in the handler): 409",
  }, {
    "handler:code-taken-409": noTag("a handler 409", "refuse-a-code-taken"),
  });
  bind(`PUT ${H}/designations/:designationId`, "scenarios-admin-hrm-designations-put.json", designationUpdateSchema, {
    "handler:2xx": `updateDesignation answers 200 after it writes the parsed fields, a blank code omitted (${DC})`,
    "handler:not-found-404": "no live Designation of the Company has the id: 404 'Designation not found' (read AFTER the zod parse)",
    "handler:code-taken-409": "a non-blank code ANOTHER live Designation holds: 409",
  }, {
    "validation:body:not-an-object": arrayIsEmpty,
    "handler:not-found-404": noTag("a handler 404", "refuse-a-deleted-designation"),
    "handler:code-taken-409": noTag("a handler 409", "refuse-another-designations-code"),
  }, { ...designationAux, [`DELETE ${H}/designations/:designationId`]: "deletes the Designation the scenario then edits: the 404 on a Designation that WAS one" });
  bind(`DELETE ${H}/designations/:designationId`, "scenarios-admin-hrm-designations-delete.json", null, {
    "handler:2xx": `deleteDesignation answers 200 after it marks the Designation deleted (isDeleted, isActive false) - nothing is removed and no Employee naming it is touched (${DC})`,
    "handler:not-found-404": "no live Designation of the Company has the id: 404",
    "handler:held-by-staff": "a Designation a staff member holds is deleted all the same; the Employee keeps its designationId",
  }, {
    "handler:not-found-404": noTag("a handler 404", "refuse-a-deleted-designation"),
    "handler:held-by-staff": handover("a staff member made to hold a Designation names it by id in the body (ADR-055)"),
  }, designationAux);

  bind(`POST ${H}/staff`, "scenarios-admin-hrm-staff-post.json", employeeCreateSchema, {
    "handler:2xx": `createEmployee answers 201 after it writes the Employee (no login: one row) (${EC})`,
    "handler:2xx-with-login": "loginEnabled: the login (a bcrypt hash of the password, 10 rounds) is written FIRST, then the Employee naming it - two calls, no transaction",
    "handler:password-required-400": "loginEnabled with no password: 400 'Password is required when login access is enabled'",
    "handler:login-email-required-400": "loginEnabled with no email: 400 'Email is required when login access is enabled'",
    "handler:email-taken-409": "a non-blank email another live staff member of the Company holds: 409",
    "handler:code-taken-409": "a non-blank employee code another live staff member of the Company holds: 409",
    "handler:no-staff-seat-403": "a login whose role takes a staff seat (ADMIN, MANAGER, PROPERTY_OWNER) when the Plan has none left: 403 PLAN_LIMIT_EXCEEDED, before the login is written",
    "handler:login-write-fails-first": "the login is the FIRST of the two writes: when it fails nothing is written and the catch answers 500 with the error's message",
    "handler:employee-write-fails-after-the-login": "the Employee is the SECOND write: when it fails the login stays (no transaction, ruling 3) and the catch answers 500",
    "handler:designation-by-id": "a designationId in the body is stored as given",
  }, {
    "handler:2xx-with-login": handover("the login's User row holds a bcrypt hash with a random salt, never the same bytes on two arms"),
    "handler:password-required-400": noTag("a handler 400", "refuse-a-login-with-no-password"),
    "handler:login-email-required-400": noTag("a handler 400", "refuse-a-login-with-no-email"),
    "handler:email-taken-409": noTag("a handler 409", "refuse-an-email-taken"),
    "handler:code-taken-409": noTag("a handler 409", "refuse-an-employee-code-taken"),
    "handler:no-staff-seat-403": noTag("a handler 403", "refuse-no-staff-seat"),
    "handler:login-write-fails-first": noTag("a declared fault's 500 with no row written", "partial-failure-the-login-write-fails"),
    "handler:employee-write-fails-after-the-login": handover("the login it leaves holds a bcrypt hash with a random salt"),
    "handler:designation-by-id": handover("a body naming a row by id (ADR-055)"),
  });
  bind(`PUT ${H}/staff/:employeeId`, "scenarios-admin-hrm-staff-put.json", employeeUpdateSchema, {
    "handler:2xx": `updateEmployee answers 200 after it writes the defined fields (an employeeCode sent blank is cleared) (${EC})`,
    "handler:login-edited": "a staff member with a login, no password sent: the login's name, role and isActive follow, no new hash; its email is never written",
    "handler:login-retired": "loginEnabled false on a staff member with a login: the login is retired (isActive false, isDeleted true) and unlinked",
    "handler:login-given": "loginEnabled with a password on one without a login: a new login (a random hash)",
    "handler:not-found-404": "no live staff member of the Company has the id: 404 (read AFTER the zod parse)",
    "handler:password-required-400": "loginEnabled on one with no login and no password: 400 'Password is required when enabling login access'",
    "handler:login-email-required-400": "loginEnabled with no email, sent or stored: 400",
    "handler:email-taken-409": "an email ANOTHER live staff member of the Company holds: 409",
    "handler:code-taken-409": "an employee code ANOTHER live staff member of the Company holds: 409",
    "handler:no-staff-seat-403": "a login that newly takes a staff seat when the Plan has none left: 403 PLAN_LIMIT_EXCEEDED",
    "handler:designation-by-id": "a designationId in the body is stored as given",
  }, {
    "validation:body:not-an-object": arrayIsEmpty,
    "handler:login-edited": handover(LOGIN_ROW),
    "handler:login-retired": handover(LOGIN_ROW),
    "handler:login-given": handover("the new login's User row holds a bcrypt hash with a random salt"),
    "handler:not-found-404": noTag("a handler 404", "refuse-not-a-staff-member"),
    "handler:password-required-400": noTag("a handler 400", "refuse-a-login-with-no-password"),
    "handler:login-email-required-400": noTag("a handler 400", "refuse-a-login-with-no-email"),
    "handler:email-taken-409": noTag("a handler 409", "refuse-another-staff-members-email"),
    "handler:code-taken-409": noTag("a handler 409", "refuse-another-staff-members-code"),
    "handler:no-staff-seat-403": noTag("a handler 403", "refuse-no-staff-seat"),
    "handler:designation-by-id": handover("a body naming a row by id (ADR-055)"),
  }, staffAux);
  bind(`DELETE ${H}/staff/:employeeId`, "scenarios-admin-hrm-staff-delete.json", null, {
    "handler:2xx": `deleteEmployee answers 200 after it retires the login (if any) and THEN marks the Employee deleted (isDeleted, isActive false, loginEnabled false) - nothing is removed (${EC})`,
    "handler:has-payroll": "a staff member with payroll lines is deleted all the same (no refusal on Express); no Payroll, PayrollLine or Payslip row is touched (core-writes observation)",
    "handler:login-retired": "a staff member with a login: the login is retired (isActive false, isDeleted true) BEFORE the Employee is marked deleted",
    "handler:not-found-404": "no live staff member of the Company has the id: 404",
  }, {
    "handler:has-payroll": noTag("a 2xx on a row other rows name", "delete-a-staff-member-with-payroll"),
    "handler:login-retired": handover(LOGIN_ROW),
    "handler:not-found-404": noTag("a handler 404", "refuse-not-a-staff-member"),
  }, staffAux);
  return out;
}

/*
 * #207 (P3 M05, plan phase-3/02 section 3): OWNERSHIP, FEE SETTINGS, ASSIGNMENT, HANDOVER - fifteen writes:
 * POST /units/:unitId/ownerships (OwnershipUnderUnit.Routes.ts), PUT and DELETE /ownerships/:ownershipId
 * (OwnershipById.Routes.ts), PUT /units/:unitId/assignment and /units/:unitId/fee-settings (UnitOwnerExtras.Routes.ts),
 * POST /units/:unitId/owners/bootstrap (OwnerBootstrap.Routes.ts) and POST /owners/:ownerId/ownerships/bulk
 * (Owner.Routes.ts), each on the admin and the manager mount; and POST /units/:unitId/handover (UnitHandover.Routes.ts),
 * admin only, behind the route's Module switch. The admin mount puts the pm write gate in front of /assignment and
 * /fee-settings (requirePmForWrites: the fixture Company holds pm, so it lets every request through).
 *
 * PROOF DEPTH ON THE MANAGER TWIN (owner ruling 10, batch 2, 17 Dec): the same router file is mounted twice and each
 * route is ONE handler. The admin registration carries the full validation matrix; the manager registration carries its
 * whole guard chain (requireManagerScope included), one success per route where a success can be sent, the handler's
 * own manager-building refusal (denyIfManagerBuildingDenied) and the money checksum. Its derived validation tags are
 * excluded here by name, each pinned by the admin file's scenario of the same name.
 *
 * WHAT NO SCENARIO CAN SEND, AND WHERE IT IS HELD INSTEAD:
 *   - A 2xx whose body names a row by id: POST /ownerships' and the assignment's ownerId, the bulk's unitIds, the
 *     handover's saleRef. A row has a different id on each arm and run.ts resolves ids only in a path (path-params.ts,
 *     frozen). Held by the golden master (set-up S01-S03 open three Ownerships through POST /ownerships; appended step
 *     O1/H1 assigns, bulk-assigns and hands a let Unit over - MongoDB main against head, MongoDB against PostgreSQL at
 *     head) and by the real-PostgreSQL tests at head (src/business/core/ownership-writes/ownership-writes.postgres.test.ts).
 *     Their refusals that need no real id (an owner, a unit or a sale of no row) are compared here.
 *   - The bootstrap's 2xx: the new login's password is a bcrypt hash with a random salt, never the same bytes on two
 *     arms. Held by the real-PostgreSQL test at head (src/business/core/ownership-writes/ownership-writes.postgres.test.ts: the
 *     hash proved to be the password's, the Mandate following the new Owner) and the golden master's step O1. #208 (the
 *     manager's bootstrap names no building check) is preserved, and pinned by the manager file's refusals.
 *   - ONE_ACTIVE_MANDATE (409; 500 on the bootstrap, whose catch-all does not name it): two writes racing on one Unit.
 *     Held by src/services/ownership-creation.race.postgres.test.ts (F1's index one_active_mandate_per_unit).
 *   - A percentage Service Fee above 100 (owner ruling 6): 200 on MongoDB, 400 on the new stack. The -ruled.json file.
 */
function ownershipBindings(): Record<string, Binding> {
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const managerScope = {
    "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
    "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
  };
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const managerScopePinned: Record<string, Exclusion> = {
    "guard:manager-scope:MANAGER_NO_BUILDING": noTag("the manager-scope guard", "refuse-manager-no-building"),
    "guard:manager-scope:BUILDING_NOT_FOUND": noTag("the manager-scope guard", "refuse-manager-building-not-found"),
  };
  const ruling10 = (schema: z.ZodTypeAny | null): Record<string, Exclusion> =>
    schema
      ? Object.fromEntries(
          validationTags(schema).map((t) => [t, {
            reason: `owner ruling 10 (batch 2, 17 Dec): the manager registration runs the SAME handler as the admin one (the router file is mounted on both); ${t} is compared by the admin registration's scenario file`,
          }]),
        )
      : {};
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const BODY_ID = (what: string) =>
    ({ reason: `every 2xx names ${what} BY ID in the body, and run.ts resolves ids only in a path (path-params.ts, frozen): held by the golden master (set-up and appended step O1/H1; MongoDB main against head, MongoDB against PostgreSQL at head) and the real-PostgreSQL tests at head` });
  const MANDATE_RACE: Exclusion = { reason: "a second open Mandate on one Unit is reached only by two writes racing (the index one_active_mandate_per_unit): held by src/services/ownership-creation.race.postgres.test.ts at head" };
  const OC = "OwnershipController.ts at the pinned ref; NestJS OwnershipWritesController (src/business/core/ownership-writes) at HEAD";
  const UA = "UnitAssignmentController.ts at the pinned ref; NestJS UnitOwnerWritesController (src/business/pm/unit-owner-writes) at HEAD";
  const FS = "UnitFeeSettingsController.ts at the pinned ref; NestJS UnitOwnerWritesController at HEAD";
  const OB = "OwnerController.ts's bootstrapOwnerForUnit at the pinned ref; NestJS UnitOwnerWritesController at HEAD";
  const HO = "UnitHandoverController.ts's makeUnitHandoverHandler at the pinned ref; NestJS OwnershipWritesController at HEAD";
  const out: Record<string, Binding> = {};
  for (const mount of ["admin", "manager"] as const) {
    const manager = mount === "manager";
    const P = `/api/v1/${mount}`;
    const admits = manager ? MANAGER : ADMIN;
    const AUX: Record<string, string> = {
      ...LOGOUT,
      [`GET ${P}/units/:unitId/ownerships`]: "the READ-BACK: the Unit's Ownerships with their owners (listOwnershipsForUnit)",
      [`GET ${P}/units/:unitId/assignment`]: "the READ-BACK: the Unit's active Owner and occupancy (getUnitAssignment)",
      [`GET ${P}/units/:unitId/fee-settings`]: "the READ-BACK: the fee terms of the Unit's open Mandate (getUnitFeeSettings)",
    };
    const managerBuilding = { "handler:manager-building-403": "denyIfManagerBuildingDenied (src/utils/manager-scope.ts): a Unit outside the manager's buildings answers 403" };
    const managerBuildingPinned = { "handler:manager-building-403": noTag("a handler 403", "refuse-outside-his-buildings") };
    const bind = (route: string, file: string, zod: z.ZodTypeAny | null, branches: Record<string, string>, exclusions: Record<string, Exclusion>, withBuilding = true) => {
      out[route] = {
        route,
        scenarios: `scripts/p2/write-comparator/${file}`,
        admits,
        zod,
        handlerBranches: { ...branches, ...(manager ? { ...managerScope, ...(withBuilding ? managerBuilding : {}) } : {}) },
        exclusions: {
          "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR,
          ...(manager ? { ...managerScopePinned, ...(withBuilding ? managerBuildingPinned : {}), ...ruling10(zod) } : {}),
          // The route's own exclusions last: a reason written for one route (the bulk's manager-building check, which needs
          // Unit ids in the body) overrides the mount's generic one.
          ...exclusions,
        },
        auxiliary: AUX,
      };
    };
    const adminOnly = (e: Record<string, Exclusion>, managerReason = "the same handler's refusals are compared on the admin registration"): Record<string, Exclusion> =>
      manager ? Object.fromEntries(Object.keys(e).map((k) => [k, { reason: `owner ruling 10 (batch 2, 17 Dec): ${managerReason} - its scenario there is ${e[k].pinnedBy ?? k}` }])) : e;

    // ---- O1 open an Ownership
    bind(`POST ${P}/units/:unitId/ownerships`, `scenarios-${mount}-units-ownerships-post.json`, ownershipCreateSchema, {
      "handler:2xx": `createOwnershipForUnit answers 201 after ONE transaction (runCreateOwnershipTransaction: openOwnership ends the Unit's other active Ownerships, records the Owner's Person and the Unit Events, and the observers close and open the Management Mandate, freezing its fee terms and re-pointing the fee row; then the occupancy cache), THEN the audit row (${OC})`,
      "handler:unit-not-found-404": "no live Unit of the Company has the id: 404",
      "handler:owner-not-found-400": "no live User of the Company has the body's ownerId: 400, nothing written",
      "handler:owner-not-property-owner-400": "the ownerId names a User of the Company who is no PROPERTY_OWNER: 400",
      "handler:one-active-mandate-409": "OneActiveMandateError (P2002 on the one-active-Mandate index): 409 ONE_ACTIVE_MANDATE, the transaction rolled back",
    }, {
      "handler:2xx": BODY_ID("the Owner (ownerId)"),
      "handler:owner-not-property-owner-400": { reason: "needs the id of a real User in the body (as handler:2xx): held by the real-PostgreSQL test at head" },
      "handler:one-active-mandate-409": MANDATE_RACE,
      "handler:owner-not-found-400": noTag("a handler 400", "refuse-an-owner-of-no-row"),
      ...adminOnly({ "handler:unit-not-found-404": noTag("a handler 404", "refuse-a-deleted-unit") }),
    });

    // ---- O2 change an Ownership
    const auditText = (sentence: string, file = "OwnershipController.ts", whose = "the Ownership's id", gm = " and the golden master's appended step (O1)"): Exclusion => ({
      reason: `the 2xx: its AuditLog's description is the sentence \`${sentence} <${whose}>\` (${file}), and R3 (judge.ts, frozen) names an id only as a whole value, never inside text, so the two arms' descriptions differ by design; every row the 2xx writes BEFORE that audit (Ownership, Mandate, fee row, letting guard, Unit, RentalProfile, Unit Events, as the write reaches them) is compared here by the scenarios \`<name>-then-the-audit-write-fails\` (a declared fault at AuditLog.create; createAuditLog rethrows, so they answer 500); the 2xx itself is held by ownership-writes.postgres.test.ts at head${gm}`,
    });
    bind(`PUT ${P}/ownerships/:ownershipId`, `scenarios-${mount}-ownerships-put.json`, ownershipUpdateSchema, {
      "handler:2xx": `updateOwnership answers 200 after ONE transaction (changeOwnership: the Unit Event, and the Mandate follows the change), then syncUnitOccupancy OUTSIDE it, then the audit row (${OC})`,
      "handler:not-found-404": "no live Ownership of the Company has the id: 404",
      "handler:one-active-mandate-409": "OneActiveMandateError: 409 ONE_ACTIVE_MANDATE, the change rolled back",
    }, {
      "handler:one-active-mandate-409": MANDATE_RACE,
      "handler:2xx": auditText("Updated ownership"),
      ...adminOnly({ "handler:not-found-404": noTag("a handler 404", "refuse-a-deleted-ownership") }),
    });

    // ---- O3 delete an Ownership
    bind(`DELETE ${P}/ownerships/:ownershipId`, `scenarios-${mount}-ownerships-delete.json`, null, {
      "handler:2xx": `deleteOwnership answers 200 after ONE transaction (changeOwnership isDeleted: the Unit Event marked, the Mandate closed with its fee terms frozen), then the audit row (${OC})`,
      "handler:not-found-404": "no live Ownership of the Company has the id: 404",
      "handler:one-active-mandate-409": "OneActiveMandateError: 409 ONE_ACTIVE_MANDATE",
    }, {
      "handler:one-active-mandate-409": MANDATE_RACE,
      "handler:2xx": auditText("Deleted ownership"),
      ...adminOnly({ "handler:not-found-404": noTag("a handler 404", "refuse-a-deleted-ownership") }),
    });

    // ---- O4 the unit assignment
    bind(`PUT ${P}/units/:unitId/assignment`, `scenarios-${mount}-units-assignment-put.json`, unitAssignmentUpsertSchema, {
      "handler:2xx": `upsertUnitAssignment's clear path ({ clear: true }, read before the schema) answers 200 after ONE transaction ending the active Ownership (and its Mandate), then the occupancy cache and the audit row (${UA})`,
      "handler:assign-2xx": "the assign path: the same owner's dates moved, or a new Owner opened through createOwnershipRecord (as POST /ownerships), 200",
      "handler:unit-not-found-404": "no live Unit of the Company has the id: 404",
      "handler:owner-not-found-400": "the ownerId names no active PROPERTY_OWNER of the Company: 400",
      "handler:one-active-mandate-409": "OneActiveMandateError: 409",
    }, {
      "handler:assign-2xx": BODY_ID("the Owner (ownerId)"),
      "handler:2xx": auditText("Cleared unit assignment for unit", "UnitAssignmentController.ts", "the Unit's id", ""),
      "handler:one-active-mandate-409": MANDATE_RACE,
      ...adminOnly({
        "handler:unit-not-found-404": noTag("a handler 404", "refuse-a-deleted-unit"),
        "handler:owner-not-found-400": noTag("a handler 400", "refuse-an-owner-of-no-row"),
      }),
    });

    // ---- O5 the fee terms
    bind(`PUT ${P}/units/:unitId/fee-settings`, `scenarios-${mount}-units-fee-settings-put.json`, unitFeeSettingsUpsertSchema, {
      "handler:2xx": `upsertUnitFeeSettings answers 200 after ONE withCashAndBankTransaction (saveUnitFeeSettings: the Unit's letting guard claimed, the open Mandate's fee row written, the Mandate opened when the Unit has none), then the audit row (${FS})`,
      "handler:unit-not-found-404": "no live Unit of the Company has the id: 404",
      "handler:owner-occupied-400": "the Unit has an active Ownership and its derived occupancy is OWNER_OCCUPIED: 400 'Fee settings apply to Rental units only'",
      "handler:not-in-pm-409": "a write that raises a charge on a Unit outside Property Management (Brief 20): 409 UNIT_NOT_IN_PROPERTY_MANAGEMENT",
    }, {
      "handler:2xx": auditText("Updated fee settings for unit", "UnitFeeSettingsController.ts", "the Unit's id", ""),
      ...(manager ? {} : { "validation:body:not-an-object": { reason: "every field of the schema is optional with a default and sanitizeAll spreads an array body into an object of its indexes, so the handler reads {} and writes the defaults - on both arms", pinnedBy: "an-array-body-is-read-as-an-empty-body-then-the-audit-write-fails" } }),
      "handler:owner-occupied-400": { reason: "the occupancy is derived from the Unit's active Lease (an OWNER occupant), and the fixture holds no owner-occupied Lease; a setup edit can set a field but not make the Lease the derivation reads: held by the real-PostgreSQL test at head" },
      "handler:not-in-pm-409": { reason: "the refusal needs a Unit of a Building with a Property Management period whose Unit holds no role in force today, and a write that RAISES a charge on it; the scenarios write only to Hodan Towers, Bakara Plaza and Waberi Heights, which hold no period (the control of unitIdsOutsidePm: every Unit is in): held by src/business/pm/mandate/unit-fee-settings.b20.test.ts at both refs" },
      ...adminOnly({ "handler:unit-not-found-404": noTag("a handler 404", "refuse-a-deleted-unit") }),
    });

    // ---- O6 the owner bootstrap
    bind(`POST ${P}/units/:unitId/owners/bootstrap`, `scenarios-${mount}-units-owners-bootstrap.json`, ownerBootstrapSchema, {
      "handler:2xx": `bootstrapOwnerForUnit answers 201 after ONE transaction (the User, role PROPERTY_OWNER with a bcrypt hash of the password; its Person; an Ownership through createOwnershipRecord, as POST /ownerships), THEN two audit rows (${OB})`,
      "handler:unit-not-found-404": "no live Unit of the Company has the id: 404",
      "handler:email-registered-400": "a User with the e-mail exists: 400 'Email already registered', nothing written",
      "handler:one-active-mandate-500": "OneActiveMandateError reaches the handler's catch-all, which names no AppError: 500",
    }, {
      "handler:2xx": { reason: "the User row holds a bcrypt hash whose salt is random, so the two arms never write the same bytes: held by the real-PostgreSQL test at head (the hash proved to be the password's, the Mandate following the new Owner) and the golden master's step O1" },
      "handler:one-active-mandate-500": MANDATE_RACE,
      "handler:email-registered-400": noTag("a handler 400", "refuse-an-email-already-registered"),
      ...adminOnly({ "handler:unit-not-found-404": noTag("a handler 404", "refuse-a-deleted-unit") }),
    }, false);

    // ---- O7 the bulk assignment
    bind(`POST ${P}/owners/:ownerId/ownerships/bulk`, `scenarios-${mount}-owners-ownerships-bulk.json`, ownerBulkAssignSchema, {
      "handler:2xx": `bulkAssignUnitsToOwner answers 200 after ONE transaction ({ maxWait 10000, timeout 60000 }) opening an Ownership per Unit through createOwnershipRecord (${UA})`,
      "handler:owner-not-found-404": "the path names no active PROPERTY_OWNER of the Company: 404",
      "handler:units-not-found-404": "a unitId names no live Unit of the Company: 404 'Some units were not found'",
      "handler:units-already-owned-409": "a Unit already has another active Owner and confirmReassign is not true: 409 UNITS_ALREADY_OWNED, nothing written",
      "handler:one-active-mandate-409": "OneActiveMandateError: 409",
    }, {
      "handler:2xx": BODY_ID("the Units (unitIds)"),
      "handler:units-already-owned-409": { reason: "needs the ids of real Units in the body (as handler:2xx): held by the golden master's step O1 and the real-PostgreSQL test at head" },
      "handler:one-active-mandate-409": MANDATE_RACE,
      "handler:units-not-found-404": noTag("a handler 404", "refuse-units-of-no-row"),
      ...adminOnly({ "validation:unitIds:too-short": { reason: "run.ts tagMet reads too-short as a STRING sent, and unitIds is an array (zod min(1)): the empty array is sent and refused 400 but can carry no tag", pinnedBy: "refuse-unitIds-empty" } }),
      ...adminOnly({ "handler:owner-not-found-404": noTag("a handler 404", "refuse-an-owner-who-is-a-tenant") }),
      ...(manager ? { "handler:manager-building-403": { reason: "the manager-building check runs per Unit after the Units are read, so it needs the ids of real Units in the body (as handler:2xx): held by the real-PostgreSQL test at head" } } : {}),
    });

    // ---- H1 the handover (admin only)
    if (!manager) {
      bind(`POST ${P}/units/:unitId/handover`, `scenarios-${mount}-units-handover.json`, unitHandoverSchema, {
        "handler:2xx": `the handover answers 200 after ONE transaction (handOverUnit over the composition root's ports: the closed sale read, pm's blockers checked, the seller's Ownership ended and the buyers' begun, the target attached, sales detached, and the Mandate moved to a sole buyer: #210), then the audit row (${HO})`,
        "handler:module-disabled-403": "the route's Module switch, requireModulesFrom(handoverModules): a Company that does not hold the source Module (sales) or the target's (assoc) is refused before the handler",
        "handler:unit-not-found-404": "no live Unit of the Company has the id: 404",
        "handler:sale-not-found": "no Deal of the Company has the saleRef: HandoverRefused SALE_NOT_FOUND",
        "handler:handover-refused": "every other HandoverRefused / OwnershipTransferRefused: SALE_FOR_ANOTHER_UNIT, SALE_NOT_CLOSED, NOT_IN_SALES, pm's blockers (open or later Invoices, later Management Charges, unbilled or unposted rent before the transfer), a transfer date in the future",
        "handler:unit-role-409": "UnitRoleRuleError from the target's attach or the source's detach: 409",
      }, {
        "handler:2xx": { reason: "needs a CLOSED Deal on the Unit, and the fixture holds no sales_deals (0 documents) - nor can a scenario name one in the body (run.ts resolves ids only in a path): held by the golden master's appended step H1 (a let Unit handed over; MongoDB main against head, MongoDB against PostgreSQL at head) and the real-PostgreSQL test at head" },
        "handler:handover-refused": { reason: "every refusal past SALE_NOT_FOUND needs a Deal (as handler:2xx): held by the golden master's step H1 (a second handover of the same sale: NOT_IN_SALES) and the real-PostgreSQL test at head" },
        "handler:unit-role-409": { reason: "needs a Deal (as handler:2xx); held by src/business/core/unit-handover tests at head" },
        "validation:buyers:too-short": { reason: "run.ts tagMet reads too-short as a STRING sent, and buyers is an array (zod min(1)): the empty array is sent and refused 400 but can carry no tag", pinnedBy: "refuse-buyers-empty" },
        "handler:module-disabled-403": noTag("the Module switch's 403", "refuse-sales-module-not-held"),
        "handler:unit-not-found-404": noTag("a handler 404", "refuse-a-deleted-unit"),
        "handler:sale-not-found": noTag("a HandoverRefused", "refuse-a-sale-of-no-row"),
      });
    }
  }
  return out;
}

/*
 * #222 (P3 M02, plan phase-3/02 section 3): INVOICES - the three invoice writes that move to NestJS, on the admin and the
 * manager mounts: POST /:invoiceId/cancel, POST /:invoiceId/send-reminder and DELETE /:invoiceId. The /financial router
 * puts requirePmForWrites("/financial/invoices") in front of them on BOTH mounts, after each mount's own guards. The other
 * four invoice writes stay on Express (issue #222) and are not bound here.
 *
 * PROOF DEPTH ON THE MANAGER TWIN: owner ruling 10 (batch 2, 17 Dec), as cashAndBankBindings states it.
 */
function invoiceBindings(): Record<string, Binding> {
  const ADMIN = { roles: ["ADMIN"], file: "src/routes/nest/ported-routes.ts", text: "const adminChain = [authn, requireWritableCompany, authorize(UserRole.ADMIN)]" };
  const MANAGER = { roles: ["MANAGER"], file: "src/routes/nest/ported-routes.ts", text: "const managerChain = [authn, requireWritableCompany, checkRole([UserRole.MANAGER]), requireManagerScope]" };
  const noTag = (what: string, pinnedBy: string): Exclusion => ({ reason: `no tag kind for ${what} in run.ts tagMet (frozen)`, pinnedBy });
  const LOGOUT = { "POST /api/v1/auth/logout": "blacklists the bearer token (AuthController.logout), the only way to reach TOKEN_REVOKED" };
  const IC = "InvoiceController.ts at the pinned ref; the NestJS InvoicesController at HEAD";
  const out: Record<string, Binding> = {};
  for (const mount of ["admin", "manager"] as const) {
    const manager = mount === "manager";
    const I = `/api/v1/${mount}/financial/invoices`;
    const AUX: Record<string, string> = {
      ...LOGOUT,
      [`GET ${I}`]: "the READ-BACK: the Company's (the manager's Buildings') live Invoices (listInvoices)",
      [`GET ${I}/:invoiceId`]: "the READ-BACK: one Invoice with its Payments (getInvoiceById)",
      [`GET ${I}/kpis`]: "the READ-BACK: counts by status and the amount outstanding (getInvoiceKpis)",
      [`GET ${I}?tab=cancelled`]: "the READ-BACK: the cancelled Invoices",
      [`GET ${I}?limit=100`]: "the READ-BACK: every live Invoice on one page",
      [`POST ${I}/:invoiceId/cancel?reason=M02%20query`]: "the route itself with the reason in the query: run.ts matches a path with its query",
    };
    const ruling10 = (pinned: string): Exclusion => ({ reason: `owner ruling 10 (batch 2, 17 Dec): the manager registration runs the SAME handler as the admin one; compared by the admin registration's scenario ${pinned}` });
    const bind = (route: string, file: string, zod: z.ZodTypeAny | null, branches: Record<string, string>, exclusions: Record<string, Exclusion>) => {
      out[route] = {
        route,
        scenarios: `scripts/p2/write-comparator/${file}`,
        admits: manager ? MANAGER : ADMIN,
        zod,
        handlerBranches: {
          ...branches,
          "guard:pm-write-gate:MODULE_DISABLED": "requirePmForWrites (src/platform/access/pm-write-gate.ts, mounted on /invoices by Financial.Routes.ts, so on both mounts): a write while the Company does not hold pm answers 403 MODULE_DISABLED before the handler",
          ...(manager
            ? {
                "guard:manager-scope:MANAGER_NO_BUILDING": "requireManagerScope (src/utils/manager-scope.ts) answers 403 MANAGER_NO_BUILDING when the manager has no active assignment",
                "guard:manager-scope:BUILDING_NOT_FOUND": "requireManagerScope answers 404 BUILDING_NOT_FOUND when every assigned Building is deleted",
              }
            : {}),
        },
        exclusions: {
          "guard:authenticate:CONFIG_ERROR": BINDINGS_CONFIG_ERROR,
          "guard:pm-write-gate:MODULE_DISABLED": noTag("the pm write gate", "refuse-pm-suspended"),
          ...exclusions,
          ...(manager
            ? {
                "guard:manager-scope:MANAGER_NO_BUILDING": noTag("the manager-scope guard", "refuse-manager-no-building"),
                "guard:manager-scope:BUILDING_NOT_FOUND": noTag("the manager-scope guard", "refuse-manager-building-not-found"),
              }
            : {}),
        },
        auxiliary: AUX,
      };
    };
    const outOfScope: Record<string, string> = manager ? { "handler:building-denied-403": "an Invoice of a Building outside the manager's: 403 BUILDING_ACCESS_DENIED, after the Invoice is found" } : {};
    const outOfScopeX: Record<string, Exclusion> = manager ? { "handler:building-denied-403": noTag("a 403", "refuse-an-invoice-outside-scope") } : {};

    bind(`POST ${I}/:invoiceId/cancel`, `scenarios-${mount}-financial-invoices-cancel.json`, null, {
      "handler:2xx": `cancelInvoice answers 200 after ONE withCashAndBankTransaction refuses an Invoice with Payments, sets CANCELLED and balance 0, and reverses its journal entry (${IC})`,
      "handler:not-found-404": "no live Invoice of the Company has the id: 404",
      "handler:reason-required-400": "no reason in the body or the query: 400 REASON_REQUIRED, after the Invoice is found",
      "handler:has-payments-400": "the Invoice has Payments that count: 400 with the rule's message, the transaction rolls back",
      ...outOfScope,
    }, {
      "handler:not-found-404": manager ? ruling10("refuse-a-deleted-invoice") : noTag("a handler 404", "refuse-a-deleted-invoice"),
      "handler:reason-required-400": manager ? ruling10("refuse-without-a-reason") : noTag("a handler 400", "refuse-without-a-reason"),
      "handler:has-payments-400": manager ? ruling10("refuse-an-invoice-with-payments") : noTag("a handler 400", "refuse-an-invoice-with-payments"),
      ...outOfScopeX,
    });
    bind(`DELETE ${I}/:invoiceId`, `scenarios-${mount}-financial-invoices-delete.json`, null, {
      "handler:never-deletes-409": `deleteInvoice always refuses a live Invoice: 409 INVOICE_DELETE_NOT_ALLOWED, nothing written - there is no 2xx (${IC})`,
      "handler:not-found-404": "no live Invoice of the Company has the id: 404",
      ...outOfScope,
    }, {
      "handler:never-deletes-409": noTag("a handler 409", "refuse-to-delete-an-invoice"),
      "handler:not-found-404": manager ? ruling10("refuse-a-deleted-invoice") : noTag("a handler 404", "refuse-a-deleted-invoice"),
      ...outOfScopeX,
    });
    const reminderTags = validationTags(invoiceSendReminderSchema);
    bind(`POST ${I}/:invoiceId/send-reminder`, `scenarios-${mount}-financial-invoices-send-reminder.json`, invoiceSendReminderSchema, {
      "handler:2xx": `sendInvoiceReminderHandler answers 200 when at least one channel sent, after it writes the InvoiceReminder (${IC})`,
      "handler:every-channel-failed-422": "no channel sent (none is configured): 422 with each channel's error, and the InvoiceReminder is written all the same",
      "handler:not-found-404": "no live Invoice of the Company has the id: 404 'Invoice not found'",
      "handler:paid-or-cancelled-400": "a PAID or CANCELLED Invoice: 400, nothing written",
    }, {
      "handler:2xx": { reason: "a 2xx needs a message to leave, and both arms refuse every outbound call (serve-arm.ts): held by the real-PostgreSQL test at head, with a fake at the provider port" },
      "handler:every-channel-failed-422": noTag("a handler 422", "remind-with-no-channel-configured"),
      "handler:not-found-404": manager ? ruling10("refuse-a-deleted-invoice") : noTag("a handler 404", "refuse-a-deleted-invoice"),
      "handler:paid-or-cancelled-400": manager ? ruling10("refuse-a-paid-invoice") : noTag("a handler 400", "refuse-a-paid-invoice"),
      ...(manager
        ? Object.fromEntries(reminderTags.map((t) => [t, ruling10(`for ${t}`)]))
        : { "validation:channels:too-short": { reason: "run.ts tagMet (frozen) reads too-short as a STRING value that is too short; channels is an array (.min(1))", pinnedBy: "refuse-channels-empty" } }),
    });
  }
  return out;
}

export function authenticateCodes(): string[] {
  const src = read("src/middlewares/auth.ts");
  const from = src.indexOf("async function verifyTokenAndLoadActiveUser");
  const to = src.indexOf("export const authorize");
  if (from < 0 || to < 0 || to < from) throw new Error("auth.ts no longer has verifyTokenAndLoadActiveUser before authorize; re-read the guard");
  return [...new Set([...src.slice(from, to).matchAll(/code:\s*'([A-Z_]+)'/g)].map((m) => m[1]))].sort();
}

export function readOnlyReasons(): string[] {
  const src = read("src/utils/company-access.ts");
  return [...new Set([...src.matchAll(/readOnly:\s*true,\s*reason:\s*"([A-Z_]+)"/g)].map((m) => m[1]))].sort();
}

export function refusedRoles(b: Binding): string[] {
  if (!read(b.admits.file).includes(b.admits.text)) throw new Error(`${b.admits.file} no longer contains "${b.admits.text}"; the admitted roles must be re-read`);
  const roles = Object.values(UserRole as unknown as Record<string, string>);
  if (!roles.length) throw new Error("the generated client exposes no UserRole enum");
  return roles.filter((r) => !b.admits.roles.includes(r)).sort();
}

/* zod 4 (the app's version): a schema's kind is _def.type; a check's kind is its _zod.def.check. */
type ZodNode = { _def: { type: string; checks?: Array<{ _zod?: { def?: { check?: string } } }>; innerType?: ZodNode; in?: ZodNode }; isOptional: () => boolean };
export function validationTags(schema: z.ZodTypeAny): string[] {
  const tags = ["validation:body:not-an-object"];
  const obj = schema as unknown as { shape?: Record<string, ZodNode>; _def: { type: string } };
  if (obj._def.type !== "object" || !obj.shape) throw new Error("the route's schema is not a z.object; derive its tags by hand");
  for (const [field, f] of Object.entries(obj.shape)) {
    tags.push(`validation:${field}:wrong-type`);
    if (!f.isOptional()) tags.push(`validation:${field}:missing`);
    let node: ZodNode | undefined = f;
    const seen: ZodNode[] = [];
    while (node && !seen.includes(node)) {
      seen.push(node);
      if (node._def.checks?.some((c) => c._zod?.def?.check === "min_length")) tags.push(`validation:${field}:too-short`);
      node = node._def.innerType ?? node._def.in;
    }
  }
  return [...new Set(tags)].sort();
}

/** Every tag the route must cover, and the exclusions that are stated rather than covered. */
export function requiredCovers(b: Binding): { required: string[]; excluded: Record<string, Exclusion> } {
  const all = [
    ...authenticateCodes().map((c) => `guard:authenticate:${c}`),
    ...readOnlyReasons().map((r) => `guard:writable-company:${r}`),
    ...refusedRoles(b).map((r) => `guard:role:${r}`),
    ...(b.zod ? validationTags(b.zod) : []),
    ...Object.keys(b.handlerBranches),
  ];
  for (const k of Object.keys(b.exclusions)) if (!all.includes(k)) throw new Error(`stale exclusion ${k}: no derivation produces it any more`);
  return { required: all.filter((t) => !b.exclusions[t]).sort(), excluded: b.exclusions };
}
