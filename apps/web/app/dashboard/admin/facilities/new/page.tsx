"use client";

import { useState } from "react";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateFacilityRelatedCaches } from "@/lib/admin-query-invalidation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ArrowLeft, Plus, Layers, Trash2 } from "lucide-react";
import Link from "@/lib/portal-link";
import type { FacilityRow } from "../_components/types";

type Row = { name: string; description: string };

const emptyRow = (): Row => ({ name: "", description: "" });

export default function NewFacilityPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<Row[]>([emptyRow(), emptyRow()]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const createMutation = useMutation({
    mutationFn: async () => {
      const items = rows
        .map((r) => ({
          name: r.name.trim(),
          description: r.description.trim() || undefined,
        }))
        .filter((r) => r.name.length > 0);

      const next: Record<string, string> = {};
      if (items.length === 0) next.items = "Add at least one facility name";
      setErrors(next);
      if (Object.keys(next).length) throw new Error("Validation failed");

      if (items.length === 1) {
        const body: Record<string, unknown> = { name: items[0].name };
        if (items[0].description) body.description = items[0].description;
        const response = await apiFetch<FacilityRow>("/api/v1/admin/facilities", {
          method: "POST",
          body: JSON.stringify(body),
        });
        if (!response.success) {
          throw new Error(
            formatApiError(response.error) || "Failed to create facility"
          );
        }
        return { mode: "single" as const, count: 1 };
      }

      const response = await apiFetch<FacilityRow[]>("/api/v1/admin/facilities/bulk", {
        method: "POST",
        body: JSON.stringify({
          items: items.map((i) => ({
            name: i.name,
            ...(i.description ? { description: i.description } : {}),
          })),
        }),
      });
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to create facilities"
        );
      }
      return { mode: "bulk" as const, count: items.length };
    },
    onSuccess: async (result) => {
      adminToast({
        title:
          result.mode === "bulk"
            ? `${result.count} facilities created`
            : "Facility created",
        description:
          "They appear in the catalog for everyone on your company account.",
      });
      await invalidateFacilityRelatedCaches(queryClient);
      router.push("/dashboard/admin/facilities");
    },
    onError: (error: Error) => {
      if (error.message === "Validation failed") return;
      adminToast({
        title: "Error",
        description: error.message || "Could not create facilities",
        variant: "destructive",
      });
    },
  });

  return (
    <main
      className="min-h-screen p-4 md:p-8"
      style={{
        background:
          "radial-gradient(circle at 15% 10%, #dbeafe 0%, #f8fafc 28%, #fefce8 100%)",
      }}
    >
      <div className="mx-auto max-w-2xl space-y-6">
        <Button variant="ghost" size="sm" asChild className="gap-2">
          <Link href="/dashboard/admin/facilities">
            <ArrowLeft className="h-4 w-4" />
            Back to facilities
          </Link>
        </Button>

        <Card className="border-slate-200 shadow-lg">
          <CardHeader>
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-blue-100 p-3">
                <Layers className="h-6 w-6 text-blue-700" />
              </div>
              <div>
                <CardTitle className="text-2xl">New facilities</CardTitle>
                <CardDescription className="space-y-1.5">
                  <span className="block">
                    Add one or many reusable names for your portfolio—examples:
                    Gym, Restaurant, Shop, Storage, Pharmacy. Not tied to a
                    building; attach them on each unit when needed.
                  </span>
                  <span className="block text-slate-600">
                    One row creates a single facility with optional notes; several
                    filled rows save together in one step.
                  </span>
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>Facility rows</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1 rounded-full"
                  onClick={() => setRows((r) => [...r, emptyRow()])}
                >
                  <Plus className="h-4 w-4" />
                  Add row
                </Button>
              </div>

              {rows.map((row, index) => (
                <div
                  key={index}
                  className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 sm:grid-cols-[1fr_1fr_auto]"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor={`name-${index}`} className="text-xs">
                      Name
                    </Label>
                    <Input
                      id={`name-${index}`}
                      value={row.name}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((x, i) =>
                            i === index ? { ...x, name: e.target.value } : x
                          )
                        )
                      }
                      placeholder="e.g. Mini market"
                      className="rounded-xl bg-white"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`desc-${index}`} className="text-xs">
                      Notes (optional)
                    </Label>
                    <Input
                      id={`desc-${index}`}
                      value={row.description}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((x, i) =>
                            i === index
                              ? { ...x, description: e.target.value }
                              : x
                          )
                        )
                      }
                      placeholder="Optional description"
                      className="rounded-xl bg-white"
                    />
                  </div>
                  <div className="flex items-end justify-end sm:pb-0.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-slate-500 hover:text-red-600"
                      disabled={rows.length <= 1}
                      onClick={() =>
                        setRows((prev) =>
                          prev.length <= 1
                            ? prev
                            : prev.filter((_, i) => i !== index)
                        )
                      }
                      aria-label="Remove row"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
              {errors.items && (
                <p className="text-xs text-red-600">{errors.items}</p>
              )}
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <Button
                type="button"
                className="rounded-full px-8"
                disabled={createMutation.isPending}
                onClick={() => createMutation.mutate()}
              >
                {createMutation.isPending ? "Saving..." : "Save facilities"}
              </Button>
              <Button type="button" variant="outline" asChild>
                <Link href="/dashboard/admin/facilities">Cancel</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
