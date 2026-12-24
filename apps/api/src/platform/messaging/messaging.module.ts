import { Module, type DynamicModule } from "@nestjs/common";
import { queryAdminChat } from "@/controller/admin/chat/Chat.Controller";
import { getAdminCommunicationAlerts, getAdminCommunicationMonitor } from "@/controller/admin/communication/AdminCommunicationController";
import { getOutboundMessage, listOutboundMessages, sendOutboundMessageHandler } from "@/controller/admin/message/OutboundMessageController";
import { getSmsAnalytics, listSmsBatches, listSmsMessages, listSmsRecipients, postSmsBulk } from "@/controller/admin/sms/SmsAdminController";
import { MESSAGING_HANDLERS, PLATFORM_INBOX_HANDLERS, type MessagingHandlers, type PlatformInboxHandlers } from "./application/messaging";
import { getMessages, getMessageThread, markAsRead, replyToMessage, sendMessage } from "./infrastructure/platform-inbox";
import { MessagingController } from "./presentation/messaging.controller";
import { PlatformInboxController } from "./presentation/platform-inbox.controller";

/** The handlers, bound to the ports by token. */
export const messagingHandlers: MessagingHandlers = {
  postSmsBulk,
  listSmsMessages,
  listSmsBatches,
  getSmsAnalytics,
  listSmsRecipients,
  listOutboundMessages,
  sendOutboundMessageHandler,
  getOutboundMessage,
  getAdminCommunicationAlerts,
  getAdminCommunicationMonitor,
  queryAdminChat,
} as unknown as MessagingHandlers;
export const platformInboxHandlers: PlatformInboxHandlers = { getMessages, getMessageThread, sendMessage, replyToMessage, markAsRead } as unknown as PlatformInboxHandlers;

/** PLATFORM'S MESSAGES MODULE (ADR-060). It registers the routes and nothing in front of them: the guard chains are the composition root's. */
@Module({})
export class MessagingModule {
  static register(): DynamicModule {
    return {
      module: MessagingModule,
      controllers: [MessagingController, PlatformInboxController],
      providers: [
        { provide: MESSAGING_HANDLERS, useValue: messagingHandlers },
        { provide: PLATFORM_INBOX_HANDLERS, useValue: platformInboxHandlers },
      ],
    };
  }
}
