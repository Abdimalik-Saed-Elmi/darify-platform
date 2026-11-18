import { Router } from "express";
import { createPmReservationForUnit, listPmReservationsForUnit } from "@/controller/admin/lease/ReservationController";
import { issuePmReservationLinkForUnit, listPmReservationLinksForUnit } from "@/controller/admin/lease/ReservationLinkController";

/** /admin/units/:unitId/reservations (brief 14 D), beside /admin/units/:unitId/leases. */
const router = Router({ mergeParams: true });

router.get("/", listPmReservationsForUnit);
router.post("/", createPmReservationForUnit);
// The owner, 18 November 2026, 15:25 section 1: the named reservation link, issued for a Unit. Under
// this mount, so the Property Management write gate that covers a reservation covers the link.
router.get("/links", listPmReservationLinksForUnit);
router.post("/links", issuePmReservationLinkForUnit);

export default router;
