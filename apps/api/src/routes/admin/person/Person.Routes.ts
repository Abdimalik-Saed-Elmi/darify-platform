import { Router } from "express";
import { getPersonHandler, recordPersonHandler, searchPersonsHandler } from "@/areas/core/person-directory.controller";
import { giveOwnerLoginHandler } from "@/areas/platform/owner-login/owner-login.controller";

/**
 * Brief 15 B (round 10 R10-B slice 1): the Company's Persons, under /admin/persons (authenticate,
 * writable Company, ADMIN). Composition root: core's Person directory and platform's owner login
 * meet here. No Module switch: Persons are core and an owner login is pm's, which is not switched
 * (ADR-027). The services check the caller again.
 */
const router = Router();

router.get("/", searchPersonsHandler);
router.post("/", recordPersonHandler);
router.get("/:personId", getPersonHandler);
router.post("/:personId/owner-login", giveOwnerLoginHandler);

export default router;
