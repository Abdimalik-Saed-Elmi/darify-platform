"use client";

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import Link from "next/link";
import { withImageCacheBust } from "@/lib/image-cache-bust";
import { CompanyThemeDots } from "./CompanyThemeDots";
import {
  Eye,
  Edit,
  Building2,
  Plane,
  Mail,
  Phone,
  User,
  Globe,
  MapPin,
  CheckCircle,
  XCircle,
  MoreHorizontal,
  Star,
  TrendingUp,
  Users,
  Layers,
  Calendar,
  Filter,
  Shield
} from "lucide-react";

// Export the Company type that's compatible with existing components
export type Company = {
  id: string;
  name: string;
  code?: string;
  email: string;
  phone?: string;
  logo?: string;
  logoUrl?: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
  /**
   * The client's own dashboard colours. `GET /company/get` returns the Company record whole, so
   * these two have always been on the row; they were only never shown. One source for both (the
   * owner, 18 November 2026, 21:10 §3) - no colours route was added for this list.
   */
  primaryColor?: string | null;
  secondaryColor?: string | null;
  users?: any[];
  branches?: any[];
  buildings?: { units?: { id: string }[] }[];
  documents?: any[];
  units?: { id: string }[];
};

// Custom filter function for boolean values
export const booleanFilterFn: FilterFn<any> = (row, columnId, filterValue) => {
  // If there's no filter, show all rows
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) {
    return true;
  }

  // Get the value from the row
  const value = row.getValue(columnId);

  // Check if values match (strict boolean comparison)
  if (typeof value === 'boolean' && typeof filterValue[0] === 'boolean') {
    return value === filterValue[0];
  }

  // Convert to boolean if needed
  const boolValue = value === true || value === 'true' || value === 1 || value === '1';
  const boolFilter = filterValue[0] === true || filterValue[0] === 'true';

  return boolValue === boolFilter;
};

// Define filter options for the data table
export const filterOptions: Record<string, { label: string, value: string }[]> = {
  "isActive": [
    { label: "Active", value: "true" },
    { label: "Inactive", value: "false" },
  ]
};

// Helper function to get company initials
const getCompanyInitials = (name: string) => {
  return name
    .split(' ')
    .map(word => word.charAt(0))
    .join('')
    .toUpperCase()
    .slice(0, 2);
};

// Create columns with callbacks for actions
export const Columns: ColumnDef<Company>[] = [
  {
    accessorKey: "name",
    header: "Company",
    cell: ({ row }) => {
      const company = row.original;
      const initials = getCompanyInitials(company.name);

      return (
        <div className="flex items-center space-x-3 min-w-[230px] max-w-[300px]">
          <div className="relative flex-shrink-0">
            <Avatar className="h-10 w-10 ring-2 ring-white shadow-lg">
              <AvatarImage
                src={withImageCacheBust(
                  company.logoUrl || company.logo,
                  company.updatedAt,
                )}
                alt={company.name}
              />
              <AvatarFallback className="bg-gradient-to-br from-blue-500 to-indigo-600 text-white font-bold text-sm">
                {initials}
              </AvatarFallback>
            </Avatar>
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center space-x-2">
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <h3 className="text-sm font-semibold text-gray-900 truncate group-hover:text-blue-600 transition-colors cursor-help">
                      {company.name}
                    </h3>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="bg-gray-900 text-white max-w-[200px]">
                    <p className="break-words">{company.name}</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
              {company.isActive && (
                <div className="flex items-center flex-shrink-0">
                  <CheckCircle className="h-3 w-3 text-emerald-500 fill-current" />
                </div>
              )}
            </div>
            <div className="flex items-center space-x-2 mt-1">
              <span className="text-xs text-gray-500 font-mono truncate">{company.code || company.id?.slice(0, 8)}</span>
              {/* The client's own dashboard colours, read off the two fields this row already carries. */}
              <CompanyThemeDots
                primaryColor={company.primaryColor}
                secondaryColor={company.secondaryColor}
              />
            </div>
          </div>
        </div>
      );
    },
  },
  {
    accessorKey: "email",
    header: "Email",
    cell: ({ row }) => {
      const email = row.getValue("email") as string;
      return (
        <div className="flex items-center space-x-2 min-w-[150px] max-w-[220px]">
          <div className="p-1 bg-blue-100 rounded-md flex-shrink-0">
            <Mail className="h-3 w-3 text-blue-600" />
          </div>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="text-sm text-gray-700 truncate cursor-help">{email}</span>
              </TooltipTrigger>
              <TooltipContent side="top" className="bg-gray-900 text-white max-w-[250px]">
                <p className="break-words">{email}</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      );
    },
  },
  {
    accessorKey: "users",
    header: "Users",
    cell: ({ row }) => {
      const users = (row.getValue("users") as any[]) || [];
      const userCount = users.length;
      return (
        <div className="flex items-center space-x-2 min-w-[64px]">
          <div className="p-1.5 rounded-lg bg-yellow-100">
            <Users className="h-3 w-3 text-yellow-600" />
          </div>
          <span className="text-sm font-medium text-gray-900">{userCount}</span>
        </div>
      );
    },
  },
  {
    accessorKey: "branches",
    header: "Buildings",
    cell: ({ row }) => {
      const company = row.original as Company;
      const branchCount =
        (company.branches?.length ?? company.buildings?.length ?? 0);
      return (
        <div className="flex items-center space-x-2 min-w-[64px]">
          <div className="p-1.5 rounded-lg bg-purple-100">
            <Building2 className="h-3 w-3 text-purple-600" />
          </div>
          <span className="text-sm font-medium text-gray-900">{branchCount}</span>
        </div>
      );
    },
  },
  {
    id: "unitsCount",
    header: "Units",
    cell: ({ row }) => {
      const company = row.original as Company;
      const unitCount =
        company.units?.length ??
        (company.buildings ?? []).reduce((s, b) => s + (b.units?.length ?? 0), 0);
      return (
        <div className="flex items-center space-x-2 min-w-[64px]">
          <div className="p-1.5 rounded-lg bg-emerald-100">
            <Layers className="h-3 w-3 text-emerald-600" />
          </div>
          <span className="text-sm font-medium text-gray-900">{unitCount}</span>
        </div>
      );
    },
  },
  {
    id: "isActive",
    accessorKey: "isActive",
    header: () => (
      <div className="flex items-center space-x-2">
        <span>Status</span>
        <Filter className="h-3 w-3 text-gray-400" />
      </div>
    ),
    enableColumnFilter: true,
    cell: ({ row }) => {
      const isActive = row.getValue("isActive") as boolean;
      return (
        <div className="flex items-center space-x-2 min-w-[104px]">
          <div className={`flex items-center space-x-2 px-2 py-1.5 rounded-full ${isActive
              ? 'bg-gradient-to-r from-emerald-50 to-green-50 border border-emerald-200'
              : 'bg-gradient-to-r from-red-50 to-pink-50 border border-red-200'
            }`}>
            {isActive ? (
              <CheckCircle className="h-3.5 w-3.5 text-emerald-600 flex-shrink-0" />
            ) : (
              <XCircle className="h-3.5 w-3.5 text-red-600 flex-shrink-0" />
            )}
            <span className={`text-xs font-medium ${isActive ? 'text-emerald-700' : 'text-red-700'
              }`}>
              {isActive ? "Active" : "Inactive"}
            </span>
          </div>
          {isActive && (
            <div className="flex items-center space-x-1 flex-shrink-0">
              <TrendingUp className="h-3 w-3 text-emerald-600" />
              <span className="text-xs text-emerald-600 font-medium">Live</span>
            </div>
          )}
        </div>
      );
    },
    filterFn: (row, columnId, filterValue) => {
      // No filter means show all rows
      if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) {
        return true;
      }

      // Get the actual value from the row (should be a boolean)
      const rowValue = row.getValue(columnId) as boolean;

      // Convert filter value to boolean (handles "true"/"false" strings)
      const filterStr = String(filterValue[0]).toLowerCase();
      const targetBool = filterStr === "true";

      // Direct boolean comparison
      return rowValue === targetBool;
    },
  },
  {
    id: "actions",
    header: "Actions",
    cell: ({ row }) => {
      const company = row.original;
      return (
        <div className="flex items-center space-x-1 min-w-[100px]">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  asChild
                  className="h-8 w-8 p-0 hover:bg-blue-50 hover:scale-105 transition-all duration-200 group"
                >
                  <Link href={`/dashboard/global/companies/${row.original.id}`}>
                    <div className="p-1 bg-blue-100 rounded-md group-hover:bg-blue-200 transition-colors">
                      <Eye className="h-3.5 w-3.5 text-blue-600" />
                    </div>
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="bg-gray-900 text-white">
                <p>View Details</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>

          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  asChild
                  className="h-8 w-8 p-0 hover:bg-emerald-50 hover:scale-105 transition-all duration-200 group"
                >
                  <Link href={`/dashboard/global/companies/${row.original.id}/edit`}>
                    <div className="p-1 bg-emerald-100 rounded-md group-hover:bg-emerald-200 transition-colors">
                      <Edit className="h-3.5 w-3.5 text-emerald-600" />
                    </div>
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="bg-gray-900 text-white">
                <p>Edit Company</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>

          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0 hover:bg-gray-50 hover:scale-105 transition-all duration-200 group"
                >
                  <div className="p-1 bg-gray-100 rounded-md group-hover:bg-gray-200 transition-colors">
                    <MoreHorizontal className="h-3.5 w-3.5 text-gray-600" />
                  </div>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="bg-gray-900 text-white">
                <p>More Options</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      );
    },
  },
];
