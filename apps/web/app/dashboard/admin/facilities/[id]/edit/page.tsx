"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useRouter } from "@/lib/portal-nav";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "@/lib/portal-link";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateFacilityRelatedCaches } from "@/lib/admin-query-invalidation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ArrowLeft } from "lucide-react";
import type { FacilityRow } from "../../_components/types";

export default function EditFacilityPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const id = params?.id as string;

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const {
    data: facility,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["facility", id],
    queryFn: async () => {
      const response = await apiFetch<FacilityRow>(
        `/api/v1/admin/facilities/${id}`
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to fetch facility"
        );
      }
      if (!response.data) throw new Error("Facility not found");
      return response.data;
    },
    enabled: !!id,
  });

  useEffect(() => {
    if (!facility) return;
    setName(facility.name);
    setDescription(facility.description ?? "");
    setIsActive(facility.isActive);
  }, [facility]);

  const updateMutation = useMutation({
    mutationFn: async () => {
      const next: Record<string, string> = {};
      if (!name.trim()) next.name = "Name is required";
      setErrors(next);
      if (Object.keys(next).length) throw new Error("Validation failed");

      const body: Record<string, unknown> = {
        name: name.trim(),
        isActive,
      };
      body.description = description.trim() === "" ? null : description.trim();

      const response = await apiFetch(`/api/v1/admin/facilities/${id}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to update facility"
        );
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Saved", description: "Facility updated." });
      await invalidateFacilityRelatedCaches(queryClient);
    },
    onError: (err: Error) => {
      if (err.message === "Validation failed") return;
      adminToast({
        title: "Error",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const response = await apiFetch(`/api/v1/admin/facilities/${id}`, {
        method: "DELETE",
      });
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to delete facility"
        );
      }
    },
    onSuccess: async () => {
      adminToast({ title: "Facility deleted" });
      await invalidateFacilityRelatedCaches(queryClient);
      router.push("/dashboard/admin/facilities");
    },
    onError: (err: Error) => {
      adminToast({
        title: "Error",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  if (!id) {
    return (
      <div className="p-8 text-center text-slate-600">Invalid facility id.</div>
    );
  }

  if (error) {
    return (
      <main className="min-h-screen p-8">
        <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-white p-8 text-rose-700">
          <p className="font-semibold">Could not load facility</p>
          <p className="mt-2 text-sm text-slate-600">
            {error instanceof Error ? error.message : "Unknown error"}
          </p>
          <Button asChild className="mt-6">
            <Link href="/dashboard/admin/facilities">Back to list</Link>
          </Button>
        </div>
      </main>
    );
  }

  if (isLoading || !facility) {
    return (
      <main className="min-h-screen p-8">
        <div className="mx-auto max-w-2xl animate-pulse space-y-4">
          <div className="h-10 w-48 rounded bg-slate-200" />
          <div className="h-64 rounded-2xl bg-slate-200" />
        </div>
      </main>
    );
  }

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
            <CardTitle className="text-2xl">Edit facility</CardTitle>
            <CardDescription className="text-slate-600">
              Company-wide catalog entry. Admins pick this label when classifying
              units; renaming updates how it appears everywhere.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Rooftop gym, Corner retail unit"
                className="rounded-xl"
              />
              {errors.name && (
                <p className="text-xs text-red-600">{errors.name}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="min-h-[100px] rounded-xl"
              />
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div>
                <p className="font-medium text-slate-900">Active</p>
                <p className="text-xs text-slate-500">
                  Inactive labels stay out of default pick lists.
                </p>
              </div>
              <Switch checked={isActive} onCheckedChange={setIsActive} />
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <Button
                type="button"
                disabled={updateMutation.isPending}
                onClick={() => updateMutation.mutate()}
                className="rounded-full"
              >
                {updateMutation.isPending ? "Saving..." : "Save changes"}
              </Button>
              <Button
                type="button"
                variant="destructive"
                className="rounded-full"
                onClick={() => setShowDeleteDialog(true)}
              >
                Delete facility
              </Button>
            </div>
          </CardContent>
        </Card>

        <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this facility?</AlertDialogTitle>
              <AlertDialogDescription>
                This removes <strong>{facility.name}</strong> from your company
                catalog (soft delete).
              </AlertDialogDescription>
            </AlertDialogHeader>
            <div className="flex gap-3">
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-red-600 hover:bg-red-700"
                onClick={() => deleteMutation.mutate()}
                disabled={deleteMutation.isPending}
              >
                {deleteMutation.isPending ? "Deleting..." : "Delete"}
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </main>
  );
}
