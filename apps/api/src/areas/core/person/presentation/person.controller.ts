import { Controller, Get, Inject, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import logger from "@/utils/logger";
import { personIdSchema, personRecordSchema, personSearchQuerySchema } from "@/validation/admin/person/PersonValidation";
import { RECORD_PERSON, type PersonActor, type RecordPerson } from "../application/record-person";
import { GET_PERSON, SEARCH_PERSONS, type GetPerson, type SearchPersons } from "../application/read-persons";
import { PersonDirectoryRuleError } from "../domain/person";
import { PERSON_BY_ID_ROUTE, PERSON_CREATE_ROUTE, PERSON_LIST_ROUTE } from "./person.routes";
import {
  PERSON_COMPANY_REQUIRED,
  PERSON_ID_NOT_AN_ID,
  PERSON_READ_FAILED,
  PERSON_RECORD_FAILED,
  PERSON_SEARCH_FAILED,
  personFound,
  personRecorded,
  personRefused,
  personRuleRefused,
  personsFound,
  personValidationRefused,
} from "./person.response";

type RequestUser = { id: string; role: string; companyId?: string; name?: string; email?: string };
type GuardedRequest = Request & { user?: RequestUser };

/**
 * THE COMPANY'S PERSONS ON NESTJS (issue #106, P2-08): GET /persons, POST /persons and GET /persons/:personId on
 * the admin mount - what the Express router Person.Routes.ts served through person-directory.controller.ts, now
 * deleted. POST /persons/:personId/owner-login is platform's and stays on that router.
 *
 * In front of each route the composition root (src/routes/nest/ported-routes.ts) runs the legacy chain exactly as
 * Express ran it - helmet, CORS, morgan, the SAME rate limiter instance, the 50 MB body parsers, cookie-parser,
 * sanitizeAll, apiLogger, the upload error middleware, then the admin mount's guards (authenticate,
 * requireWritableCompany, authorize(ADMIN)) - so each handler starts where its Express handler started, on the
 * same request, and answers what it answered:
 *
 *   no Company on the user -> 400 "Company ID required" (the handler's own check, not the kernel's helper)
 *   the request schema     -> 400 { success:false, error: <zod fieldErrors> } (the same zod schema, so the bytes are
 *                             zod's own); a personId that is not an id -> 400 "personId must be an id"
 *   a rule                 -> its status { success:false, code, error } (PERSON_NEEDS_CONTACT 400, PERSON_NOT_FOUND 404)
 *   anything else          -> 500 "Failed <what>", logged as before.
 *
 * The rules themselves are the application services', which check permission (and, for the write, the Company's
 * writability) again for callers that pass no route.
 */
@Controller()
export class PersonController {
  constructor(
    @Inject(SEARCH_PERSONS) private readonly searchPersons: SearchPersons,
    @Inject(GET_PERSON) private readonly getPerson: GetPerson,
    @Inject(RECORD_PERSON) private readonly recordPerson: RecordPerson,
  ) {}

  /** GET /api/v1/admin/persons?q=&kind=&limit= - searchPersonsHandler's answers. */
  @Get(PERSON_LIST_ROUTE)
  async search(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const user = req.user;
      if (!user?.companyId) {
        res.status(400).json(personRefused(PERSON_COMPANY_REQUIRED));
        return;
      }
      const query = personSearchQuerySchema.safeParse(req.query);
      if (!query.success) {
        res.status(400).json(personValidationRefused(query.error.flatten().fieldErrors));
        return;
      }
      const data = await this.searchPersons.execute({ actor: actorOf(user), companyId: user.companyId, q: query.data.q, kind: query.data.kind, limit: query.data.limit });
      res.status(200).json(personsFound(data));
    } catch (err) {
      answer(res, err, PERSON_SEARCH_FAILED);
    }
  }

  /** GET /api/v1/admin/persons/:personId - getPersonHandler's answers. */
  @Get(PERSON_BY_ID_ROUTE)
  async getOne(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const user = req.user;
      if (!user?.companyId) {
        res.status(400).json(personRefused(PERSON_COMPANY_REQUIRED));
        return;
      }
      const personId = personIdSchema.safeParse(req.params.personId);
      if (!personId.success) {
        res.status(400).json(personRefused(PERSON_ID_NOT_AN_ID));
        return;
      }
      const data = await this.getPerson.execute({ actor: actorOf(user), companyId: user.companyId, personId: personId.data });
      res.status(200).json(personFound(data));
    } catch (err) {
      answer(res, err, PERSON_READ_FAILED);
    }
  }

  /** POST /api/v1/admin/persons - recordPersonHandler's answers: an individual or an organisation, with no login. */
  @Post(PERSON_CREATE_ROUTE)
  async record(@Req() req: GuardedRequest, @Res() res: Response): Promise<void> {
    try {
      const user = req.user;
      if (!user?.companyId) {
        res.status(400).json(personRefused(PERSON_COMPANY_REQUIRED));
        return;
      }
      const body = personRecordSchema.safeParse(req.body);
      if (!body.success) {
        res.status(400).json(personValidationRefused(body.error.flatten().fieldErrors));
        return;
      }
      const { kind, ...identity } = body.data;
      const out = await this.recordPerson.execute({
        actor: actorOf(user),
        companyId: user.companyId,
        kind,
        identity: { ...identity, email: identity.email || null },
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
      });
      res.status(201).json(personRecorded(out.person, out.possibleDuplicates));
    } catch (err) {
      answer(res, err, PERSON_RECORD_FAILED);
    }
  }
}

/** The acting user as authenticate left them on the request. */
function actorOf(user: RequestUser): PersonActor {
  return { userId: user.id, role: user.role, companyId: user.companyId ?? null, name: user.name, email: user.email };
}

/**
 * A rule's refusal in the Express handlers' shape ({ success, code, error }), or the 500 that hides everything
 * else. COMPANY_READ_ONLY cannot reach here on the HTTP path (requireWritableCompany refuses first); it is answered
 * in that guard's shape, with its reason.
 */
function answer(res: Response, err: unknown, what: string): void {
  if (err instanceof PersonDirectoryRuleError) {
    if (err.code === "COMPANY_READ_ONLY") {
      res.status(err.statusCode).json({ success: false, error: err.message, code: err.code, ...(err.reason ? { reason: err.reason } : {}) });
      return;
    }
    res.status(err.statusCode).json(personRuleRefused(err.code, err.message));
    return;
  }
  logger.error(`Error ${what}:`, err);
  res.status(500).json(personRefused(`Failed ${what}`));
}
