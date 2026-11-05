import { Router } from "express";
import {
  getAdminCommunicationAlerts,
  getAdminCommunicationMonitor,
} from "@/controller/admin/communication/AdminCommunicationController";

const router = Router();

router.get("/alerts", getAdminCommunicationAlerts);
router.get("/monitor", getAdminCommunicationMonitor);

export default router;
