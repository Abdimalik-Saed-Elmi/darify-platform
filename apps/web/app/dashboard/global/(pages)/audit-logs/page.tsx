"use client";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataTable } from "@/components/ui/data-table";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import { 
  Eye, 
  Filter, 
  Search, 
  Calendar,
  User,
  Activity,
  Database,
  Clock,
  Shield,
  AlertTriangle,
  CheckCircle,
  XCircle,
  Edit,
  Trash2,
  Plus,
  Download
} from "lucide-react";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import Link from "next/link";
import { format } from "date-fns";
import { Columns } from "./_components/Column";
import { DateInput } from "@/components/ui/date-input";

interface AuditLog {
  id: string;
  action: string;
  entityType: string;
  entityId?: string;
  oldData?: any;
  newData?: any;
  description?: string;
  ipAddress?: string;
  userAgent?: string;
  userId?: string;
  userName?: string;
  userEmail?: string;
  userRole?: string;
  companyId?: string;
  companyName?: string;
  metadata?: any;
  timestamp: string;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}

interface AuditLogStats {
  totalLogs: number;
  recentActivity: number;
  actionStats: Array<{
    action: string;
    count: number;
  }>;
  entityTypeStats: Array<{
    entityType: string;
    count: number;
  }>;
  topUsers: Array<{
    userId: string;
    userName: string;
    count: number;
  }>;
}

const getAuditLogs = async (params: any) => {
  const queryParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value && value !== "all") queryParams.append(key, value.toString());
  });
  
  const result = await apiFetch<{ data: AuditLog[]; pagination: any }>(`/api/v1/global/audit-logs?${queryParams}`);
  if (!result.success) {
    throw new Error(result.error || "Failed to fetch audit logs");
  }
  return result;
};

const getAuditLogStats = async () => {
  const result = await apiFetch<AuditLogStats>("/api/v1/global/audit-logs/stats");
  if (!result.success) {
    throw new Error(result.error || "Failed to fetch audit log statistics");
  }
  return result.data;
};

export default function AuditLogsPage() {
  const [filters, setFilters] = useState({
    action: "all",
    entityType: "all",
    search: "",
    startDate: "",
    endDate: "",
    page: 1,
    limit: 20,
  });

  const { data: auditLogsData, isLoading, error } = useQuery({
    queryKey: ["audit-logs", filters],
    queryFn: () => getAuditLogs(filters),
  });

  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ["audit-log-stats"],
    queryFn: getAuditLogStats,
  });

  const auditLogs: AuditLog[] = (auditLogsData as any)?.data || [];
  const pagination = auditLogsData?.pagination;

  const handleFilterChange = (key: string, value: string) => {
    setFilters(prev => ({ ...prev, [key]: value, page: 1 }));
  };

  const getActionBadge = (action: string) => {
    switch (action) {
      case "CREATE":
        return <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200"><Plus className="h-3 w-3 mr-1" />Create</Badge>;
      case "UPDATE":
        return <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200"><Edit className="h-3 w-3 mr-1" />Update</Badge>;
      case "DELETE":
        return <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200"><Trash2 className="h-3 w-3 mr-1" />Delete</Badge>;
      case "LOGIN":
        return <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200"><CheckCircle className="h-3 w-3 mr-1" />Login</Badge>;
      case "LOGOUT":
        return <Badge variant="outline" className="bg-gray-50 text-gray-700 border-gray-200"><XCircle className="h-3 w-3 mr-1" />Logout</Badge>;
      default:
        return <Badge variant="outline">{action}</Badge>;
    }
  };

  if (error) {
    return (
      <div className="text-center p-8 text-red-500">
        Error loading audit logs: {(error as Error).message}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
            Audit Logs
          </h1>
          <p className="text-muted-foreground">
            Track and monitor all system activities and changes
          </p>
        </div>
        
        <div className="flex space-x-3">
          <Button variant="outline" className="text-green-600 hover:text-green-700">
            <Download className="h-4 w-4 mr-2" />
            Export Logs
          </Button>
        </div>
      </div>

      {/* Statistics Cards */}
      {!statsLoading && stats && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total Logs</CardTitle>
              <Database className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stats.totalLogs.toLocaleString()}</div>
              <p className="text-xs text-muted-foreground">
                All time audit logs
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Recent Activity</CardTitle>
              <Activity className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stats.recentActivity}</div>
              <p className="text-xs text-muted-foreground">
                Last 24 hours
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Top Action</CardTitle>
              <Shield className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stats.actionStats[0]?.action || "N/A"}</div>
              <p className="text-xs text-muted-foreground">
                {stats.actionStats[0]?.count || 0} occurrences
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Active Users</CardTitle>
              <User className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{stats.topUsers.length}</div>
              <p className="text-xs text-muted-foreground">
                Users with activity
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center space-x-2">
            <Filter className="h-5 w-5" />
            <span>Filters</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
            <div className="space-y-2">
              <Label htmlFor="action">Action</Label>
              <Select value={filters.action} onValueChange={(value) => handleFilterChange("action", value)}>
                <SelectTrigger>
                  <SelectValue placeholder="All actions" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Actions</SelectItem>
                  <SelectItem value="CREATE">Create</SelectItem>
                  <SelectItem value="UPDATE">Update</SelectItem>
                  <SelectItem value="DELETE">Delete</SelectItem>
                  <SelectItem value="LOGIN">Login</SelectItem>
                  <SelectItem value="LOGOUT">Logout</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="entityType">Entity Type</Label>
              <Select value={filters.entityType} onValueChange={(value) => handleFilterChange("entityType", value)}>
                <SelectTrigger>
                  <SelectValue placeholder="All entities" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Entities</SelectItem>
                  <SelectItem value="USER">User</SelectItem>
                  <SelectItem value="BOOKING">Booking</SelectItem>
                  <SelectItem value="TICKET">Ticket</SelectItem>
                  <SelectItem value="SYSTEM_FEE">System Fee</SelectItem>
                  <SelectItem value="PASSENGER">Passenger</SelectItem>
                  <SelectItem value="FLIGHT">Flight</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="startDate">Start Date</Label>
              <DateInput
                id="startDate"
                value={filters.startDate}
                onChange={(e) => handleFilterChange("startDate", e.target.value)}
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="endDate">End Date</Label>
              <DateInput
                id="endDate"
                value={filters.endDate}
                onChange={(e) => handleFilterChange("endDate", e.target.value)}
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="search">Search</Label>
              <div className="relative">
                <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  id="search"
                  placeholder="Search logs..."
                  value={filters.search}
                  onChange={(e) => handleFilterChange("search", e.target.value)}
                  className="pl-10"
                />
              </div>
            </div>
            
            <div className="space-y-2">
              <Label>&nbsp;</Label>
            <Button 
              onClick={() => setFilters({ action: "all", entityType: "all", search: "", startDate: "", endDate: "", page: 1, limit: 20 })}
              variant="outline" 
              className="w-full"
            >
              Clear Filters
            </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Audit Logs Table */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center space-x-2">
            <Shield className="h-5 w-5" />
            <span>Audit Logs</span>
          </CardTitle>
          <CardDescription>
            Complete audit trail of all system activities
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <DataTableSkeleton />
          ) : auditLogs.length === 0 ? (
            <div className="text-center py-8">
              <Shield className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-semibold mb-2">No Audit Logs</h3>
              <p className="text-muted-foreground">
                No audit logs found matching your criteria
              </p>
            </div>
          ) : (
            <DataTable
              columns={Columns}
              data={auditLogs}
              hideToolbar
              hidePagination
              externalPagination={{
                pageIndex: Math.max(0, (pagination?.page ?? filters.page) - 1),
                pageSize: pagination?.limit ?? filters.limit,
              }}
            />
          )}
        </CardContent>
      </Card>

      {pagination && pagination.totalPages > 1 && (
        <DataTablePaginationControls
          pageIndex={pagination.page - 1}
          pageSize={pagination.limit}
          pageCount={pagination.totalPages}
          totalRows={pagination.totalItems}
          onPageChange={(next) =>
            setFilters((prev) => ({ ...prev, page: next + 1 }))
          }
          showPageSize={false}
        />
      )}
    </div>
  );
}
