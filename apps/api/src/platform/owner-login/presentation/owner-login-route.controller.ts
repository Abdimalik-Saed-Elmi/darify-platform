import { Controller, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { Input } from "@/gateway/api-docs/input";
import { giveOwnerLoginSchema } from "../owner-login.validation";
import { OWNER_LOGIN_HANDLERS, type OwnerLoginHandlers } from "../application/owner-login";
import { PERSON_OWNER_LOGIN_ROUTE } from "./owner-login.routes";

/** "GIVE THIS PERSON AN OWNER LOGIN" ON NESTJS (ADR-060): POST /admin/persons/:personId/owner-login. */
@Controller()
export class OwnerLoginRouteController {
  constructor(@Inject(OWNER_LOGIN_HANDLERS) private readonly handlers: OwnerLoginHandlers) {}

  @Input({ body: giveOwnerLoginSchema })
  @Post(PERSON_OWNER_LOGIN_ROUTE)
  give(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handlers.giveOwnerLoginHandler(req as never, res as never);
  }
}
