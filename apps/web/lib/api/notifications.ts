import { apiFetch, ApiResponse } from "@/lib/api";

export interface MessageThread {
  id: string;
  subject: string;
  type: "NORMAL" | "REMINDER" | "ALERT";
  isRead: boolean;
  senderCompany: {
    id: string;
    name: string;
    type: string;
  };
  recipientCompany?: {
    id: string;
    name: string;
    type: string;
  };
  isSent?: boolean;
  isReceived?: boolean;
  canReply?: boolean;
  isBroadcast?: boolean;
  broadcastRecipientType?: string; // Company type for broadcast messages (e.g., "AGENCY", "AIRLINE")
  latestMessage?: Message;
  messages?: Message[];
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  content: string;
  createdAt: string;
  senderUser: {
    id: string;
    name: string;
    email: string;
  };
  senderCompany: {
    id: string;
    name: string;
  };
}

export interface SendMessageRequest {
  recipientCompanyCode?: string;
  recipientCompanyType?: "AIRLINE" | "AGENCY" | "GOVERNMENT" | "SATTA";
  sendToAll?: boolean;
  subject: string;
  content: string;
  type: "NORMAL" | "REMINDER" | "ALERT";
}

export interface ReplyMessageRequest {
  content: string;
}

// Helper to get base path based on user type
function getBasePath(userType: "agency" | "global" | "satta" | "airline" | "government" = "agency"): string {
  const paths = {
    agency: "/api/v1/agency/admin/notifications",
    global: "/api/v1/global/notifications",
    satta: "/api/v1/satta/admin/notifications",
    airline: "/api/v1/airline/admin/notifications",
    government: "/api/v1/gov/admin/notifications",
  };
  return paths[userType];
}

/**
 * Get inbox messages (threads)
 */
export async function getMessages(
  params?: {
    type?: string;
    read?: string;
    page?: number;
    limit?: number;
  },
  userType: "agency" | "global" | "satta" | "airline" | "government" = "agency"
): Promise<ApiResponse<MessageThread[]>> {
  const queryParams = new URLSearchParams();
  if (params?.type) queryParams.append("type", params.type);
  if (params?.read) queryParams.append("read", params.read);
  if (params?.page) queryParams.append("page", params.page.toString());
  if (params?.limit) queryParams.append("limit", params.limit.toString());

  const queryString = queryParams.toString();
  const basePath = getBasePath(userType);
  return apiFetch<MessageThread[]>(
    `${basePath}/messages${queryString ? `?${queryString}` : ""}`
  );
}

/**
 * Get message thread with all messages
 */
export async function getMessageThread(
  threadId: string,
  userType: "agency" | "global" | "satta" | "airline" | "government" = "agency"
): Promise<ApiResponse<MessageThread>> {
  const basePath = getBasePath(userType);
  return apiFetch<MessageThread>(`${basePath}/messages/${threadId}`);
}

/**
 * Send a new message (creates thread)
 */
export async function sendMessage(
  data: SendMessageRequest,
  userType: "agency" | "global" | "satta" | "airline" | "government" = "agency"
): Promise<ApiResponse<MessageThread>> {
  const basePath = getBasePath(userType);
  return apiFetch<MessageThread>(`${basePath}/messages`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

/**
 * Reply to a message thread
 */
export async function replyToMessage(
  threadId: string,
  data: ReplyMessageRequest,
  userType: "agency" | "global" | "satta" | "airline" | "government" = "agency"
): Promise<ApiResponse<Message>> {
  const basePath = getBasePath(userType);
  return apiFetch<Message>(`${basePath}/messages/${threadId}/reply`, {
    method: "POST",
    body: JSON.stringify(data),
  });
}

/**
 * Mark thread as read
 */
export async function markAsRead(
  threadId: string,
  userType: "agency" | "global" | "satta" | "airline" | "government" = "agency"
): Promise<ApiResponse<void>> {
  const basePath = getBasePath(userType);
  return apiFetch<void>(`${basePath}/messages/${threadId}/read`, {
    method: "PATCH",
  });
}


