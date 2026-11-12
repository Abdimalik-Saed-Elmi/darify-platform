import { Router } from "express";
import { createPmReservationForUnit, listPmReservationsForUnit } from "@/controller/admin/lease/ReservationController";

/** /admin/units/:unitId/reservations (brief 14 D), beside /admin/units/:unitId/leases. */
const router = Router({ mergeParams: true });

router.get("/", listPmReservationsForUnit);
router.post("/", createPmReservationForUnit);

export default router;
