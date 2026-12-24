import { Module, type DynamicModule } from "@nestjs/common";
import { activateTemplate, createTemplate, getTemplate, listTemplates, previewTemplate, removeTemplate, restoreTemplate, testTemplate, updateTemplate } from "@/controller/global/settings/PlatformEmailTemplateController";
import { PLATFORM_EMAIL_TEMPLATES_HANDLERS, type PlatformEmailTemplatesHandlers } from "./application/platform-email-templates";
import { PlatformEmailTemplatesController } from "./presentation/platform-email-templates.controller";

/** The handlers, bound to the port by token. */
const handlers = {
  listTemplates,
  previewTemplate,
  testTemplate,
  createTemplate,
  getTemplate,
  updateTemplate,
  activateTemplate,
  restoreTemplate,
  removeTemplate,
} as unknown as PlatformEmailTemplatesHandlers;

/** THE PLATFORM'S E-MAIL TEMPLATES. It registers the routes and nothing in front of them: the guard chains are the composition root's. */
@Module({})
export class PlatformEmailTemplatesModule {
  static register(): DynamicModule {
    return {
      module: PlatformEmailTemplatesModule,
      controllers: [PlatformEmailTemplatesController],
      providers: [{ provide: PLATFORM_EMAIL_TEMPLATES_HANDLERS, useValue: handlers }],
    };
  }
}
