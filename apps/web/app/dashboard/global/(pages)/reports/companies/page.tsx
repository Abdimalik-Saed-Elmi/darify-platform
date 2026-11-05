"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable } from "@/components/ui/data-table";
import { apiFetch } from "@/lib/api";
import { 
  FileText, Download, Calendar, Building, DollarSign, 
  TrendingUp, BarChart3, Users, Plane, Activity,
  Eye, Filter, RefreshCw
} from "lucide-react";
import { motion } from "framer-motion";
import { 
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  LineChart as RechartsLineChart, Line, PieChart as RechartsPieChart, Pie, Cell,
  AreaChart, Area
} from "recharts";
import { DateInput } from "@/components/ui/date-input";

type CompanyReport = {
  companies: Array<{
    id: string;
    name: string;
    businessType?: string;
    isActive: boolean;
    metrics: {
      userCount: number;
      buildingCount: number;
      unitCount: number;
      propertyOwnerCount: number;
    };
  }>;
  summary: {
    totalCompanies: number;
    activeCompanies: number;
    inactiveCompanies: number;
    totalUsers: number;
    totalBuildings: number;
    totalUnits: number;
    totalPropertyOwners: number;
  };
};

type FinancialReport = {
  summary: {
    totalRevenue?: number;
    note?: string;
    confirmedRevenue?: number;
    pendingRevenue?: number;
    totalBookings?: number;
    confirmedBookings?: number;
    pendingBookings?: number;
    cancelledBookings?: number;
  };
  revenueByType?: Record<string, { count: number; revenue: number }>;
  revenueByCompany?: Array<{
    company: { id: string; name: string; type: string };
    count: number;
    revenue: number;
  }>;
  monthlyRevenue?: Array<{
    month: string;
    revenue: number;
    booking_count: number;
  }>;
};

type PerformanceReport = {
  performanceData: Array<{
    company: {
      id: string;
      name: string;
      businessType?: string;
      isActive: boolean;
    };
    metrics: {
      activeUsers: number;
      activeBuildings: number;
    };
  }>;
  systemMetrics: {
    totalCompanies: number;
  };
};

type SystemReport = {
  statistics: {
    totalCompanies: number;
    totalUsers: number;
    totalUnits: number;
    totalOwnerships: number;
    totalBuildings: number;
    activeCompanies: number;
    activeUsers: number;
    inactiveCompanies: number;
    inactiveUsers: number;
  };
  recentActivity?: {
    companies: Array<{
      id: string;
      name: string;
      businessType?: string;
      createdAt: string;
      isActive: boolean;
    }>;
  };
  systemHealth?: {
    databaseStatus: string;
    apiResponseTime: string;
    uptime: string;
    errorRate: string;
    activeConnections: number;
  };
  storageUsage?: {
    database: string;
    files: string;
    logs: string;
    total: string;
  };
  lastUpdated?: string;
};

export default function CompaniesReportPage() {
  const [activeTab, setActiveTab] = useState("companies");
  const [dateRange, setDateRange] = useState({
    startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    endDate: new Date().toISOString().split('T')[0],
  });
  const [companyType, setCompanyType] = useState<string>("all");
  const [status, setStatus] = useState<string>("all");

  // Fetch companies report
  const { data: companiesReport, isLoading: companiesLoading } = useQuery({
    queryKey: ["companies-report", dateRange, companyType, status],
    queryFn: async () => {
      const params = new URLSearchParams({
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        ...(companyType !== "all" && { companyType }),
        ...(status !== "all" && { status }),
      });
      
      const response = await apiFetch<CompanyReport>(`/api/v1/global/reports/companies?${params}`);
      if (!response.success) {
        throw new Error(response.error || "Failed to fetch companies report");
      }
      return response.data;
    },
  });

  // Fetch financial report
  const { data: financialReport, isLoading: financialLoading } = useQuery({
    queryKey: ["financial-report", dateRange],
    queryFn: async () => {
      const params = new URLSearchParams({
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
      });
      
      const response = await apiFetch<FinancialReport>(`/api/v1/global/reports/financial?${params}`);
      if (!response.success) {
        throw new Error(response.error || "Failed to fetch financial report");
      }
      return response.data;
    },
  });

  // Fetch performance report
  const { data: performanceReport, isLoading: performanceLoading } = useQuery({
    queryKey: ["performance-report", dateRange],
    queryFn: async () => {
      const params = new URLSearchParams({
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
      });
      
      const response = await apiFetch<PerformanceReport>(`/api/v1/global/reports/performance?${params}`);
      if (!response.success) {
        throw new Error(response.error || "Failed to fetch performance report");
      }
      return response.data;
    },
  });

  // Fetch system report
  const { data: systemReport, isLoading: systemLoading } = useQuery({
    queryKey: ["system-report"],
    queryFn: async () => {
      const response = await apiFetch<SystemReport>("/api/v1/global/reports/system");
      if (!response.success) {
        throw new Error(response.error || "Failed to fetch system report");
      }
      return response.data;
    },
  });

  const handleExport = async (reportType: string, format: string = 'json') => {
    try {
      const params = new URLSearchParams({
        reportType,
        format,
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
      });
      
      const response = await fetch(`/api/v1/global/reports/export?${params}`);
      
      if (!response.ok) {
        throw new Error('Export failed');
      }
      
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${reportType}_report_${dateRange.startDate}.${format}`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (error) {
      console.error('Export error:', error);
    }
  };

  const companyColumns = [
    {
      accessorKey: "name",
      header: "Company Name",
      cell: ({ row }: any) => (
        <div className="flex items-center gap-2">
          <Building className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium">{row.original.name}</span>
          <Badge variant="outline">{row.original.businessType ?? "—"}</Badge>
        </div>
      ),
    },
    {
      accessorKey: "metrics.unitCount",
      header: "Units",
      cell: ({ row }: any) => (
        <div className="flex items-center gap-1">
          <Calendar className="h-4 w-4 text-blue-500" />
          <span>{row.original.metrics.unitCount}</span>
        </div>
      ),
    },
    {
      accessorKey: "metrics.buildingCount",
      header: "Buildings",
      cell: ({ row }: any) => (
        <div className="flex items-center gap-1">
          <Building className="h-4 w-4 text-orange-500" />
          <span>{row.original.metrics.buildingCount}</span>
        </div>
      ),
    },
    {
      accessorKey: "metrics.propertyOwnerCount",
      header: "Property owners",
      cell: ({ row }: any) => (
        <div className="flex items-center gap-1">
          <Users className="h-4 w-4 text-emerald-600" />
          <span>{row.original.metrics.propertyOwnerCount}</span>
        </div>
      ),
    },
    {
      accessorKey: "metrics.userCount",
      header: "Users",
      cell: ({ row }: any) => (
        <div className="flex items-center gap-1">
          <Users className="h-4 w-4 text-purple-500" />
          <span>{row.original.metrics.userCount}</span>
        </div>
      ),
    },
    {
      accessorKey: "isActive",
      header: "Status",
      cell: ({ row }: any) => (
        <Badge variant={row.original.isActive ? "default" : "outline"}>
          {row.original.isActive ? "Active" : "Inactive"}
        </Badge>
      ),
    },
  ];

  return (
    <div className="flex flex-1 flex-col gap-4 p-4 pt-0">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Reports & Analytics</h2>
          <p className="text-muted-foreground">
            Comprehensive reports and analytics for your system
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => window.location.reload()}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Filter className="h-5 w-5" />
            Report Filters
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="space-y-2">
              <Label htmlFor="startDate">Start Date</Label>
              <DateInput
                id="startDate"
                value={dateRange.startDate}
                onChange={(e) => setDateRange(prev => ({ ...prev, startDate: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="endDate">End Date</Label>
              <DateInput
                id="endDate"
                value={dateRange.endDate}
                onChange={(e) => setDateRange(prev => ({ ...prev, endDate: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="companyType">Company Type</Label>
              <Select value={companyType} onValueChange={setCompanyType}>
                <SelectTrigger>
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="AIRLINE">Airline</SelectItem>
                  <SelectItem value="AGENCY">Agency</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="status">Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger>
                  <SelectValue placeholder="Select status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="true">Active</SelectItem>
                  <SelectItem value="false">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList className="grid grid-cols-4">
          <TabsTrigger value="companies">
            <Building className="h-4 w-4 mr-2" />
            Companies Report
          </TabsTrigger>
          <TabsTrigger value="financial">
            <DollarSign className="h-4 w-4 mr-2" />
            Financial Report
          </TabsTrigger>
          <TabsTrigger value="performance">
            <TrendingUp className="h-4 w-4 mr-2" />
            Performance Report
          </TabsTrigger>
          <TabsTrigger value="system">
            <Activity className="h-4 w-4 mr-2" />
            System Report
          </TabsTrigger>
        </TabsList>

        <TabsContent value="companies" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Companies Report</CardTitle>
                  <CardDescription>
                    Comprehensive overview of all companies and their performance
                  </CardDescription>
                </div>
                <Button onClick={() => handleExport('companies')}>
                  <Download className="h-4 w-4 mr-2" />
                  Export
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {companiesLoading ? (
                <div className="text-center p-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
                  <p className="text-muted-foreground mt-2">Loading companies report...</p>
                </div>
              ) : companiesReport ? (
                <div className="space-y-6">
                  {/* Summary Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <Card>
                      <CardContent className="p-6">
                        <div className="flex items-center">
                          <Building className="h-8 w-8 text-blue-500" />
                          <div className="ml-4">
                            <p className="text-sm font-medium text-muted-foreground">Total Companies</p>
                            <p className="text-2xl font-bold">{companiesReport.summary.totalCompanies}</p>
                            <p className="text-xs text-muted-foreground">
                              {companiesReport.summary.activeCompanies} active
                            </p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                    
                    <Card>
                      <CardContent className="p-6">
                        <div className="flex items-center">
                          <DollarSign className="h-8 w-8 text-green-500" />
                          <div className="ml-4">
                            <p className="text-sm font-medium text-muted-foreground">Total units</p>
                            <p className="text-2xl font-bold">{companiesReport.summary.totalUnits}</p>
                            <p className="text-xs text-muted-foreground">
                              {companiesReport.summary.totalPropertyOwners} property owners
                            </p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                    
                    <Card>
                      <CardContent className="p-6">
                        <div className="flex items-center">
                          <Users className="h-8 w-8 text-purple-500" />
                          <div className="ml-4">
                            <p className="text-sm font-medium text-muted-foreground">Total Users</p>
                            <p className="text-2xl font-bold">{companiesReport.summary.totalUsers}</p>
                            <p className="text-xs text-muted-foreground">
                              Across all companies
                            </p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                    
                    <Card>
                      <CardContent className="p-6">
                        <div className="flex items-center">
                          <Building className="h-8 w-8 text-orange-500" />
                          <div className="ml-4">
                            <p className="text-sm font-medium text-muted-foreground">Total buildings</p>
                            <p className="text-2xl font-bold">{companiesReport.summary.totalBuildings}</p>
                            <p className="text-xs text-muted-foreground">
                              Across all companies
                            </p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </div>

                  {/* Companies Table */}
                  <DataTable
                    columns={companyColumns}
                    data={companiesReport.companies}
                    searchColumn="name"
                  />
                </div>
              ) : (
                <div className="text-center p-8">
                  <Building className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
                  <h3 className="text-lg font-semibold mb-2">No Companies Data</h3>
                  <p className="text-muted-foreground">
                    No companies data available for the selected date range.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="financial" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Financial Report</CardTitle>
                  <CardDescription>
                    Revenue analysis and financial performance metrics
                  </CardDescription>
                </div>
                <Button onClick={() => handleExport('financial')}>
                  <Download className="h-4 w-4 mr-2" />
                  Export
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {financialLoading ? (
                <div className="text-center p-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
                  <p className="text-muted-foreground mt-2">Loading financial report...</p>
                </div>
              ) : financialReport ? (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <Card>
                      <CardContent className="p-6">
                        <div className="flex items-center">
                          <DollarSign className="h-8 w-8 text-green-500" />
                          <div className="ml-4">
                            <p className="text-sm font-medium text-muted-foreground">Total revenue (stub)</p>
                            <p className="text-2xl font-bold">
                              ${(financialReport.summary?.totalRevenue ?? 0).toLocaleString()}
                            </p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                    <Card>
                      <CardContent className="p-6">
                        <p className="text-sm text-muted-foreground">
                          {financialReport.summary?.note ??
                            "Financial KPIs will appear here when billing and expense models are connected."}
                        </p>
                      </CardContent>
                    </Card>
                  </div>

                  {/* Revenue Chart */}
                  {financialReport.monthlyRevenue && financialReport.monthlyRevenue.length > 0 && (
                    <Card>
                      <CardHeader>
                        <CardTitle>Monthly Revenue Trend</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="h-80">
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={financialReport.monthlyRevenue}>
                              <CartesianGrid strokeDasharray="3 3" />
                              <XAxis dataKey="month" />
                              <YAxis tickFormatter={(value) => `$${(value/1000)}k`} />
                              <Tooltip formatter={(value) => [`$${Number(value ?? 0).toLocaleString()}`, 'Revenue']} />
                              <Area 
                                type="monotone" 
                                dataKey="revenue" 
                                stroke="#8884d8" 
                                fill="#8884d8" 
                                fillOpacity={0.6}
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      </CardContent>
                    </Card>
                  )}
                </div>
              ) : (
                <div className="text-center p-8">
                  <DollarSign className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
                  <h3 className="text-lg font-semibold mb-2">No Financial Data</h3>
                  <p className="text-muted-foreground">
                    No financial data available for the selected date range.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="performance" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Performance Report</CardTitle>
                  <CardDescription>
                    Company performance metrics and growth analysis
                  </CardDescription>
                </div>
                <Button onClick={() => handleExport('performance')}>
                  <Download className="h-4 w-4 mr-2" />
                  Export
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {performanceLoading ? (
                <div className="text-center p-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
                  <p className="text-muted-foreground mt-2">Loading performance report...</p>
                </div>
              ) : performanceReport ? (
                <div className="space-y-6">
                  {/* Performance Summary */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <Card>
                      <CardContent className="p-6">
                        <div className="flex items-center">
                          <Building className="h-8 w-8 text-blue-500" />
                          <div className="ml-4">
                            <p className="text-sm font-medium text-muted-foreground">Total Companies</p>
                            <p className="text-2xl font-bold">{performanceReport.systemMetrics.totalCompanies}</p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </div>

                  {/* Top Performers */}
                  <Card>
                    <CardHeader>
                      <CardTitle>Top Performing Companies</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-4">
                        {performanceReport.performanceData.slice(0, 5).map((company, index) => (
                          <div key={company.company.id} className="flex items-center justify-between p-4 border rounded-lg">
                            <div className="flex items-center gap-4">
                              <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold">
                                {index + 1}
                              </div>
                              <div>
                                <h4 className="font-medium">{company.company.name}</h4>
                                <p className="text-sm text-muted-foreground">{company.company.businessType ?? "—"}</p>
                              </div>
                            </div>
                            <div className="text-right">
                              <p className="font-bold">{company.metrics.activeUsers} active users</p>
                              <p className="text-sm text-muted-foreground">
                                {company.metrics.activeBuildings} active buildings
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                </div>
              ) : (
                <div className="text-center p-8">
                  <TrendingUp className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
                  <h3 className="text-lg font-semibold mb-2">No Performance Data</h3>
                  <p className="text-muted-foreground">
                    No performance data available for the selected date range.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="system" className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>System Report</CardTitle>
                  <CardDescription>
                    System health, statistics, and recent activity
                  </CardDescription>
                </div>
                <Button onClick={() => handleExport('system')}>
                  <Download className="h-4 w-4 mr-2" />
                  Export
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {systemLoading ? (
                <div className="text-center p-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
                  <p className="text-muted-foreground mt-2">Loading system report...</p>
                </div>
              ) : systemReport ? (
                <div className="space-y-6">
                  {/* System Statistics */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <Card>
                      <CardContent className="p-6">
                        <div className="flex items-center">
                          <Building className="h-8 w-8 text-blue-500" />
                          <div className="ml-4">
                            <p className="text-sm font-medium text-muted-foreground">Total Companies</p>
                            <p className="text-2xl font-bold">{systemReport.statistics.totalCompanies}</p>
                            <p className="text-xs text-muted-foreground">
                              {systemReport.statistics.activeCompanies} active
                            </p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                    
                    <Card>
                      <CardContent className="p-6">
                        <div className="flex items-center">
                          <Users className="h-8 w-8 text-green-500" />
                          <div className="ml-4">
                            <p className="text-sm font-medium text-muted-foreground">Total Users</p>
                            <p className="text-2xl font-bold">{systemReport.statistics.totalUsers}</p>
                            <p className="text-xs text-muted-foreground">
                              {systemReport.statistics.activeUsers} active
                            </p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                    
                    <Card>
                      <CardContent className="p-6">
                        <div className="flex items-center">
                          <Calendar className="h-8 w-8 text-purple-500" />
                          <div className="ml-4">
                            <p className="text-sm font-medium text-muted-foreground">Total units</p>
                            <p className="text-2xl font-bold">{systemReport.statistics.totalUnits}</p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                    
                    <Card>
                      <CardContent className="p-6">
                        <div className="flex items-center">
                          <Plane className="h-8 w-8 text-orange-500" />
                          <div className="ml-4">
                            <p className="text-sm font-medium text-muted-foreground">Ownerships</p>
                            <p className="text-2xl font-bold">{systemReport.statistics.totalOwnerships}</p>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </div>

                  {systemReport.systemHealth && (
                  <Card>
                    <CardHeader>
                      <CardTitle>System Health</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
                        <div className="text-center">
                          <div className="w-12 h-12 mx-auto rounded-full bg-green-100 flex items-center justify-center mb-2">
                            <Activity className="h-6 w-6 text-green-600" />
                          </div>
                          <p className="text-sm font-medium">Database</p>
                          <Badge variant="default" className="mt-1">{systemReport.systemHealth.databaseStatus}</Badge>
                        </div>
                        
                        <div className="text-center">
                          <div className="w-12 h-12 mx-auto rounded-full bg-blue-100 flex items-center justify-center mb-2">
                            <BarChart3 className="h-6 w-6 text-blue-600" />
                          </div>
                          <p className="text-sm font-medium">API Response</p>
                          <p className="text-sm text-muted-foreground">{systemReport.systemHealth.apiResponseTime}</p>
                        </div>
                        
                        <div className="text-center">
                          <div className="w-12 h-12 mx-auto rounded-full bg-purple-100 flex items-center justify-center mb-2">
                            <TrendingUp className="h-6 w-6 text-purple-600" />
                          </div>
                          <p className="text-sm font-medium">Uptime</p>
                          <p className="text-sm text-muted-foreground">{systemReport.systemHealth.uptime}</p>
                        </div>
                        
                        <div className="text-center">
                          <div className="w-12 h-12 mx-auto rounded-full bg-red-100 flex items-center justify-center mb-2">
                            <Activity className="h-6 w-6 text-red-600" />
                          </div>
                          <p className="text-sm font-medium">Error Rate</p>
                          <p className="text-sm text-muted-foreground">{systemReport.systemHealth.errorRate}</p>
                        </div>
                        
                        <div className="text-center">
                          <div className="w-12 h-12 mx-auto rounded-full bg-orange-100 flex items-center justify-center mb-2">
                            <Users className="h-6 w-6 text-orange-600" />
                          </div>
                          <p className="text-sm font-medium">Connections</p>
                          <p className="text-sm text-muted-foreground">{systemReport.systemHealth.activeConnections}</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                  )}
                </div>
              ) : (
                <div className="text-center p-8">
                  <Activity className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
                  <h3 className="text-lg font-semibold mb-2">No System Data</h3>
                  <p className="text-muted-foreground">
                    No system data available at this time.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
