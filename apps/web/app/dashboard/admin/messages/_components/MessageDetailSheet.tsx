"use client";

import { Mail, MessageSquare, Phone } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { OutboundMessageRow } from "./types";
import { CHANNEL_LABELS, STATUS_LABELS } from "./types";

function formatWhen(iso: string) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "full",
      timeStyle: "medium",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function MessageDetailSheet({
  message,
  open,
  onOpenChange,
}: {
  message: OutboundMessageRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const Icon =
    message?.channel === "EMAIL"
      ? Mail
      : message?.channel === "SMS"
        ? Phone
        : MessageSquare;

  const statusTone =
    message?.status === "SENT"
      ? "text-emerald-700 bg-emerald-50"
      : message?.status === "FAILED"
        ? "text-rose-700 bg-rose-50"
        : "text-amber-700 bg-amber-50";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto border-slate-200 bg-white sm:max-w-md"
      >
        {message ? (
          <>
            <SheetHeader className="space-y-3 text-left">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-700">
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <SheetTitle className="text-lg font-semibold text-slate-900">
                    {CHANNEL_LABELS[message.channel]} message
                  </SheetTitle>
                  <SheetDescription className="text-slate-500">
                    Full delivery details
                  </SheetDescription>
                </div>
              </div>
            </SheetHeader>

            <div className="mt-6 space-y-5 px-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusTone}`}
                >
                  {STATUS_LABELS[message.status]}
                </span>
                {message.providerMessageId ? (
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 font-mono text-[11px] text-slate-600">
                    {message.providerMessageId}
                  </span>
                ) : null}
              </div>

              <dl className="space-y-4 text-sm">
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
                    To
                  </dt>
                  <dd className="mt-1 font-medium text-slate-900">
                    {message.to}
                  </dd>
                </div>
                {message.subject ? (
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
                      Subject
                    </dt>
                    <dd className="mt-1 font-medium text-slate-900">
                      {message.subject}
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
                    Body
                  </dt>
                  <dd className="mt-2 whitespace-pre-wrap rounded-2xl border border-slate-100 bg-slate-50/80 p-4 leading-relaxed text-slate-700">
                    {message.body}
                  </dd>
                </div>
                {message.error ? (
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-rose-400">
                      Error
                    </dt>
                    <dd className="mt-1 rounded-xl border border-rose-100 bg-rose-50/80 p-3 text-rose-800">
                      {message.error}
                    </dd>
                  </div>
                ) : null}
                <div className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-4">
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
                      Created
                    </dt>
                    <dd className="mt-1 text-slate-700">
                      {formatWhen(message.createdAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
                      Updated
                    </dt>
                    <dd className="mt-1 text-slate-700">
                      {formatWhen(message.updatedAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
                      Sent by
                    </dt>
                    <dd className="mt-1 text-slate-700">
                      {message.sentBy?.name ?? "System"}
                    </dd>
                  </div>
                  {message.relatedType ? (
                    <div>
                      <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
                        Related
                      </dt>
                      <dd className="mt-1 text-slate-700">
                        {message.relatedType}
                        {message.relatedId
                          ? ` · ${message.relatedId.slice(-6)}`
                          : ""}
                      </dd>
                    </div>
                  ) : null}
                </div>
              </dl>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
