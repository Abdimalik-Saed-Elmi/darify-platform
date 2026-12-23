/**
 * THE OPENAPI DOCUMENT OF THE ROUTES NESTJS SERVES, BUILT FROM THE CONTROLLERS AND THEIR ZOD SCHEMAS.
 *
 * Nothing is written twice: the paths and methods are read off the controllers NestJS registered, and the shape of
 * a body or a query is the JSON Schema of the zod schema the route names with @Input (./input.ts). A route still on
 * Express is not listed; it joins the document the day it moves.
 */
import { z } from "zod";
import type { RouteInput } from "./input";

export interface DocumentedRoute {
  /** "get", "post", ... */
  method: string;
  /** As NestJS holds it: "/api/v1/admin/inventory/items/:itemId". */
  path: string;
  /** The controller's name without "Controller": the group it is listed under. */
  group: string;
  /** The controller method's name. */
  handler: string;
  input?: RouteInput;
}

type Json = Record<string, unknown>;

/** A zod schema as JSON Schema: the shape a caller sends. A part JSON Schema cannot say is left open, never guessed. */
export function jsonSchemaOf(schema: z.ZodType): Json {
  try {
    const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Json;
    return rest;
  } catch (error) {
    return { description: `This schema has no JSON Schema form (${error instanceof Error ? error.message : String(error)}).` };
  }
}

const words = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, (_m, a: string, b: string) => `${a} ${b.toLowerCase()}`).replace(/^./, (c) => c.toUpperCase());

function parametersOf(route: DocumentedRoute): Json[] {
  const inPath = [...route.path.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } }));
  if (!route.input?.query) return inPath;
  const query = jsonSchemaOf(route.input.query);
  const required = new Set(Array.isArray(query.required) ? (query.required as string[]) : []);
  const inQuery = Object.entries((query.properties ?? {}) as Record<string, Json>).map(([name, schema]) => ({ name, in: "query", required: required.has(name), schema }));
  return [...inPath, ...inQuery];
}

export function openApiDocument(routes: DocumentedRoute[], info: { title: string; version: string }): Json {
  const paths: Record<string, Json> = {};
  const sorted = [...routes].sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  for (const route of sorted) {
    const path = route.path.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
    const parameters = parametersOf(route);
    const operation: Json = {
      tags: [route.group],
      summary: route.input?.summary ?? words(route.handler),
      operationId: `${route.method}:${route.path}`,
      ...(parameters.length ? { parameters } : {}),
      ...(route.input?.body ? { requestBody: { required: true, content: { "application/json": { schema: jsonSchemaOf(route.input.body) } } } } : {}),
      responses: { default: { description: "The answer this route gives today. Answers are not described here yet." } },
    };
    (paths[path] ??= {})[route.method] = operation;
  }
  return {
    openapi: "3.1.0",
    info: { ...info, description: "The routes NestJS serves. A body or a query shown here is the zod schema the route itself runs." },
    tags: [...new Set(sorted.map((r) => r.group))].sort().map((name) => ({ name })),
    components: { securitySchemes: { signedIn: { type: "apiKey", in: "cookie", name: "auth_token", description: "The cookie a sign-in sets." } } },
    security: [{ signedIn: [] }],
    paths,
  };
}
