/** TEMP — remove later (job-demo). */
"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Clock, Mail, MessageCircle, Send } from "lucide-react";

type DemoJob = {
  id: string;
  scheduledAt: string;
  message: string;
  emailTo: string;
  whatsappTo: string;
  status: "PENDING" | "PROCESSING" | "SENT" | "FAILED";
  error: string | null;
  createdAt: string;
  sentAt: string | null;
};

type JobDemoResponse = {
  temporary: boolean;
  notice: string;
  pollInterval: string;
  defaults: {
    emailTo: string;
    whatsappTo: string;
    hint: string;
  };
  jobs: DemoJob[];
};

function toLocalInputValue(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function statusBadge(status: DemoJob["status"]) {
  if (status === "SENT") {
    return (
      <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">
        SENT
      </Badge>
    );
  }
  if (status === "FAILED") {
    return (
      <Badge className="bg-rose-100 text-rose-800 hover:bg-rose-100">
        FAILED
      </Badge>
    );
  }
  if (status === "PROCESSING") {
    return (
      <Badge className="bg-sky-100 text-sky-800 hover:bg-sky-100">
        PROCESSING
      </Badge>
    );
  }
  return (
    <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100">
      PENDING
    </Badge>
  );
}

export function JobDemoPage() {
  const queryClient = useQueryClient();
  const [scheduledLocal, setScheduledLocal] = useState(() => {
    const d = new Date(Date.now() + 2 * 60 * 1000);
    return toLocalInputValue(d);
  });
  const [message, setMessage] = useState(
    "Hello — this is a temporary scheduled-send demo (email + WhatsApp).",
  );
  const [emailTo, setEmailTo] = useState("");
  const [whatsappTo, setWhatsappTo] = useState("");
  const [defaultsApplied, setDefaultsApplied] = useState(false);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["admin", "settings", "job-demo"],
    queryFn: async () => {
      const res = await apiFetch<JobDemoResponse>(
        "/api/v1/admin/settings/job-demo",
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to load job demo");
      }
      return res.data;
    },
    refetchInterval: 15_000,
  });

  useEffect(() => {
    if (!data || defaultsApplied) return;
    if (data.defaults.emailTo) setEmailTo(data.defaults.emailTo);
    if (data.defaults.whatsappTo) setWhatsappTo(data.defaults.whatsappTo);
    setDefaultsApplied(true);
  }, [data, defaultsApplied]);

  const scheduleMutation = useMutation({
    mutationFn: async () => {
      const scheduledAt = new Date(scheduledLocal);
      if (Number.isNaN(scheduledAt.getTime())) {
        throw new Error("Pick a valid date and time");
      }
      const res = await apiFetch<DemoJob>("/api/v1/admin/settings/job-demo", {
        method: "POST",
        body: JSON.stringify({
          scheduledAt: scheduledAt.toISOString(),
          message,
          emailTo,
          whatsappTo,
        }),
      });
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to schedule");
      }
      return res.data;
    },
    onSuccess: () => {
      adminToast({
        title:
          "Scheduled. Background job will send Email + WhatsApp when due (checks every minute).",
      });
      void queryClient.invalidateQueries({
        queryKey: ["admin", "settings", "job-demo"],
      });
    },
    onError: (err: Error) => {
      adminToast({
        title: err.message || "Failed to schedule",
        variant: "destructive",
      });
    },
  });

  const jobs = data?.jobs ?? [];
  const hint = data?.defaults.hint;

  const canSubmit = useMemo(() => {
    return (
      message.trim().length > 0 &&
      emailTo.trim().length > 0 &&
      whatsappTo.trim().length > 0 &&
      scheduledLocal.trim().length > 0 &&
      !scheduleMutation.isPending
    );
  }, [message, emailTo, whatsappTo, scheduledLocal, scheduleMutation.isPending]);

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Scheduled send
          </h1>
          <Badge
            variant="outline"
            className="border-amber-300 bg-amber-50 text-amber-900"
          >
            TEMPORARY / DEMO
          </Badge>
        </div>
        <p className="max-w-2xl text-sm text-slate-500">
          Schedule a message for a future time. A background job polls every
          minute and sends via company Resend email and WhatsApp Web.
        </p>
      </div>

      <Alert className="border-amber-200 bg-amber-50 text-amber-950">
        <Clock className="h-4 w-4" />
        <AlertTitle>How this works</AlertTitle>
        <AlertDescription className="text-amber-900/90">
          {data?.notice ||
            "Creates a PENDING row; the scheduler delivers Email + WhatsApp when scheduledAt is due."}{" "}
          Poll interval:{" "}
          <span className="font-medium">
            {data?.pollInterval || "every minute"}
          </span>
          . Remove this page and the{" "}
          <code className="rounded bg-amber-100 px-1">job-demo</code> files when
          done exploring.
        </AlertDescription>
      </Alert>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="border-slate-200 shadow-none lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Schedule a send</CardTitle>
            <CardDescription>
              Channels: Email and WhatsApp (both). Defaults use your logged-in
              contacts — override if needed.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : (
              <>
                {hint ? (
                  <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    {hint}
                  </p>
                ) : null}

                <div className="space-y-2">
                  <Label htmlFor="scheduledAt">Date &amp; time</Label>
                  <Input
                    id="scheduledAt"
                    type="datetime-local"
                    value={scheduledLocal}
                    onChange={(e) => setScheduledLocal(e.target.value)}
                  />
                  <p className="text-xs text-slate-500">
                    Local time. Tip: pick ~2 minutes ahead to watch PENDING →
                    SENT.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="message">Message</Label>
                  <Textarea
                    id="message"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    rows={4}
                    maxLength={5000}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="emailTo" className="flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-slate-500" />
                    Email to
                  </Label>
                  <Input
                    id="emailTo"
                    type="email"
                    value={emailTo}
                    onChange={(e) => setEmailTo(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>

                <div className="space-y-2">
                  <Label
                    htmlFor="whatsappTo"
                    className="flex items-center gap-1.5"
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-slate-500" />
                    WhatsApp phone
                  </Label>
                  <Input
                    id="whatsappTo"
                    value={whatsappTo}
                    onChange={(e) => setWhatsappTo(e.target.value)}
                    placeholder="+25261…"
                  />
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Badge variant="secondary" className="font-normal">
                    Email
                  </Badge>
                  <Badge variant="secondary" className="font-normal">
                    WhatsApp
                  </Badge>
                </div>

                <Button
                  type="button"
                  className="w-full"
                  disabled={!canSubmit}
                  onClick={() => scheduleMutation.mutate()}
                >
                  <Send className="mr-2 h-4 w-4" />
                  {scheduleMutation.isPending
                    ? "Scheduling…"
                    : "Schedule background send"}
                </Button>
              </>
            )}

            {isError ? (
              <p className="text-sm text-rose-600">
                {error instanceof Error
                  ? error.message
                  : "Failed to load job demo"}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-none lg:col-span-3">
          <CardHeader>
            <CardTitle className="text-base">Demo jobs</CardTitle>
            <CardDescription>
              Pending / completed rows for this company. Auto-refreshes every 15s.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : jobs.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No demo jobs yet. Schedule one to see PENDING → SENT.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-md border border-slate-200">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Status</TableHead>
                      <TableHead>Scheduled</TableHead>
                      <TableHead>Sent</TableHead>
                      <TableHead>Recipients</TableHead>
                      <TableHead>Error</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {jobs.map((job) => (
                      <TableRow key={job.id}>
                        <TableCell>{statusBadge(job.status)}</TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-slate-600">
                          {new Date(job.scheduledAt).toLocaleString()}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-slate-600">
                          {job.sentAt
                            ? new Date(job.sentAt).toLocaleString()
                            : "—"}
                        </TableCell>
                        <TableCell className="max-w-[180px] truncate text-xs text-slate-600">
                          <div title={job.emailTo}>{job.emailTo}</div>
                          <div title={job.whatsappTo}>{job.whatsappTo}</div>
                        </TableCell>
                        <TableCell className="max-w-[200px] truncate text-xs text-rose-600">
                          {job.error || "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
