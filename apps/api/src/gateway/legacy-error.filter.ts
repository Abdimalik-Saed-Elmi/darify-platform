import type { IncomingMessage, ServerResponse } from "http";
import express from "express";
import { Catch, Inject, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import { handBackAsNodeMadeIt } from "./hand-back";

export const LEGACY_ERROR_HANDLER = Symbol("LEGACY_ERROR_HANDLER");

/**
 * EVERY ERROR A NEST ROUTE OR ITS MIDDLEWARE LETS ESCAPE IS ANSWERED BY THE GLOBAL ERROR HANDLER
 * (./error-handler.ts; issue #103, entry condition 2).
 *
 * In the Express app the API began as, anything passed to next(err) past the upload error middleware - a thrown handler, a
 * guard's error, a malformed percent-escape in a path parameter (Express 4's decode_param 400) - ended in
 * its global handler: 500 { error: "Something went wrong!", message }, with the CORS headers for an
 * allowed Origin. Nest's own exception layer would answer { statusCode, message } instead. So this filter
 * catches everything (`@Catch()` with no type: an HttpException too, since that app had none and
 * answered every error the same way) and runs its handler on the request, through a one-shot
 * Express 4 app so the handler sees Express 4's request and response, as it always did.
 *
 * A response already started cannot be answered again; the handler would throw on its
 * header write, and the socket would be left to the client. Here the error is left alone.
 */
@Catch()
export class LegacyErrorFilter implements ExceptionFilter {
  constructor(@Inject(LEGACY_ERROR_HANDLER) private readonly handler: express.ErrorRequestHandler) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<IncomingMessage>();
    const res = http.getResponse<ServerResponse>();
    if (res.headersSent) return;
    handBackAsNodeMadeIt(req, res);
    const once = express();
    once.set("trust proxy", 1);
    // #104: the API never sends X-Powered-By - helmet, first in the request front, removes the header Express 4's
    // init sets - and this one-shot app's own init would set it again on a response helmet has already passed.
    once.disable("x-powered-by");
    once.use((_req: express.Request, _res: express.Response, next: express.NextFunction) => next(exception));
    once.use(this.handler);
    once(req as express.Request, res as express.Response);
  }
}
