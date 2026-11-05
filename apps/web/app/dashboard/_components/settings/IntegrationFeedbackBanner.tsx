"use client";

import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type IntegrationFeedback = {
  variant: "success" | "error";
  title: string;
  message: string;
};

export function IntegrationFeedbackBanner({
  feedback,
  onDismiss,
  className,
}: {
  feedback: IntegrationFeedback | null;
  onDismiss: () => void;
  className?: string;
}) {
  if (!feedback) return null;

  const isSuccess = feedback.variant === "success";

  return (
    <Alert
      variant={isSuccess ? "success" : "destructive"}
      className={cn("relative pr-12 shadow-sm", className)}
    >
      {isSuccess ? (
        <CheckCircle2 className="h-4 w-4" />
      ) : (
        <AlertCircle className="h-4 w-4" />
      )}
      <AlertTitle>{feedback.title}</AlertTitle>
      <AlertDescription className="text-sm leading-relaxed">{feedback.message}</AlertDescription>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onDismiss}
        className={cn(
          "absolute right-2 top-2 h-8 w-8 rounded-lg",
          isSuccess
            ? "text-emerald-700 hover:bg-emerald-100/80 hover:text-emerald-900"
            : "text-destructive hover:bg-destructive/10",
        )}
        aria-label="Dismiss message"
      >
        <X className="h-4 w-4" />
      </Button>
    </Alert>
  );
}
