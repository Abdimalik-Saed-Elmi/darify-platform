/**
 * GET /docs: Swagger's page over ./openapi-document.ts. Registered only where ./setting.ts says so.
 *
 * The page's files are swagger-ui-dist's own, served by name from a fixed list; nothing is fetched from another
 * site, and the page's policy allows scripts from this server only.
 */
import * as path from "path";
import { Controller, Get, Inject, Param, Res } from "@nestjs/common";
import { PATH_METADATA, METHOD_METADATA } from "@nestjs/common/constants";
import { RequestMethod } from "@nestjs/common";
import { DiscoveryService, MetadataScanner } from "@nestjs/core";
import type { Response } from "express";
import { inputOf } from "./input";
import { openApiDocument, type DocumentedRoute } from "./openapi-document";

/** Found on the first ask, so a server that hides /docs never looks for the package. */
const uiFolder = () => path.dirname(require.resolve("swagger-ui-dist/package.json"));
const ASSETS: Record<string, string> = {
  "swagger-ui.css": "text/css; charset=utf-8",
  "swagger-ui-bundle.js": "application/javascript; charset=utf-8",
  "swagger-ui-standalone-preset.js": "application/javascript; charset=utf-8",
  "favicon-32x32.png": "image/png",
};
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'";
const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Darify API</title>
<link rel="stylesheet" href="/docs/assets/swagger-ui.css">
<link rel="icon" type="image/png" href="/docs/assets/favicon-32x32.png">
</head>
<body>
<div id="swagger-ui"></div>
<script src="/docs/assets/swagger-ui-bundle.js"></script>
<script src="/docs/assets/swagger-ui-standalone-preset.js"></script>
<script src="/docs/start.js"></script>
</body>
</html>
`;
const START = `window.ui = SwaggerUIBundle({
  url: "/docs/openapi.json",
  dom_id: "#swagger-ui",
  presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
  layout: "StandaloneLayout",
  docExpansion: "none",
  withCredentials: true,
});
`;

const asList = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : typeof v === "string" ? [v] : []);
const joined = (...parts: string[]) => "/" + parts.map((p) => p.replace(/^\/+|\/+$/g, "")).filter(Boolean).join("/");

/** Every route of every controller NestJS registered, this one excepted. */
export function documentedRoutes(discovery: DiscoveryService, scanner: MetadataScanner): DocumentedRoute[] {
  const routes: DocumentedRoute[] = [];
  for (const wrapper of discovery.getControllers()) {
    const controller = wrapper.metatype as (new (...args: never[]) => unknown) | undefined;
    if (!controller || controller === ApiDocsController) continue;
    const prefixes = asList(Reflect.getMetadata(PATH_METADATA, controller));
    const proto = controller.prototype as Record<string, object>;
    for (const name of scanner.getAllMethodNames(proto)) {
      const handler = proto[name];
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
      if (method === undefined || method === RequestMethod.ALL) continue;
      for (const prefix of prefixes.length ? prefixes : [""])
        for (const p of asList(Reflect.getMetadata(PATH_METADATA, handler)))
          routes.push({ method: RequestMethod[method].toLowerCase(), path: joined(prefix, p), group: controller.name.replace(/Controller$/, ""), handler: name, input: inputOf(handler) });
    }
  }
  return routes;
}

@Controller("docs")
export class ApiDocsController {
  private document?: string;

  constructor(
    @Inject(DiscoveryService) private readonly discovery: DiscoveryService,
    @Inject(MetadataScanner) private readonly scanner: MetadataScanner,
  ) {}

  @Get()
  page(@Res() res: Response): void {
    res.status(200).set({ "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": POLICY, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" }).send(PAGE);
  }

  @Get("start.js")
  start(@Res() res: Response): void {
    res.status(200).set({ "Content-Type": "application/javascript; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" }).send(START);
  }

  @Get("openapi.json")
  openApi(@Res() res: Response): void {
    this.document ??= JSON.stringify(openApiDocument(documentedRoutes(this.discovery, this.scanner), { title: "Darify API", version: "1" }));
    res.status(200).set({ "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" }).send(this.document);
  }

  @Get("assets/:file")
  asset(@Param("file") file: string, @Res() res: Response): void {
    const type = Object.prototype.hasOwnProperty.call(ASSETS, file) ? ASSETS[file] : undefined;
    if (!type) {
      res.status(404).json({ success: false, error: "Not found" });
      return;
    }
    res.status(200).set({ "Content-Type": type, "X-Content-Type-Options": "nosniff" }).sendFile(file, { root: uiFolder() });
  }
}
