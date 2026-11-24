import { Router } from "express";
import { convertPmReservation, forfeitPmReservation, getPmReservation, listPmReservations, refundPmReservation } from "@/controller/admin/lease/ReservationController";
import { revokePmReservationLink } from "@/controller/admin/lease/ReservationLinkController";

/** /admin/reservations (brief 14 D). PM has no module switch (ADR-027); the admin router's chain applies. */
const router = Router({ mergeParams: true });

// The owner, 18 November 2026, 15:25 section 1: withdraw a named reservation link. Before the
// `/:reservationId` routes, so "links" is never read as a reservation id.
router.post("/links/:linkId/revoke", revokePmReservationLink);

router.get("/", listPmReservations);
router.get("/:reservationId", getPmReservation);
router.post("/:reservationId/refund", refundPmReservation);
// brief 15 C (R10-R4 to R6)
router.post("/:reservationId/convert", convertPmReservation);
router.post("/:reservationId/forfeit", forfeitPmReservation);

export default router;
