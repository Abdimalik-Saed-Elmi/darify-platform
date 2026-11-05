import { Request, Response } from "express";
import { ZodError } from "zod";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  chatMessageSchema,
  aiQueryPlanSchema,
  type AIQueryPlan,
} from "@/validation/admin/chat/ChatValidation";
import {
  formatResultWithGemini,
  generateQueryPlanFromQuestion,
  getGeminiModel,
} from "@/services/ai/Gemini.service";
import { executeQueryPlan } from "@/services/ai/QueryExecutor.service";

const summarizeForFallback = (intent: string, payload: unknown) => {
  const raw = JSON.stringify(payload);
  if (raw.length <= 900) {
    return `Intent: ${intent}\nData: ${raw}`;
  }
  return `Intent: ${intent}\nData preview: ${raw.slice(0, 900)}...`;
};

const toErrorMessage = (error: unknown) => {
  if (error instanceof ZodError) {
    return error.issues.map((i) => i.message).join(", ");
  }
  return error instanceof Error ? error.message : "Unknown error";
};

export const queryAdminChat = async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const requestId = `chat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const body = chatMessageSchema.parse(req.body);
    const planInput = {
      question: body.message,
      timezone: body.context?.timezone,
    };

    logger.info(`[${requestId}] chat request started`);
    const rawPlan = await generateQueryPlanFromQuestion(planInput);

    const scopedBuildingId =
      body.context?.buildingId ?? body.context?.branchId;
    const mergedPlan: AIQueryPlan = {
      ...rawPlan,
      filters: {
        ...(rawPlan.filters || {}),
        ...(scopedBuildingId ? { buildingId: scopedBuildingId } : {}),
      },
    };
    const plan = aiQueryPlanSchema.parse(mergedPlan);

    const data = await executeQueryPlan({ companyId, plan });

    let answer = "";
    try {
      answer = await formatResultWithGemini({
        question: body.message,
        intent: plan.intent,
        data,
      });
    } catch {
      answer = summarizeForFallback(plan.intent, data);
    }

    const tookMs = Date.now() - startedAt;
    logger.info(
      `[${requestId}] chat request completed intent=${plan.intent} tookMs=${tookMs} questionLength=${body.message.length}`,
    );

    res.status(200).json({
      success: true,
      answer,
      intent: plan.intent,
      dataPreview: data,
      meta: {
        tookMs,
        model: getGeminiModel(),
      },
    });
  } catch (error) {
    const tookMs = Date.now() - startedAt;
    const message = toErrorMessage(error);
    logger.error(`[${requestId}] chat request failed tookMs=${tookMs} error=${message}`);

    if (message.includes("GEMINI_API_KEY")) {
      res.status(500).json({
        success: false,
        error: "AI chat is not configured. Missing GEMINI_API_KEY.",
      });
      return;
    }

    if (error instanceof ZodError) {
      res.status(400).json({
        success: false,
        error: "Invalid chat request or AI query plan",
        details: error.issues,
      });
      return;
    }

    res.status(500).json({
      success: false,
      error: "Failed to process chat request",
      details: message,
    });
  }
};
