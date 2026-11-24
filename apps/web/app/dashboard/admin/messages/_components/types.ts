export type OutboundChannel = "EMAIL" | "SMS" | "WHATSAPP";
export type OutboundStatus = "PENDING" | "SENT" | "FAILED";

export type OutboundMessageRow = {
  id: string;
  channel: OutboundChannel;
  to: string;
  subject: string | null;
  body: string;
  status: OutboundStatus;
  error: string | null;
  relatedType: string | null;
  relatedId: string | null;
  providerMessageId: string | null;
  sentById: string | null;
  sentBy: { id: string; name: string; email: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type TenantOption = {
  id: string;
  displayName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  user: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
  } | null;
};

export const CHANNEL_LABELS: Record<OutboundChannel, string> = {
  EMAIL: "Email",
  SMS: "SMS",
  WHATSAPP: "WhatsApp",
};

export const STATUS_LABELS: Record<OutboundStatus, string> = {
  PENDING: "Pending",
  SENT: "Sent",
  FAILED: "Failed",
};
