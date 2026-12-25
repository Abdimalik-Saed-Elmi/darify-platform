import type { IncomingMessage, ServerResponse } from "http";

type NodeMiddleware = (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void;

/**
 * A MALFORMED PERCENT-ESCAPE WHERE A :param STANDS, ON A ROUTE NESTJS NOW SERVES (issue #107; #104 found it
 * for /facilities/:facilityId). PURE, apart from running the chain it is given.
 *
 * In the Express app that served these routes before, helmet, CORS and the rate limiter ran at app level and the mount's guards at mount level,
 * BEFORE the router's `/:id/...` layer failed to decode the segment (Express 4 decode_param: URIError "Failed
 * to decode param '<raw>'", status 400 - for every method, because Express 4 matches a route layer's path
 * before its method) and the global handler answered 500. Express 5 fails the same decode when it MATCHES the
 * route's first layer - before any chain bound to it runs - so the 500 would lose helmet's headers, a request
 * without a token would answer 500 where it answered 401, and the request would lose its rate-limiter count.
 *
 * So this step, bound path-less on the gateway ahead of every layer Nest binds, does nothing at all unless the
 * request's path has a template's shape (Express 4's matching: case-insensitive, one optional trailing slash)
 * and one of its :params does not decode. Then it runs the mount's chain - which may answer, as the guards
 * did - and hands on Express 4's own error, which LegacyErrorFilter answers as the legacy global handler did.
 */
export function undecodableParamOf(chain: NodeMiddleware, templates: readonly string[]): NodeMiddleware {
  const shapes = templates.map((t) => {
    const parts = t.replace(/^\/+/, "").split("/");
    const params: number[] = [];
    const source = parts
      .map((p, i) => {
        if (p.startsWith(":")) {
          params.push(i);
          return "([^/]+)";
        }
        return p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      })
      .join("/");
    return { re: new RegExp(`^/${source}/?$`, "i"), count: params.length };
  });
  return (req, res, next) => {
    const pathname = ((req as { originalUrl?: string }).originalUrl ?? req.url ?? "").split("?")[0];
    for (const shape of shapes) {
      const m = shape.re.exec(pathname);
      if (!m) continue;
      for (const raw of m.slice(1, 1 + shape.count)) {
        try {
          decodeURIComponent(raw);
        } catch {
          return chain(req, res, (err) => {
            if (err) return next(err);
            next(Object.assign(new URIError(`Failed to decode param '${raw}'`), { status: 400, statusCode: 400 }));
          });
        }
      }
      return next();
    }
    return next();
  };
}
