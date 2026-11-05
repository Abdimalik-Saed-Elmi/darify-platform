import { Router } from "express";
import { Request, Response } from "express";
import { authenticate } from "@/middlewares/auth";
import { checkRole } from "@/middlewares/roles";

const getMessages = async (_req: Request, res: Response) => {
  return res.status(200).json({ success: true, data: [] });
};

const getMessageThread = async (_req: Request, res: Response) => {
  return res.status(200).json({ success: true, data: [] });
};

const sendMessage = async (_req: Request, res: Response) => {
  return res.status(501).json({ success: false, error: "Messaging is not enabled" });
};

const replyToMessage = async (_req: Request, res: Response) => {
  return res.status(501).json({ success: false, error: "Messaging is not enabled" });
};

const markAsRead = async (_req: Request, res: Response) => {
  return res.status(200).json({ success: true });
};

const router = Router();

// Apply authentication middleware
router.use(authenticate);
// Only global admins can access
router.use(checkRole(["GLOBAL_ADMIN"]));

// Get inbox messages
router.get("/messages", getMessages);

// Get message thread with all messages
router.get("/messages/:threadId", getMessageThread);

// Send new message (creates thread)
router.post("/messages", sendMessage);

// Reply to thread
router.post("/messages/:threadId/reply", replyToMessage);

// Mark thread as read
router.patch("/messages/:threadId/read", markAsRead);


export default router;

