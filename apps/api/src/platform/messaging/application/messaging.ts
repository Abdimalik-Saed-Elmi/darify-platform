/**
 * THE MESSAGES A COMPANY SENDS, AND THE PLATFORM'S INBOX, ON NESTJS (ADR-060): the port the controllers are given.
 *
 * The Company's handlers are the functions the Express routers called, UNCHANGED and where they were (src/controller/admin/sms, message,
 * communication and chat); the inbox's were inside notificationRoutes.ts and are in ../infrastructure/platform-inbox.ts, unedited.
 * Each reads the request and writes the response itself, so every check runs in the same order with the same answers. The
 * controllers are given them by token and never import infrastructure (ADR-057's layer rule); the guard chains are the
 * composition root's (src/routes/nest/binders/messaging.ts).
 */
export const MESSAGING_HANDLERS = Symbol("MESSAGING_HANDLERS");
export const PLATFORM_INBOX_HANDLERS = Symbol("PLATFORM_INBOX_HANDLERS");

export type MessagingHandler = (req: never, res: never) => Promise<unknown>;

export interface MessagingHandlers {
  postSmsBulk: MessagingHandler;
  listSmsMessages: MessagingHandler;
  listSmsBatches: MessagingHandler;
  getSmsAnalytics: MessagingHandler;
  listSmsRecipients: MessagingHandler;
  listOutboundMessages: MessagingHandler;
  sendOutboundMessageHandler: MessagingHandler;
  getOutboundMessage: MessagingHandler;
  getAdminCommunicationAlerts: MessagingHandler;
  getAdminCommunicationMonitor: MessagingHandler;
  queryAdminChat: MessagingHandler;
}

export interface PlatformInboxHandlers {
  getMessages: MessagingHandler;
  getMessageThread: MessagingHandler;
  sendMessage: MessagingHandler;
  replyToMessage: MessagingHandler;
  markAsRead: MessagingHandler;
}
