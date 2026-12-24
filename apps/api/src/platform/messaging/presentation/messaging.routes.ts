/** The paths NestJS serves for messages, written ONCE (ADR-060): the controllers register them and src/routes/nest/binders/messaging.ts guards them. */
export const SMS_BULK_ROUTE = "api/v1/admin/sms/bulk";
export const SMS_MESSAGES_ROUTE = "api/v1/admin/sms/messages";
export const SMS_BATCHES_ROUTE = "api/v1/admin/sms/batches";
export const SMS_ANALYTICS_ROUTE = "api/v1/admin/sms/analytics";
export const SMS_RECIPIENTS_ROUTE = "api/v1/admin/sms/recipients";
export const OUTBOUND_MESSAGES_ROUTE = "api/v1/admin/messages";
export const OUTBOUND_MESSAGE_BY_ID_ROUTE = "api/v1/admin/messages/:id";
export const COMMUNICATION_ALERTS_ROUTE = "api/v1/admin/communication/alerts";
export const COMMUNICATION_MONITOR_ROUTE = "api/v1/admin/communication/monitor";
export const CHAT_QUERY_ROUTE = "api/v1/admin/chat/query";

export const INBOX_ROUTE = "api/v1/global/notifications/messages";
export const INBOX_THREAD_ROUTE = "api/v1/global/notifications/messages/:threadId";
export const INBOX_REPLY_ROUTE = "api/v1/global/notifications/messages/:threadId/reply";
export const INBOX_READ_ROUTE = "api/v1/global/notifications/messages/:threadId/read";
