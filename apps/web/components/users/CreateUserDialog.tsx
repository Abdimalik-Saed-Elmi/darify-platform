"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateCompanyUserCaches } from "@/lib/admin-query-invalidation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PASSWORD_MIN } from "@/lib/password-rules";

export type CreatedTenantUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  phone: string | null;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (user: CreatedTenantUser) => void;
};

export function CreateUserDialog({ open, onOpenChange, onCreated }: Props) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch<CreatedTenantUser>("/api/v1/admin/users", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim().toLowerCase(),
          password,
          role: "TENANT",
          phone: phone.trim() || undefined,
        }),
      });
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to create user");
      }
      return res.data;
    },
    onSuccess: async (user) => {
      adminToast({
        title: "User created",
        description: `${user.name} can now be linked as a tenant.`,
      });
      await invalidateCompanyUserCaches(queryClient);
      await queryClient.invalidateQueries({ queryKey: ["company-users"] });
      onCreated(user);
      onOpenChange(false);
      setName("");
      setEmail("");
      setPassword("");
      setPhone("");
    },
    onError: (e: Error) => {
      adminToast({
        title: "Create failed",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const canSubmit =
    name.trim().length >= 2 &&
    email.includes("@") &&
    password.length >= PASSWORD_MIN;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create tenant user</DialogTitle>
          <DialogDescription>
            Creates a login with the Tenant role. Building location comes from
            the lease when you link this person as a tenant.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-2">
          <div className="space-y-2">
            <Label htmlFor="cu-name" required>
              Full name
            </Label>
            <Input
              id="cu-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cu-email" required>
              Email
            </Label>
            <Input
              id="cu-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cu-password" required>
              Temporary password
            </Label>
            <Input
              id="cu-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
            />
            <p className="text-xs text-slate-500">At least {PASSWORD_MIN} characters.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="cu-phone">Phone (optional)</Label>
            <Input
              id="cu-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              autoComplete="tel"
            />
          </div>
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!canSubmit || createMutation.isPending}
            onClick={() => createMutation.mutate()}
          >
            {createMutation.isPending ? "Creating…" : "Create user"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
