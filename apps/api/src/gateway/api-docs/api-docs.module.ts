import { Module } from "@nestjs/common";
import { DiscoveryModule } from "@nestjs/core";
import { ApiDocsController } from "./api-docs.controller";

/** Swagger at /docs (ADR-060). The gateway imports it only where ./setting.ts says the document is shown. */
@Module({ imports: [DiscoveryModule], controllers: [ApiDocsController] })
export class ApiDocsModule {}
