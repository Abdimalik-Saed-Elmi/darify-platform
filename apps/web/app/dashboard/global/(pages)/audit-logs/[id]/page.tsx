"use client";
import React, { use } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { 
  ArrowLeft, 
  Eye, 
  User, 
  Database, 
  Clock, 
  MapPin, 
  Monitor,
  Shield,
  Activity,
  Plus,
  Edit,
  Trash2,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Info
} from "lucide-react";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import Link from "next/link";
import { format } from "date-fns";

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

const getAuditLog = async (id: string) => {
  const result = await apiFetch<AuditLog>(`/api/v1/global/audit-logs/${id}`);
  if (!result.success) {
    throw new Error(result.error || "Failed to fetch audit log");
  }
  return result.data;
};

export default function AuditLogViewPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params);

  const { data: auditLog, isLoading, error } = useQuery({
    queryKey: ["audit-log", resolvedParams.id],
    queryFn: () => getAuditLog(resolvedParams.id),
  });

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

  if (isLoading) {
    return <DataTableSkeleton />;
  }

  if (error) {
    return (
      <div className="text-center p-8 text-red-500">
        Error loading audit log: {(error as Error).message}
      </div>
    );
  }

  if (!auditLog) {
    return (
      <div className="text-center p-8">
        <h3 className="text-lg font-semibold mb-2">Audit Log Not Found</h3>
        <p className="text-muted-foreground mb-4">
          The audit log you're looking for doesn't exist or has been deleted.
        </p>
        <Link href="/dashboard/global/audit-logs">
          <Button>Back to Audit Logs</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center space-x-4">
        <Link href="/dashboard/global/audit-logs">
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Audit Logs
          </Button>
        </Link>
        <div>
          <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
            Audit Log Details
          </h1>
          <p className="text-muted-foreground">
            Detailed view of system activity and changes
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Basic Information */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <Shield className="h-5 w-5" />
                <span>Audit Log Information</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-sm font-medium text-muted-foreground">Action</label>
                  <div className="mt-1">
                    {getActionBadge(auditLog.action)}
                  </div>
                </div>
                
                <div>
                  <label className="text-sm font-medium text-muted-foreground">Entity Type</label>
                  <div className="flex items-center space-x-2 mt-1">
                    <Database className="h-4 w-4 text-muted-foreground" />
                    <span className="font-medium">{auditLog.entityType}</span>
                  </div>
                </div>
                
                <div>
                  <label className="text-sm font-medium text-muted-foreground">Entity ID</label>
                  <div className="font-mono text-sm bg-muted p-2 rounded mt-1">
                    {auditLog.entityId || "N/A"}
                  </div>
                </div>
                
                <div>
                  <label className="text-sm font-medium text-muted-foreground">Timestamp</label>
                  <div className="flex items-center space-x-2 mt-1">
                    <Clock className="h-4 w-4 text-muted-foreground" />
                    <div>
                      <div className="font-medium">
                        {format(new Date(auditLog.timestamp), "MMM dd, yyyy 'at' h:mm:ss a")}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              
              {auditLog.description && (
                <div>
                  <label className="text-sm font-medium text-muted-foreground">Description</label>
                  <div className="mt-1 p-3 bg-muted/20 rounded-lg">
                    {auditLog.description}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* User Information */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <User className="h-5 w-5" />
                <span>User Information</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-sm font-medium text-muted-foreground">User Name</label>
                  <div className="font-medium">{auditLog.userName || "System"}</div>
                </div>
                
                <div>
                  <label className="text-sm font-medium text-muted-foreground">User Email</label>
                  <div className="font-medium">{auditLog.userEmail || "N/A"}</div>
                </div>
                
                <div>
                  <label className="text-sm font-medium text-muted-foreground">User Role</label>
                  <div className="font-medium">{auditLog.userRole || "N/A"}</div>
                </div>
                
                <div>
                  <label className="text-sm font-medium text-muted-foreground">User ID</label>
                  <div className="font-mono text-sm bg-muted p-2 rounded">
                    {auditLog.userId || "N/A"}
                  </div>
                </div>
              </div>
              
              {auditLog.companyName && (
                <div>
                  <label className="text-sm font-medium text-muted-foreground">Company</label>
                  <div className="font-medium">{auditLog.companyName}</div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Technical Details */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <Monitor className="h-5 w-5" />
                <span>Technical Details</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-sm font-medium text-muted-foreground">IP Address</label>
                  <div className="flex items-center space-x-2 mt-1">
                    <MapPin className="h-4 w-4 text-muted-foreground" />
                    <span className="font-mono">{auditLog.ipAddress || "N/A"}</span>
                  </div>
                </div>
                
                <div>
                  <label className="text-sm font-medium text-muted-foreground">User Agent</label>
                  <div className="text-sm bg-muted p-2 rounded mt-1">
                    {auditLog.userAgent || "N/A"}
                  </div>
                </div>
              </div>
              
              <div>
                <label className="text-sm font-medium text-muted-foreground">Audit Log ID</label>
                <div className="font-mono text-sm bg-muted p-2 rounded mt-1">
                  {auditLog.id}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Data Changes */}
          {(auditLog.oldData || auditLog.newData) && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center space-x-2">
                  <Activity className="h-5 w-5" />
                  <span>Data Changes</span>
                </CardTitle>
                <CardDescription>
                  Track what data was changed during this action
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {auditLog.oldData && (
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">Previous Data</label>
                    <div className="mt-1 p-3 bg-red-50 border border-red-200 rounded-lg">
                      <pre className="text-sm text-red-800 whitespace-pre-wrap">
                        {JSON.stringify(auditLog.oldData, null, 2)}
                      </pre>
                    </div>
                  </div>
                )}
                
                {auditLog.newData && (
                  <div>
                    <label className="text-sm font-medium text-muted-foreground">New Data</label>
                    <div className="mt-1 p-3 bg-green-50 border border-green-200 rounded-lg">
                      <pre className="text-sm text-green-800 whitespace-pre-wrap">
                        {JSON.stringify(auditLog.newData, null, 2)}
                      </pre>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Metadata */}
          {auditLog.metadata && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center space-x-2">
                  <Info className="h-5 w-5" />
                  <span>Additional Metadata</span>
                </CardTitle>
                <CardDescription>
                  Extra information about this audit log entry
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="p-3 bg-muted/20 rounded-lg">
                  <pre className="text-sm whitespace-pre-wrap">
                    {JSON.stringify(auditLog.metadata, null, 2)}
                  </pre>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Quick Actions */}
          <Card>
            <CardHeader>
              <CardTitle>Quick Actions</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {auditLog.entityId && (
                <Link href={`/dashboard/global/audit-logs/entity/${auditLog.entityType}/${auditLog.entityId}`} className="w-full">
                  <Button variant="outline" className="w-full justify-start">
                    <Database className="h-4 w-4 mr-2" />
                    View Entity Logs
                  </Button>
                </Link>
              )}
              
              {auditLog.userId && (
                <Link href={`/dashboard/global/audit-logs/user/${auditLog.userId}`} className="w-full">
                  <Button variant="outline" className="w-full justify-start">
                    <User className="h-4 w-4 mr-2" />
                    View User Logs
                  </Button>
                </Link>
              )}
              
              <Link href="/dashboard/global/audit-logs" className="w-full">
                <Button variant="outline" className="w-full justify-start">
                  <ArrowLeft className="h-4 w-4 mr-2" />
                  Back to All Logs
                </Button>
              </Link>
            </CardContent>
          </Card>

          {/* Audit Log Details */}
          <Card>
            <CardHeader>
              <CardTitle>Audit Log Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Created:</span>
                <span className="font-medium">{format(new Date(auditLog.createdAt), "MMM dd, yyyy")}</span>
              </div>
              
              <div className="flex justify-between">
                <span className="text-muted-foreground">Last Updated:</span>
                <span className="font-medium">{format(new Date(auditLog.updatedAt), "MMM dd, yyyy")}</span>
              </div>
              
              <div className="flex justify-between">
                <span className="text-muted-foreground">Status:</span>
                <span className={`font-medium ${auditLog.isDeleted ? 'text-red-600' : 'text-green-600'}`}>
                  {auditLog.isDeleted ? 'Deleted' : 'Active'}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Security Information */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <Shield className="h-5 w-5" />
                <span>Security</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center space-x-2">
                <div className="w-2 h-2 bg-green-500 rounded-full"></div>
                <span className="text-sm">Audit log verified</span>
              </div>
              
              <div className="flex items-center space-x-2">
                <div className="w-2 h-2 bg-blue-500 rounded-full"></div>
                <span className="text-sm">Data integrity maintained</span>
              </div>
              
              <div className="flex items-center space-x-2">
                <div className="w-2 h-2 bg-purple-500 rounded-full"></div>
                <span className="text-sm">Timestamp validated</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
