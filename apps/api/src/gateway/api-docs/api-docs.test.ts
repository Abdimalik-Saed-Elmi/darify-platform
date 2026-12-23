/**
 * ADR-060: Swagger at /docs is built from the controllers NestJS registered and the zod schemas they name; it is
 * shown outside production, and in production only where API_DOCS=on.
 */
import "reflect-metadata";
import type { AddressInfo } from "net";
import type { IncomingMessage, ServerResponse } from "http";
import { Controller, Get, Module, Post, Put } from "@nestjs/common";
import { DiscoveryService, MetadataScanner, NestFactory } from "@nestjs/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createGateway } from "../create-gateway";
import { registerHandover } from "../handover";
import { ApiDocsModule } from "./api-docs.module";
import { documentedRoutes } from "./api-docs.controller";
import { Input } from "./input";
import { jsonSchemaOf, openApiDocument } from "./openapi-document";
import { apiDocsOn } from "./setting";

const roomSchema = z.object({ name: z.string().min(2), floor: z.coerce.number().int().optional() });
const roomQuery = z.object({ page: z.coerce.number().int().min(1).default(1), search: z.string().optional() });

@Controller()
class RoomsController {
  @Input({ query: roomQuery })
  @Get(["api/v1/admin/rooms", "api/v1/manager/rooms"])
  listRooms() {
    return [];
  }

  @Input({ body: roomSchema })
  @Post("api/v1/admin/rooms")
  createRoom() {
    return {};
  }

  @Put("api/v1/admin/rooms/:roomId/doors/:doorId")
  renameDoor() {
    return {};
  }

  notARoute() {
    return 1;
  }
}

@Module({ controllers: [RoomsController] })
class RoomsModule {}

type Paths = Record<string, Record<string, { tags: string[]; summary: string; parameters?: Array<Record<string, unknown>>; requestBody?: unknown }>>;

describe("the setting", () => {
  it.each([
    [{ NODE_ENV: "production" }, false],
    [{ NODE_ENV: "production", API_DOCS: "on" }, true],
    [{ NODE_ENV: "production", API_DOCS: " ON " }, true],
    [{ NODE_ENV: "development" }, true],
    [{}, true],
    [{ NODE_ENV: "development", API_DOCS: "off" }, false],
    [{ NODE_ENV: "test" }, false],
    [{ NODE_ENV: "test", API_DOCS: "on" }, true],
    [{ NODE_ENV: "production", API_DOCS: "yes" }, false],
  ])("%j -> shown: %s", (env, shown) => {
    expect(apiDocsOn(env)).toBe(shown);
  });
});

describe("the document", () => {
  it("lists every route of every controller, with the zod schema it names as its body or its query", async () => {
    const app = await NestFactory.create({ module: class {}, imports: [RoomsModule, ApiDocsModule] } as never, { logger: false });
    await app.init();
    try {
      const routes = documentedRoutes(app.get(DiscoveryService), app.get(MetadataScanner));
      expect(routes.map((r) => `${r.method} ${r.path}`).sort()).toEqual([
        "get /api/v1/admin/rooms",
        "get /api/v1/manager/rooms",
        "post /api/v1/admin/rooms",
        "put /api/v1/admin/rooms/:roomId/doors/:doorId",
      ]);
      const doc = openApiDocument(routes, { title: "t", version: "1" });
      const paths = doc.paths as Paths;
      expect(Object.keys(paths)).toEqual(["/api/v1/admin/rooms", "/api/v1/admin/rooms/{roomId}/doors/{doorId}", "/api/v1/manager/rooms"]);
      expect(paths["/api/v1/admin/rooms"].post).toMatchObject({
        tags: ["Rooms"],
        summary: "Create room",
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["name"], properties: { name: { type: "string", minLength: 2 } } } } } },
      });
      expect(paths["/api/v1/manager/rooms"].get.parameters).toEqual([
        expect.objectContaining({ name: "page", in: "query", required: false }),
        expect.objectContaining({ name: "search", in: "query", required: false, schema: { type: "string" } }),
      ]);
      expect(paths["/api/v1/admin/rooms/{roomId}/doors/{doorId}"].put.parameters).toEqual([
        { name: "roomId", in: "path", required: true, schema: { type: "string" } },
        { name: "doorId", in: "path", required: true, schema: { type: "string" } },
      ]);
      expect(paths["/api/v1/admin/rooms/{roomId}/doors/{doorId}"].put.requestBody).toBeUndefined();
    } finally {
      await app.close();
    }
  });

  it("leaves open the part of a schema JSON Schema cannot say, and says so when there is no form at all", () => {
    expect(jsonSchemaOf(z.object({ at: z.date(), n: z.string().transform((s) => s.length) }))).toMatchObject({ type: "object", properties: { at: {}, n: { type: "string" } } });
    expect(jsonSchemaOf({} as never)).toEqual({ description: expect.stringMatching(/^This schema has no JSON Schema form/) });
  });
});

describe("GET /docs through the gateway", () => {
  const legacy = Object.assign((_req: IncomingMessage, res: ServerResponse) => {
    res.statusCode = 404;
    res.setHeader("content-type", "application/json");
    res.end('{"from":"the legacy app"}');
  }, {});

  async function serve(env: Record<string, string>) {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    registerHandover(legacy, { modules: [RoomsModule], errorHandler: (_e, _q, _s, next) => next() });
    const gateway = await createGateway(legacy, { logger: false });
    await gateway.listen(0, "127.0.0.1");
    const base = `http://127.0.0.1:${(gateway.getHttpServer().address() as AddressInfo).port}`;
    return { gateway, get: (p: string) => fetch(base + p) };
  }

  afterEach(() => vi.unstubAllEnvs());

  it("production with no setting: /docs is not there, and the request falls through like any unknown path", async () => {
    const { gateway, get } = await serve({ NODE_ENV: "production", API_DOCS: "" });
    try {
      for (const p of ["/docs", "/docs/openapi.json", "/docs/assets/swagger-ui.css"]) {
        const answer = await get(p);
        expect([p, answer.status, await answer.text()]).toEqual([p, 404, '{"from":"the legacy app"}']);
      }
    } finally {
      await gateway.close();
    }
  });

  it("production with API_DOCS=on: the page, its own files only, and the document of the routes served", async () => {
    const { gateway, get } = await serve({ NODE_ENV: "production", API_DOCS: "on" });
    try {
      const page = await get("/docs");
      expect(page.status).toBe(200);
      expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(page.headers.get("content-security-policy")).toContain("script-src 'self'");
      const html = await page.text();
      expect(html).not.toMatch(/https?:\/\//);
      expect(html).not.toMatch(/<script>(?!<)/);
      for (const src of [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1])) {
        const file = await get(src);
        expect([src, file.status]).toEqual([src, 200]);
        expect((await file.arrayBuffer()).byteLength).toBeGreaterThan(50);
      }
      for (const p of ["/docs/assets/package.json", "/docs/assets/..%2Fpackage.json", "/docs/assets/index.html", "/docs/assets/constructor"]) expect([p, (await get(p)).status]).toEqual([p, 404]);

      const doc = (await (await get("/docs/openapi.json")).json()) as { openapi: string; paths: Paths };
      expect(doc.openapi).toBe("3.1.0");
      expect(Object.keys(doc.paths)).toEqual(["/api/v1/admin/rooms", "/api/v1/admin/rooms/{roomId}/doors/{doorId}", "/api/v1/manager/rooms"]);
      expect(JSON.stringify(doc.paths)).not.toContain("/docs");
    } finally {
      await gateway.close();
    }
  });
});
