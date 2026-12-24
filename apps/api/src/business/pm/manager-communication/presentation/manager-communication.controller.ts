import { Controller, Get, Inject, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { MANAGER_COMMUNICATION_HANDLER, type ManagerCommunicationHandler } from "../application/manager-communication";
import { MANAGER_COMMUNICATION_ROUTE } from "./manager-communication.routes";

/** THE MANAGER'S COMMUNICATION SNAPSHOT (ADR-060): the SMS of his Buildings, or of the one the query names. */
@Controller()
export class ManagerCommunicationController {
  constructor(@Inject(MANAGER_COMMUNICATION_HANDLER) private readonly handler: ManagerCommunicationHandler) {}

  /** GET /manager/communication (getManagerCommunication). */
  @Get(MANAGER_COMMUNICATION_ROUTE)
  get(@Req() req: Request, @Res() res: Response): Promise<unknown> {
    return this.handler(req as never, res as never);
  }
}
