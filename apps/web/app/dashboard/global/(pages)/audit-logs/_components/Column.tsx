"use client";
import { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MoreHorizontal, Eye, Plus, Edit, Trash2, CheckCircle, XCircle, User, Database, Clock } from "lucide-react";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import Link from "next/link";
import { format } from "date-fns";

export type AuditLog = {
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
};

export const Columns: ColumnDef<AuditLog>[] = [
    {
        accessorKey: "action",
        header: "Action",
        cell: ({ row }) => {
            const action = row.getValue("action") as string;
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
            return getActionBadge(action);
        },
    },
    {
        accessorKey: "entityType",
        header: "Entity",
        cell: ({ row }) => {
            const entityType = row.getValue("entityType") as string;
            return (
                <div className="flex items-center space-x-2">
                    <Database className="h-4 w-4 text-muted-foreground" />
                    <span className="font-medium">{entityType}</span>
                </div>
            );
        },
    },
    {
        accessorKey: "description",
        header: "Description",
        cell: ({ row }) => {
            const description = row.getValue("description") as string;
            return (
                <div className="max-w-xs truncate" title={description}>
                    {description || "No description"}
                </div>
            );
        },
    },
    {
        accessorKey: "userName",
        header: "User",
        cell: ({ row }) => {
            const userName = row.getValue("userName") as string;
            const userEmail = row.original.userEmail;
            const userRole = row.original.userRole;
            return (
                <div className="flex items-center space-x-2">
                    <User className="h-4 w-4 text-muted-foreground" />
                    <div>
                        <div className="font-medium">{userName || "System"}</div>
                        {userEmail && (
                            <div className="text-xs text-muted-foreground">{userEmail}</div>
                        )}
                        {userRole && (
                            <div className="text-xs text-muted-foreground">{userRole}</div>
                        )}
                    </div>
                </div>
            );
        },
    },
    {
        accessorKey: "entityId",
        header: "Entity ID",
        cell: ({ row }) => {
            const entityId = row.getValue("entityId") as string;
            return (
                <div className="font-mono text-sm">
                    {entityId ? entityId.substring(0, 8) + "..." : "N/A"}
                </div>
            );
        },
    },
    {
        accessorKey: "ipAddress",
        header: "IP Address",
        cell: ({ row }) => {
            const ipAddress = row.getValue("ipAddress") as string;
            return (
                <div className="text-sm text-muted-foreground">
                    {ipAddress || "N/A"}
                </div>
            );
        },
    },
    {
        accessorKey: "timestamp",
        header: "Timestamp",
        cell: ({ row }) => {
            const timestamp = row.getValue("timestamp") as string;
            return (
                <div className="flex items-center space-x-2">
                    <Clock className="h-4 w-4 text-muted-foreground" />
                    <div>
                        <div className="text-sm font-medium">
                            {format(new Date(timestamp), "MMM dd, yyyy")}
                        </div>
                        <div className="text-xs text-muted-foreground">
                            {format(new Date(timestamp), "h:mm:ss a")}
                        </div>
                    </div>
                </div>
            );
        },
    },
    {
        id: "actions",
        cell: ({ row }) => {
            const auditLog = row.original;

            return (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" className="h-8 w-8 p-0">
                            <span className="sr-only">Open menu</span>
                            <MoreHorizontal className="h-4 w-4" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuLabel>Actions</DropdownMenuLabel>
                        <DropdownMenuItem asChild>
                            <Link href={`/dashboard/global/audit-logs/${auditLog.id}`}>
                                <Eye className="mr-2 h-4 w-4" />
                                View Details
                            </Link>
                        </DropdownMenuItem>
                        {auditLog.entityId && (
                            <DropdownMenuItem asChild>
                                <Link href={`/dashboard/global/audit-logs/entity/${auditLog.entityType}/${auditLog.entityId}`}>
                                    <Database className="mr-2 h-4 w-4" />
                                    View Entity Logs
                                </Link>
                            </DropdownMenuItem>
                        )}
                        {auditLog.userId && (
                            <DropdownMenuItem asChild>
                                <Link href={`/dashboard/global/audit-logs/user/${auditLog.userId}`}>
                                    <User className="mr-2 h-4 w-4" />
                                    View User Logs
                                </Link>
                            </DropdownMenuItem>
                        )}
                    </DropdownMenuContent>
                </DropdownMenu>
            );
        },
    },
];

export const filterOptions = {
    action: [
        { label: "All Actions", value: "all" },
        { label: "Create", value: "CREATE" },
        { label: "Update", value: "UPDATE" },
        { label: "Delete", value: "DELETE" },
        { label: "Login", value: "LOGIN" },
        { label: "Logout", value: "LOGOUT" },
    ],
    entityType: [
        { label: "All Entities", value: "all" },
        { label: "User", value: "USER" },
        { label: "Booking", value: "BOOKING" },
        { label: "Ticket", value: "TICKET" },
        { label: "System Fee", value: "SYSTEM_FEE" },
        { label: "Passenger", value: "PASSENGER" },
        { label: "Flight", value: "FLIGHT" },
    ]
};
