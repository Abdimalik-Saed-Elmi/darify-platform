"use client";

import { FormEvent, useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Bot, Clock3, Loader2, Send, User } from "lucide-react";
import { sendAdminChatQuery } from "./_lib/chat-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useInBrowser } from "@/hooks/use-in-browser";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  intent?: string;
  tookMs?: number;
  createdAt: string;
};

const STARTER_PROMPTS = [
  "What are today's sales?",
  "Show top 5 products this week",
  "Which payment method generated the highest revenue this month?",
  "List recent transactions from today",
];

const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export default function AdminAIChatPage() {
  const inBrowser = useInBrowser();
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text:
        "Hi, I am your analytics copilot. Ask about sales, top products, customers, inventory alerts, transactions, or revenue mix.",
      createdAt: new Date().toISOString(),
    },
  ]);

  const chatMutation = useMutation({
    mutationFn: (message: string) =>
      sendAdminChatQuery({
        message,
        context: {
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        },
      }),
    onSuccess: (result) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `assistant_${Date.now()}`,
          role: "assistant",
          text: result.answer,
          intent: result.intent,
          tookMs: result.meta?.tookMs,
          createdAt: new Date().toISOString(),
        },
      ]);
    },
    onError: (error) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `assistant_error_${Date.now()}`,
          role: "assistant",
          text: error instanceof Error ? error.message : "Failed to get AI response",
          createdAt: new Date().toISOString(),
        },
      ]);
    },
  });

  const isBusy = chatMutation.isPending;

  const submitPrompt = (value: string) => {
    const clean = value.trim();
    if (!clean || isBusy) return;

    setMessages((prev) => [
      ...prev,
      {
        id: `user_${Date.now()}`,
        role: "user",
        text: clean,
        createdAt: new Date().toISOString(),
      },
    ]);
    setPrompt("");
    chatMutation.mutate(clean);
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    submitPrompt(prompt);
  };

  const canSend = useMemo(() => prompt.trim().length > 1 && !isBusy, [prompt, isBusy]);

  return (
    <main
      className="min-h-screen p-4 md:p-8"
      style={{ background: "radial-gradient(circle at 10% 10%, #dbeafe 0%, #f8fafc 32%, #fefce8 100%)" }}
    >
      <div className="mx-auto max-w-6xl space-y-5">
        <section
          className="relative overflow-hidden rounded-3xl p-6 md:p-9 text-white shadow-2xl"
          // The brand tokens, which ClientChrome points at the company (white on each was measured).
          style={{ background: "linear-gradient(135deg, var(--company-primary) 0%, var(--company-primary-lift) 45%, var(--company-primary-deep) 100%)" }}
        >
          <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-white/10 blur-2xl" />
          <div className="absolute -left-24 -bottom-24 h-72 w-72 rounded-full bg-cyan-300/20 blur-2xl" />
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full bg-white/20 px-3 py-1 text-xs font-semibold uppercase tracking-widest">
                <Bot className="h-3.5 w-3.5" />
                AI Assistant
              </p>
              <h1 className="mt-2 text-3xl font-black md:text-4xl">Admin Analytics Chat</h1>
              <p className="mt-2 max-w-3xl text-sm text-white/85 md:text-base">
                Ask natural questions about sales and operations, and get fast insights from your live company data.
              </p>
            </div>
            <div className="rounded-2xl border border-white/20 bg-white/10 px-4 py-3 text-sm backdrop-blur">
              <p className="font-semibold">Model: Gemini Flash</p>
              <p className="text-white/80">Read-only, company-scoped analytics</p>
            </div>
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-4">
          <Card className="lg:col-span-3 border-slate-200 bg-white/90 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-xl font-black text-slate-900">Conversation</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <ScrollArea className="h-[52vh] rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="space-y-3">
                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl border px-4 py-3 text-sm shadow-sm ${
                          msg.role === "user"
                            ? "border-indigo-200 bg-indigo-50 text-slate-900"
                            : "border-slate-200 bg-white text-slate-800"
                        }`}
                      >
                        <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          {msg.role === "user" ? <User className="h-3.5 w-3.5" /> : <Bot className="h-3.5 w-3.5" />}
                          {msg.role === "user" ? "You" : "AI"}
                        </div>
                        <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                          <span>{inBrowser ? formatTime(msg.createdAt) : "\u00a0"}</span>
                          {msg.intent ? <span className="rounded-full bg-slate-100 px-2 py-0.5">intent: {msg.intent}</span> : null}
                          {typeof msg.tookMs === "number" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5">
                              <Clock3 className="h-3 w-3" />
                              {msg.tookMs}ms
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ))}
                  {isBusy ? (
                    <div className="flex justify-start">
                      <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        AI is analyzing your data...
                      </div>
                    </div>
                  ) : null}
                </div>
              </ScrollArea>

              <form onSubmit={onSubmit} className="flex flex-col gap-3 sm:flex-row">
                <Input
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Ask: What are today's sales?"
                  className="h-11 bg-white"
                />
                <Button type="submit" disabled={!canSend} className="h-11 min-w-28">
                  {isBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                  Send
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="border-slate-200 bg-white/90 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-black text-slate-900">Try these prompts</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {STARTER_PROMPTS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => submitPrompt(sample)}
                  disabled={isBusy}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {sample}
                </button>
              ))}
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                Responses are analytics-focused and read-only for safety.
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </main>
  );
}
