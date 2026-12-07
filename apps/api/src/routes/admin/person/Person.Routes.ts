import { Router } from "express";
import { giveOwnerLoginHandler } from "@/areas/platform/owner-login/owner-login.controller";

/**
 * Brief 15 B (round 10 R10-B slice 1): the Company's Persons, under /admin/persons (authenticate,
 * writable Company, ADMIN). Composition root: core's Person directory and platform's owner login
 * meet here. No Module switch: Persons are core and an owner login is pm's, which is not switched
 * (ADR-027). The services check the caller again.
 *
 * #106 (P2-08): GET /persons, POST /persons and GET /persons/:personId are served by NestJS
 * (src/areas/core/person, bound in src/routes/nest/ported-routes.ts); their registrations are deleted
 * here. The owner login is platform's and stays on Express until its own group moves.
 */
const router = Router();

router.post("/:personId/owner-login", giveOwnerLoginHandler);

export default router;
