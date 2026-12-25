import type { IncomingMessage, ServerResponse } from "http";
import express from "express";
import fileUploadErrorHandler from "@/middlewares/fileUploadErrorHandler";
import { handBackAsNodeMadeIt } from "@/gateway/hand-back";

export type NodeMiddleware = (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void;

/** One route NestJS serves, as the consumer binds it. */
export type BoundRoute = { path: string; method: number };

/**
 * THE COMPOSITION ROOT OF THE ROUTES NESTJS SERVES (issue #103).
 *
 * A route that leaves Express must be answered exactly as Express answered it - including every refusal
 * the chain in front of its handler makes (helmet's headers, CORS on a real request and a preflight, the
 * rate limiter's headers and 429, the body parsers' and CORS's errors, authenticate's 401s, the writable-
 * company, role and manager-scope 403/404s). So nothing in that chain is re-implemented: each ported path
 * runs THE SAME middleware instances the legacy app runs (`front`, built once by
 * src/platform/request-front.ts, in its order - one rate limiter, one window, counting legacy and Nest requests together), then the
 * upload error middleware the legacy app has after them, then the mount's own guards, in the order
 * its Express router applied them (they are written out in src/routes/nest/ported-routes.ts; the routers are gone, ADR-060).
 *
 * They run inside a small Express 4 app with the legacy app's one setting that changes an answer (trust
 * proxy 1, which decides req.ip for the limiter and the audit row), after handBackAsNodeMadeIt, so they
 * see Express 4's request and response exactly as in the legacy app, and the Nest handler that follows
 * answers through Express 4's res.json - the same bytes, ETag included. A guard that answers ends the
 * request there, as it did; one that calls next(err) reaches the gateway's LegacyErrorFilter, which is the
 * legacy global error handler.
 */
export function legacyChain(front: readonly express.RequestHandler[], guards: readonly express.RequestHandler[]): NodeMiddleware {
  const chain = express();
  chain.set("trust proxy", 1);
  for (const mw of front) chain.use(mw);
  chain.use(fileUploadErrorHandler);
  for (const g of guards) chain.use(g);
  return (req, res, next) => {
    handBackAsNodeMadeIt(req, res);
    chain(req as express.Request, res as express.Response, (err?: unknown) => (err ? next(err) : next()));
  };
}
