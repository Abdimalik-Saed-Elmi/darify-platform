"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Briefcase,
  ChevronLeft,
  CreditCard,
  Save,
  Shield,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";
import type { DesignationRow, EmployeeRow } from "../../_components/types";
import { DateInput } from "@/components/ui/date-input";
import { PASSWORD_MIN } from "@/lib/password-rules";

const baseInput =
  "h-10 bg-white border-slate-200 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/10 focus-visible:border-slate-900";

function Field({
  label,
  htmlFor,
  required,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-sm font-medium text-slate-700">
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </Label>
      {children}
      {hint ? <p className="text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

function SectionHeader({
  icon: Icon,
  title,
  description,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
}) {
  return (
    <div className="mb-6 border-b border-slate-100 pb-5">
      <div className="flex items-start gap-3">
        <div className="rounded-md bg-slate-100 p-2">
          <Icon className="h-4 w-4 text-slate-600" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>
      </div>
    </div>
  );
}

type Props = { mode: "create" | "edit"; employeeId?: string };

export function StaffForm({ mode, employeeId }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [employeeCode, setEmployeeCode] = useState("");
  const [designationId, setDesignationId] = useState("");
  const [joiningDate, setJoiningDate] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState("");
  const [address, setAddress] = useState("");
  const [emergencyContactName, setEmergencyContactName] = useState("");
  const [emergencyContactPhone, setEmergencyContactPhone] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [bankAccountName, setBankAccountName] = useState("");
  const [loginEnabled, setLoginEnabled] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);

  const { data: employee, isLoading: isLoadingEmployee } = useQuery({
    queryKey: ["hrm-staff", employeeId],
    enabled: mode === "edit" && !!employeeId,
    queryFn: async () => {
      const res = await apiFetch<EmployeeRow>(`/api/v1/admin/hrm/staff/${employeeId}`);
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
  });

  const { data: designations = [] } = useQuery({
    queryKey: ["hrm-designations"],
    queryFn: async () => {
      const res = await apiFetch<DesignationRow[]>("/api/v1/admin/hrm/designations?includeInactive=true");
      if (!res.success) throw new Error(formatApiError(res.error));
      return (res.data || []).filter((d) => d.isActive);
    },
  });

  useEffect(() => {
    if (!employee) return;
    setFullName(employee.fullName);
    setEmail(employee.email || "");
    setPhone(employee.phone || "");
    setEmployeeCode(employee.employeeCode || "");
    setDesignationId(employee.designationId || "");
    setJoiningDate(employee.joiningDate ? employee.joiningDate.slice(0, 10) : "");
    setDateOfBirth(employee.dateOfBirth ? employee.dateOfBirth.slice(0, 10) : "");
    setGender(employee.gender || "");
    setAddress(employee.address || "");
    setEmergencyContactName(employee.emergencyContactName || "");
    setEmergencyContactPhone(employee.emergencyContactPhone || "");
    setBankName(employee.bankName || "");
    setBankAccountNumber(employee.bankAccountNumber || "");
    setBankAccountName(employee.bankAccountName || "");
    setLoginEnabled(employee.loginEnabled);
    setUsername(employee.username || "");
    setIsActive(employee.isActive);
    setTwoFactorEnabled(employee.twoFactorEnabled);
  }, [employee]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = {
        fullName: fullName.trim(),
        // Blank = no email (null also clears an existing one on edit).
        email: email.trim() || null,
        phone: phone.trim() || undefined,
        employeeCode: employeeCode.trim() || undefined,
        designationId: designationId || null,
        joiningDate: joiningDate || null,
        dateOfBirth: dateOfBirth || null,
        gender: gender || null,
        address: address.trim() || undefined,
        emergencyContactName: emergencyContactName.trim() || undefined,
        emergencyContactPhone: emergencyContactPhone.trim() || undefined,
        bankName: bankName.trim() || undefined,
        bankAccountNumber: bankAccountNumber.trim() || undefined,
        bankAccountName: bankAccountName.trim() || undefined,
        loginEnabled,
        username: username.trim() || undefined,
        ...(password ? { password } : {}),
        isActive,
        twoFactorEnabled,
      };
      const res =
        mode === "edit"
          ? await apiFetch(`/api/v1/admin/hrm/staff/${employeeId}`, {
              method: "PUT",
              body: JSON.stringify(body),
            })
          : await apiFetch("/api/v1/admin/hrm/staff", {
              method: "POST",
              body: JSON.stringify(body),
            });
      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({ title: mode === "edit" ? "Staff updated" : "Staff created" });
      await queryClient.invalidateQueries({ queryKey: ["hrm-staff"] });
      await queryClient.invalidateQueries({ queryKey: ["hrm-staff-options"] });
      if (mode === "edit" && employeeId) {
        await queryClient.invalidateQueries({ queryKey: ["hrm-staff", employeeId] });
      }
      router.push("/dashboard/admin/hrm/staff");
    },
    onError: (e) =>
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  // A staff member's e-mail is their sign-in address from the day they have a login; the API refuses another one.
  const signInEmail = mode === "edit" ? employee?.user?.email : undefined;

  const pageTitle = mode === "edit" ? "Edit staff member" : "Register new staff";
  const pageSubtitle =
    mode === "edit"
      ? "Update employee profile, employment details, and account access"
      : "Add a new employee to your organization";

  if (mode === "edit" && isLoadingEmployee) {
    return (
      <div className="min-h-screen bg-slate-50">
        <div className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-4xl items-center gap-3 px-6 py-4">
            <div className="h-9 w-9 animate-pulse rounded-md bg-slate-200" />
            <div className="space-y-2">
              <div className="h-5 w-40 animate-pulse rounded bg-slate-200" />
              <div className="h-3 w-56 animate-pulse rounded bg-slate-100" />
            </div>
          </div>
        </div>
        <div className="mx-auto max-w-4xl px-6 py-8">
          <div className="h-[520px] animate-pulse rounded-lg border border-slate-200 bg-white" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard/admin/hrm/staff"
              className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              aria-label="Back"
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-lg font-semibold leading-tight text-slate-900">
                {pageTitle}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">{pageSubtitle}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-6 py-8">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
        >
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="p-6 md:p-8">
              <SectionHeader
                icon={User}
                title="Personal Information"
                description="Basic contact and identity details for this staff member"
              />
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <div className="md:col-span-2">
                  <Field label="Full Name" htmlFor="fullName" required>
                    <Input
                      id="fullName"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Enter full name"
                      className={baseInput}
                      required
                    />
                  </Field>
                </div>
                <Field
                  label="Email"
                  htmlFor="email"
                  required={loginEnabled}
                  hint={
                    signInEmail
                      ? `Staff sign in with ${signInEmail}, so the email cannot be changed here`
                      : loginEnabled
                        ? "Required — staff sign in with this email"
                        : "Optional — only needed if this staff member gets login access"
                  }
                >
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter email address"
                    className={cn(baseInput, signInEmail && "bg-slate-50 text-slate-500")}
                    readOnly={!!signInEmail}
                    required={loginEnabled}
                  />
                </Field>
                <Field label="Phone" htmlFor="phone">
                  <Input
                    id="phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Enter phone number"
                    className={baseInput}
                  />
                </Field>
                <Field label="Date of Birth" htmlFor="dateOfBirth">
                  <DateInput
                    id="dateOfBirth"
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className={baseInput}
                  />
                </Field>
                <Field label="Gender" htmlFor="gender">
                  <Select
                    value={gender || "none"}
                    onValueChange={(v) => setGender(v === "none" ? "" : v)}
                  >
                    <SelectTrigger id="gender" className={baseInput}>
                      <SelectValue placeholder="Select gender" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">—</SelectItem>
                      <SelectItem value="MALE">Male</SelectItem>
                      <SelectItem value="FEMALE">Female</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <div className="md:col-span-2">
                  <Field label="Address" htmlFor="address">
                    <Textarea
                      id="address"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Enter residential address"
                      rows={3}
                      className="border-slate-200 bg-white focus-visible:ring-slate-900/10"
                    />
                  </Field>
                </div>
              </div>
            </div>

            <div className="border-t border-slate-100 p-6 md:p-8">
              <SectionHeader
                icon={Briefcase}
                title="Employment Details"
                description="Designation and employment record information"
              />
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <Field label="Employee ID" htmlFor="employeeCode" hint="Optional internal identifier">
                  <Input
                    id="employeeCode"
                    value={employeeCode}
                    onChange={(e) => setEmployeeCode(e.target.value)}
                    placeholder="e.g., EMP-001"
                    className={cn(baseInput, "font-mono uppercase tracking-wide")}
                  />
                </Field>
                <Field label="Designation" htmlFor="designation">
                  <SearchableSelect
                    id="designation"
                    value={designationId || "none"}
                    onValueChange={(v) =>
                      setDesignationId(v === "none" ? "" : v)
                    }
                    placeholder="Select designation"
                    searchPlaceholder="Search designations…"
                    emptyText="No designations found."
                    className={baseInput}
                    options={[
                      { value: "none", label: "None" },
                      ...designations.map((d) => ({
                        value: d.id,
                        label: d.name,
                      })),
                    ]}
                  />
                </Field>
                <Field label="Joining Date" htmlFor="joiningDate">
                  <DateInput
                    id="joiningDate"
                    value={joiningDate}
                    onChange={(e) => setJoiningDate(e.target.value)}
                    className={baseInput}
                  />
                </Field>
              </div>
            </div>

            <div className="border-t border-slate-100 p-6 md:p-8">
              <SectionHeader
                icon={CreditCard}
                title="Emergency & Banking"
                description="Emergency contacts and payroll bank account details"
              />
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <Field label="Emergency Contact Name" htmlFor="emergencyContactName">
                  <Input
                    id="emergencyContactName"
                    value={emergencyContactName}
                    onChange={(e) => setEmergencyContactName(e.target.value)}
                    placeholder="Enter contact name"
                    className={baseInput}
                  />
                </Field>
                <Field label="Emergency Contact Phone" htmlFor="emergencyContactPhone">
                  <Input
                    id="emergencyContactPhone"
                    value={emergencyContactPhone}
                    onChange={(e) => setEmergencyContactPhone(e.target.value)}
                    placeholder="Enter contact phone"
                    className={baseInput}
                  />
                </Field>
                <Field label="Bank Name" htmlFor="bankName">
                  <Input
                    id="bankName"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="Enter bank name"
                    className={baseInput}
                  />
                </Field>
                <Field label="Bank Account Number" htmlFor="bankAccountNumber">
                  <Input
                    id="bankAccountNumber"
                    value={bankAccountNumber}
                    onChange={(e) => setBankAccountNumber(e.target.value)}
                    placeholder="Enter account number"
                    className={baseInput}
                  />
                </Field>
                <div className="md:col-span-2">
                  <Field label="Bank Account Name" htmlFor="bankAccountName">
                    <Input
                      id="bankAccountName"
                      value={bankAccountName}
                      onChange={(e) => setBankAccountName(e.target.value)}
                      placeholder="Name on bank account"
                      className={baseInput}
                    />
                  </Field>
                </div>
              </div>
            </div>

            <div className="border-t border-slate-100 p-6 md:p-8">
              <SectionHeader
                icon={Shield}
                title="Login Access & Account"
                description="User account credentials and security settings"
              />
              <div className="space-y-5">
                <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                  <div>
                    <Label htmlFor="loginEnabled">Login Access</Label>
                    <p className="text-xs text-slate-500">
                      Create a user account for this staff member
                    </p>
                  </div>
                  <Switch
                    id="loginEnabled"
                    checked={loginEnabled}
                    onCheckedChange={setLoginEnabled}
                  />
                </div>

                {loginEnabled ? (
                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <Field label="Username" htmlFor="username">
                      <Input
                        id="username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Enter username"
                        className={baseInput}
                      />
                    </Field>
                    <Field
                      label={mode === "create" ? "Password" : "New Password"}
                      htmlFor="password"
                      required={mode === "create"}
                      hint={mode === "edit" ? "Leave blank to keep current password" : undefined}
                    >
                      <Input
                        id="password"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        minLength={PASSWORD_MIN}
                        placeholder={`${mode === "create" ? "Enter password" : "Enter new password"} (at least ${PASSWORD_MIN} characters)`}
                        className={baseInput}
                      />
                    </Field>
                  </div>
                ) : null}

                <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                  <div>
                    <Label htmlFor="twoFactorEnabled">Two-Factor Authentication</Label>
                    <p className="text-xs text-slate-500">
                      Require a second factor when signing in
                    </p>
                  </div>
                  <Switch
                    id="twoFactorEnabled"
                    checked={twoFactorEnabled}
                    onCheckedChange={setTwoFactorEnabled}
                  />
                </div>

                <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                  <div>
                    <Label htmlFor="isActive">Active</Label>
                    <p className="text-xs text-slate-500">
                      Inactive staff are hidden from active workflows
                    </p>
                  </div>
                  <Switch
                    id="isActive"
                    checked={isActive}
                    onCheckedChange={setIsActive}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col-reverse gap-3 border-t border-slate-100 px-6 py-4 sm:flex-row sm:items-center sm:justify-end md:px-8">
              <Button
                type="button"
                variant="outline"
                asChild
                className="border-slate-200"
              >
                <Link href="/dashboard/admin/hrm/staff">Cancel</Link>
              </Button>
              <Button
                type="submit"
                disabled={saveMutation.isPending}
                className="bg-slate-900 hover:bg-slate-800"
              >
                <Save className="mr-2 h-4 w-4" />
                {saveMutation.isPending ? "Saving..." : "Save Staff"}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
