import type { Request, Response } from "express";
import type { PortalContext, PortalProvidersPort } from "../application/portal-settings";
import { requestedProvider, type ProviderIntegration } from "../domain/portal-settings";

export const NO_REVERT = "This service manages its own integrations and cannot revert to property company defaults";

/** The signed-in user's id. The mount's chain has authenticated the request, so there is one. */
export const callerId = (req: Request): string => (req as Request & { user?: { id: string } }).user!.id;

/** The provider the request is for, or null with the 403 already answered (utility.helpers.ts resolveUtilityContext). */
export async function portalContextOrRespond(providers: PortalProvidersPort, req: Request, res: Response): Promise<PortalContext | null> {
  const found = await providers.context(callerId(req), requestedProvider(req.headers, req.query));
  if (found.ok) return found.ctx;
  res.status(403).json({ success: false, error: found.error });
  return null;
}

/** That provider as its integration settings see it, or null with the 403 or the 404 already answered. */
export async function integrationOrRespond(providers: PortalProvidersPort, req: Request, res: Response): Promise<ProviderIntegration | null> {
  const ctx = await portalContextOrRespond(providers, req, res);
  if (!ctx) return null;
  const integration = await providers.integration(ctx.utilityCompanyId);
  if (!integration) res.status(404).json({ success: false, error: "Service provider not found" });
  return integration;
}
