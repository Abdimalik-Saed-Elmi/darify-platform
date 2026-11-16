"use client";

// Follows: app/dashboard/global/(pages)/companies/(pages)/[id]/edit/page.tsx (catalogue row 36: header and breadcrumb,
// the "Company Status" Switch block, saved with the form). Toasts through adminToast as EmailTemplatesPage.tsx does.
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Boxes, CheckCircle, Save } from "lucide-react";
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink,
  BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem,
  SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import {
  COMPANIES_KEY, fetchCompanies, fetchCompanyModules, moduleKey, putCompanyModule,
  type CompanyModule, type SwitchedModuleKey,
} from "./modules-api";
import { ModuleReasonDialog } from "./ModuleReasonDialog";

/*
 * Two states for a company, as of 16 November 2026 (the owner, PLATFORM.md section 4). The change
 * log below still shows older transitions, so `read_only` keeps a label - said plainly, because a
 * company sitting in that status is ON and needs a decision.
 */
const STATUS_LABEL: Record<string, string> = {
  active: "On",
  suspended: "Off",
  read_only: "Read only (withdrawn — on until you decide)",
  trial: "Trial",
  past_due: "Past due",
  archived: "Archived",
};

// A stable empty list: a fresh `[]` default would re-run the effect below on every render.
const NO_MODULES: CompanyModule[] = [];

const day = (value: string | null) => (value ? format(new Date(value), "d MMM yyyy") : "—");

function currentLabel(m: CompanyModule): string {
  // Two states: there is nothing in between to show.
  return m.currentUse.use === "none" ? "Off" : "On";
}

export function ModuleSwitchPage() {
  const queryClient = useQueryClient();
  const [companyId, setCompanyId] = useState("");
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [dialogOpen, setDialogOpen] = useState(false);

  const { data: companies = [] } = useQuery({ queryKey: COMPANIES_KEY, queryFn: fetchCompanies });
  const { data: modules = NO_MODULES, isLoading } = useQuery({
    queryKey: moduleKey(companyId),
    queryFn: () => fetchCompanyModules(companyId),
    enabled: !!companyId,
  });

  // The switches start from what the company can use now.
  useEffect(() => {
    setOn(Object.fromEntries(modules.map((m) => [m.capability, m.currentUse.use === "full"])));
  }, [modules]);

  /*
   * ON IS `active`, OFF IS `suspended` (16 November 2026).
   *
   * Until today, switching a module off here saved it as `read_only` - the half-state the owner
   * withdrew - and the company went on seeing the module with a padlock. With two states, off is
   * `suspended`: the module leaves their sidebar entirely and nothing of it is reachable. The API
   * now refuses `read_only` outright, so this is not a cosmetic change: saving the old value would
   * leave the company switched ON.
   */
  const changes = useMemo(
    () =>
      modules.flatMap((m) => {
        const wasOn = m.currentUse.use === "full";
        const nowOn = !!on[m.capability];
        if (nowOn === wasOn) return [];
        if (!nowOn && m.currentUse.use === "none") return [];
        return [{ capability: m.capability, name: m.name, status: nowOn ? ("active" as const) : ("suspended" as const) }];
      }),
    [modules, on],
  );

  const saveMutation = useMutation({
    mutationFn: async (reason: string) => {
      for (const c of changes) {
        const res = await putCompanyModule(companyId, c.capability as SwitchedModuleKey, { status: c.status, reason });
        if (!res.success) throw new Error(formatApiError(res.error));
      }
    },
    onSuccess: () => {
      adminToast({ title: "Modules updated" });
      setDialogOpen(false);
      void queryClient.invalidateQueries({ queryKey: moduleKey(companyId) });
    },
    onError: (e: Error) => {
      adminToast({ title: "Could not update modules", description: e.message, variant: "destructive" });
      void queryClient.invalidateQueries({ queryKey: moduleKey(companyId) });
    },
  });

  const history = modules
    .flatMap((m) => m.changes.map((c) => ({ ...c, name: m.name })))
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-slate-100">
      <div className="container mx-auto px-4 py-8">
        <div className="mb-8">
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink href="/dashboard/global">Dashboard</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbPage>Modules</BreadcrumbPage>
            </BreadcrumbList>
          </Breadcrumb>
          <div className="mt-4">
            <h1 className="text-3xl font-bold bg-gradient-to-r from-blue-600 to-blue-800 bg-clip-text text-transparent">
              Company Modules
            </h1>
            <p className="text-slate-600 mt-1">Switch Association Management and Real Estate on for a company</p>
          </div>
        </div>

        <div className="max-w-4xl mx-auto space-y-6">
          <Card className="border shadow-xl bg-white overflow-hidden">
            <CardHeader className="bg-gradient-to-r from-blue-50 to-white border-b">
              <CardTitle className="text-2xl bg-gradient-to-r from-blue-700 to-blue-900 bg-clip-text text-transparent">
                Modules
              </CardTitle>
              <CardDescription>
                On saves the module as Active. Off saves it as Read only: its records stay viewable but cannot be changed.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6 space-y-6">
              <div className="space-y-2 max-w-sm">
                <Label htmlFor="company" className="flex items-center gap-2 text-blue-700 font-medium">
                  <Boxes className="h-4 w-4 text-blue-500" /> Company
                </Label>
                <Select value={companyId} onValueChange={setCompanyId}>
                  <SelectTrigger id="company" className="bg-white">
                    <SelectValue placeholder="Select a company" />
                  </SelectTrigger>
                  <SelectContent>
                    {companies.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {companyId && isLoading && (
                <div className="flex items-center justify-center h-24">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
                </div>
              )}

              {modules.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {modules.map((m) => (
                    <div key={m.capability} className="space-y-2">
                      <Label htmlFor={`module-${m.capability}`} className="flex items-center gap-2 mb-2 text-blue-700 font-medium">
                        <CheckCircle className="h-4 w-4 text-blue-500" /> {m.name}
                      </Label>
                      <div className="flex items-center space-x-3 bg-blue-50 p-3 rounded-md">
                        <Switch
                          id={`module-${m.capability}`}
                          checked={!!on[m.capability]}
                          onCheckedChange={(checked) => setOn((prev) => ({ ...prev, [m.capability]: checked }))}
                          className="data-[state=checked]:bg-green-500"
                        />
                        <Label htmlFor={`module-${m.capability}`} className={on[m.capability] ? "text-green-700 font-medium" : "text-blue-500"}>
                          {on[m.capability] ? "Active" : "Read only"}
                        </Label>
                      </div>
                      <p className="text-xs text-slate-500">
                        Now: {currentLabel(m)}
                        {m.entitlement ? ` · since ${day(m.entitlement.startsOn)}` : ""}
                        {m.entitlement?.endsOn ? ` · ends ${day(m.entitlement.endsOn)}` : ""}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
            <CardFooter className="flex justify-end gap-3 border-t bg-slate-50/50 py-4">
              <Button
                type="button"
                disabled={changes.length === 0 || saveMutation.isPending}
                onClick={() => setDialogOpen(true)}
                className="flex items-center gap-2 bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white shadow-md"
              >
                <Save className="h-4 w-4" /> Save Changes
              </Button>
            </CardFooter>
          </Card>

          {history.length > 0 && (
            <Card className="border shadow-xl bg-white overflow-hidden">
              <CardHeader className="bg-gradient-to-r from-blue-50 to-white border-b">
                <CardTitle className="text-lg">Changes</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Module</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Reason</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell className="whitespace-nowrap">{day(c.at)}</TableCell>
                        <TableCell>{c.name}</TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            {c.fromStatus ? `${STATUS_LABEL[c.fromStatus] ?? c.fromStatus} → ` : ""}
                            {STATUS_LABEL[c.toStatus] ?? c.toStatus}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-slate-600">{c.reason}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <ModuleReasonDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title="Save module changes"
        description={
          <ul className="list-disc pl-5">
            {changes.map((c) => (
              <li key={c.capability}>{c.name}: {c.status === "active" ? "On" : "Off — it leaves their sidebar and nothing of it is reachable"}</li>
            ))}
          </ul>
        }
        pending={saveMutation.isPending}
        onConfirm={(reason) => saveMutation.mutate(reason)}
      />
    </div>
  );
}
