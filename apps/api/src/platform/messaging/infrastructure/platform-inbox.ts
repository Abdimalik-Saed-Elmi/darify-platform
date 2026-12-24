import type { Request, Response } from "express";

/** The handlers of the platform's inbox, as notificationRoutes.ts held them. Messaging is not enabled. */
export const getMessages = async (_req: Request, res: Response) => {
  return res.status(200).json({ success: true, data: [] });
};

export const getMessageThread = async (_req: Request, res: Response) => {
  return res.status(200).json({ success: true, data: [] });
};

export const sendMessage = async (_req: Request, res: Response) => {
  return res.status(501).json({ success: false, error: "Messaging is not enabled" });
};

export const replyToMessage = async (_req: Request, res: Response) => {
  return res.status(501).json({ success: false, error: "Messaging is not enabled" });
};

export const markAsRead = async (_req: Request, res: Response) => {
  return res.status(200).json({ success: true });
};
