import { Router } from "express";
import {
  getOutboundMessage,
  listOutboundMessages,
  sendOutboundMessageHandler,
} from "@/controller/admin/message/OutboundMessageController";

const router = Router();

router.get("/", listOutboundMessages);
router.post("/", sendOutboundMessageHandler);
router.get("/:id", getOutboundMessage);

export default router;
