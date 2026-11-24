import { apiFetch } from "@/lib/api-client";

export type ChatQueryRequest = {
  message: string;
  context?: {
    timezone?: string;
    branchId?: string;
  };
};

export type ChatQueryResponse = {
  answer: string;
  intent: string;
  dataPreview: unknown;
  meta?: {
    tookMs: number;
    model: string;
  };
};

export async function sendAdminChatQuery(payload: ChatQueryRequest): Promise<ChatQueryResponse> {
  const res = await apiFetch<ChatQueryResponse>("/api/v1/admin/chat/query", {
    method: "POST",
    body: JSON.stringify(payload),
  });

  if (!res.success || !res.data) {
    throw new Error(res.error || "Failed to process AI chat request");
  }

  return res.data;
}
