/*
 * THE HARNESS LANE `m2-messaging-webhooks` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import type { Express } from "express";

/**
 * ADR-060: served by NestJS - the reads of the three public webhooks (src/routes/nest/binders/waafipay-webhooks.ts, hormuud-webhook.ts), the
 * list of automation jobs (src/platform/automation), and the messages (src/routes/nest/binders/messaging.ts).
 * serve-aggregate.ts serves them through the production composition root and adds these claims to the route table.
 */
export const ported = [
  "GET /api/v1/webhooks/waafipay/callback",
  "GET /api/v1/webhooks/waafipay/platform",
  "GET /api/v1/webhooks/hormuud/dlr",
  "GET /api/v1/admin/automation/jobs",
  "GET /api/v1/admin/sms/messages",
  "GET /api/v1/admin/sms/batches",
  "GET /api/v1/admin/sms/analytics",
  "GET /api/v1/admin/sms/recipients",
  "GET /api/v1/admin/messages",
  "GET /api/v1/admin/messages/:id",
  "GET /api/v1/admin/communication/alerts",
  "GET /api/v1/admin/communication/monitor",
  "GET /api/v1/manager/communication",
  "GET /api/v1/manager/sms/messages",
  "GET /api/v1/manager/sms/batches",
  "GET /api/v1/manager/sms/analytics",
  "GET /api/v1/manager/sms/recipients",
  "GET /api/v1/global/notifications/messages",
  "GET /api/v1/global/notifications/messages/:threadId",
] as const;

export function mount(_app: Express): void {
  /*
   * M2 lane `m2-messaging-webhooks` (ticket 50): the 19 read routes of admin/sms, manager/sms, admin/communication,
   * manager/communication, admin/messages, global/notifications, admin/automation and the three public webhooks. NestJS
   * serves every one of them; see `ported`.
   */
  return;
}
