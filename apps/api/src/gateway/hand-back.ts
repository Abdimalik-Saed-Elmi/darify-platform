import { IncomingMessage, ServerResponse } from "http";

/**
 * The own properties Express 5's `app.handle` and router put on a request and response before any
 * middleware runs (express 5 application.js `handle`, router 2 `handle`/`trim_prefix`), and that Node's
 * http server never sets.
 */
const EXPRESS5_REQUEST_PROPS = ["res", "next", "baseUrl", "originalUrl", "params", "route", "_parsedUrl", "_parsedOriginalUrl"] as const;
// `_parsedUrl` / `_parsedOriginalUrl`: parseurl's cache, set by router 2 when a route layer matches (#103,
// hand-back.test.ts found it with Reflect.ownKeys). parseurl re-validates it against req.url, so leaving it
// changed no answer; it goes anyway, so the legacy side sees exactly what Node made.
const EXPRESS5_RESPONSE_PROPS = ["req", "locals"] as const;
/**
 * Router 2's own symbol (router/lib/symbols.js `matchedRoute`, `Symbol('router.tracing.matchedRoute')`),
 * set on the request when a route layer matches. It is a plain Symbol(), not Symbol.for(), so it is found
 * by its description. Entry condition 3 of #103 (Fable review of PR #113): a string-keyed probe never saw it.
 */
const EXPRESS5_REQUEST_SYMBOL_DESCRIPTIONS = new Set(["router.tracing.matchedRoute"]);

/**
 * Give the legacy app the request and response exactly as `http.createServer` hands them over.
 *
 * Measured, not assumed (P2-03, gateway-fall-through.test.ts): Nest 11's outer Express 5 app has already
 * set the request's prototype to EXPRESS 5's request, whose `query` is a getter. The legacy Express 4
 * app runs its `query` middleware BEFORE its own `expressInit` (express 4 application.js `lazyrouter`),
 * and that middleware only parses when `!req.query` - so it read Express 5's getter, skipped, and then
 * expressInit swapped the prototype to Express 4's, leaving `req.query` UNDEFINED in every handler.
 * Every list read with a query string answered 400 through the gateway and 200 without it.
 *
 * So the prototypes go back to Node's own, and the properties Express 5 added - string-keyed and
 * symbol-keyed - are removed, before the legacy app (or a ported route's legacy chain, #103) sees either
 * object: from the legacy app's side the gateway is then not there at all.
 */
export function handBackAsNodeMadeIt(req: IncomingMessage, res: ServerResponse): void {
  Object.setPrototypeOf(req, IncomingMessage.prototype);
  Object.setPrototypeOf(res, ServerResponse.prototype);
  const rq = req as unknown as Record<string | symbol, unknown>;
  const rs = res as unknown as Record<string, unknown>;
  for (const k of EXPRESS5_REQUEST_PROPS) delete rq[k];
  for (const k of EXPRESS5_RESPONSE_PROPS) delete rs[k];
  for (const s of Object.getOwnPropertySymbols(req)) {
    if (s.description && EXPRESS5_REQUEST_SYMBOL_DESCRIPTIONS.has(s.description)) delete rq[s];
  }
}
