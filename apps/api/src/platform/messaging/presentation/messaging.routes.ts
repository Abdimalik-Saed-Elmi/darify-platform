/** The paths NestJS serves for messages, written ONCE (ADR-060): the controllers register them and src/routes/nest/binders/messaging.ts guards them. */
export const SMS_BULK_ROUTE = "api/v1/admin/sms/bulk";
export const SMS_MESSAGES_ROUTES = { admin: "api/v1/admin/sms/messages", manager: "api/v1/manager/sms/messages" } as const;
export const SMS_BATCHES_ROUTES = { admin: "api/v1/admin/sms/batches", manager: "api/v1/manager/sms/batches" } as const;
export const SMS_ANALYTICS_ROUTES = { admin: "api/v1/admin/sms/analytics", manager: "api/v1/manager/sms/analytics" } as const;
export const SMS_RECIPIENTS_ROUTES = { admin: "api/v1/admin/sms/recipients", manager: "api/v1/manager/sms/recipients" } as const;
export const OUTBOUND_MESSAGES_ROUTE = "api/v1/admin/messages";
export const OUTBOUND_MESSAGE_BY_ID_ROUTE = "api/v1/admin/messages/:id";
export const COMMUNICATION_ALERTS_ROUTE = "api/v1/admin/communication/alerts";
export const COMMUNICATION_MONITOR_ROUTE = "api/v1/admin/communication/monitor";
export const CHAT_QUERY_ROUTE = "api/v1/admin/chat/query";

export const INBOX_ROUTE = "api/v1/global/notifications/messages";
export const INBOX_THREAD_ROUTE = "api/v1/global/notifications/messages/:threadId";
export const INBOX_REPLY_ROUTE = "api/v1/global/notifications/messages/:threadId/reply";
export const INBOX_READ_ROUTE = "api/v1/global/notifications/messages/:threadId/read";
