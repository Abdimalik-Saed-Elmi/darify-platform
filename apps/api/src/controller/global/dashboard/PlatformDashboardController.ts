import { Request, Response } from "express";
import { platformDashboard } from "@/services/platform-dashboard.service";

/**
 * GET /api/v1/global/dashboard/platform (item 4; the owner, PLATFORM.md section 6).
 *
 * A new endpoint rather than a change to the existing overview, deliberately: the old one is read by
 * a screen that is still live, and ADR-018 freezes response shapes. This one answers in his order -
 * money, companies, opportunity, health, usage - and has no key at all for the four money figures
 * that have no source yet (his ruling of 05:10).
 */
export const getPlatformDashboard = async (_req: Request, res: Response) => {
  try {
    return res.status(200).json({ success: true, data: await platformDashboard() });
  } catch (error) {
    console.error("getPlatformDashboard", error);
    const message = error instanceof Error ? error.message : "Failed to read the platform dashboard";
    return res.status(500).json({ success: false, error: message });
  }
};
