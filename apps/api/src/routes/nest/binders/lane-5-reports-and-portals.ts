import { reportsBinder } from "./reports";
import { tenantPortalBinder } from "./tenant-portal";
import { ownerPortalBinder } from "./owner-portal";
import { hormuudWebhookBinder } from "./hormuud-webhook";
import { messagingBinder } from "./messaging";
import type { AreaBinder } from "./index";

/**
 * LANE 5 OF THE STACK CHANGE (ADR-060). The lane's worker appends each module's binder here, in merge order, and never
 * edits ./index.ts. Never insert, never reorder.
 */
export const LANE_5_BINDERS: readonly AreaBinder[] = [
  reportsBinder,
  tenantPortalBinder,
  ownerPortalBinder,
  messagingBinder,
  hormuudWebhookBinder,
];
