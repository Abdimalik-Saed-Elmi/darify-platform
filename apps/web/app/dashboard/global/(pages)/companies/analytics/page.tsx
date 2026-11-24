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
  Building, DollarSign, TrendingUp, BarChart3, Users, 
  Calendar, Activity, Download, RefreshCw, Filter,
  Plane, MapPin, Clock, Target, Zap
} from "lucide-react";
import { motion } from "framer-motion";
import { 
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  LineChart as RechartsLineChart, Line, PieChart as RechartsPieChart, Pie, Cell,
  AreaChart, Area, ScatterChart, Scatter
} from "recharts";
import { DateInput } from "@/components/ui/date-input";

type CompanyAnalytics = {
  companies: Array<{
    id: string;
    name: string;
    type: string;
    isActive: boolean;
    metrics: {
      totalRevenue: number;
      totalBookings: number;
      avgBookingValue: number;
      userCount: number;
      branchCount: number;
      bookingCount: number;
      propertyOwnerCount: number;
      flightCount: number;
      aircraftCount: number;
      conversionRate: number;
      growthRate: number;
    };
  }>;
  summary: {
    totalCompanies: number;
    activeCompanies: number;
    inactiveCompanies: number;
    totalRevenue: number;
    totalBookings: number;
    totalUsers: number;
    totalBranches: number;
    avgConversionRate: number;
    avgGrowthRate: number;
  };
  trends: {
    monthlyRevenue: Array<{
      month: string;
      revenue: number;
      bookings: number;
    }>;
    companyGrowth: Array<{
      month: string;
      airlines: number;
      agencies: number;
      total: number;
    }>;
    performanceMetrics: Array<{
      companyId: string;
      companyName: string;
      revenue: number;
      bookings: number;
      conversionRate: number;
    }>;
  };
};

export default function CompanyAnalyticsPage() {
  const [activeTab, setActiveTab] = useState("overview");
  const [dateRange, setDateRange] = useState({
    startDate: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    endDate: new Date().toISOString().split('T')[0],
  });
  const [companyType, setCompanyType] = useState<string>("all");
  const [status, setStatus] = useState<string>("all");

  // Fetch company analytics
  const { data: analytics, isLoading, error } = useQuery({
    queryKey: ["company-analytics", dateRange, companyType, status],
    queryFn: async () => {
      const params = new URLSearchParams({
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        ...(companyType !== "all" && { companyType }),
        ...(status !== "all" && { status }),
      });
      
      const response = await apiFetch<CompanyAnalytics>(`/api/v1/global/company/analytics?${params}`);
      if (!response.success) {
        throw new Error(response.error || "Failed to fetch company analytics");
      }
      return response.data;
    },
  });

  const handleExport = async () => {
    try {
      const params = new URLSearchParams({
        reportType: 'company-analytics',
        format: 'json',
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
      a.download = `company_analytics_${dateRange.startDate}.json`;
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
          <Badge variant="outline">{row.original.type}</Badge>
        </div>
      ),
    },
    {
      accessorKey: "metrics.totalRevenue",
      header: "Revenue",
      cell: ({ row }: any) => (
        <div className="flex items-center gap-1">
          <DollarSign className="h-4 w-4 text-green-500" />
          <span className="font-medium">${row.original.metrics.totalRevenue.toLocaleString()}</span>
        </div>
      ),
    },
    {
      accessorKey: "metrics.totalBookings",
      header: "Bookings",
      cell: ({ row }: any) => (
        <div className="flex items-center gap-1">
          <Calendar className="h-4 w-4 text-blue-500" />
          <span>{row.original.metrics.totalBookings}</span>
        </div>
      ),
    },
    {
      accessorKey: "metrics.conversionRate",
      header: "Conversion Rate",
      cell: ({ row }: any) => (
        <div className="flex items-center gap-1">
          <Target className="h-4 w-4 text-purple-500" />
          <span>{row.original.metrics.conversionRate.toFixed(1)}%</span>
        </div>
      ),
    },
    {
      accessorKey: "metrics.growthRate",
      header: "Growth Rate",
      cell: ({ row }: any) => (
        <div className="flex items-center gap-1">
          <TrendingUp className="h-4 w-4 text-orange-500" />
          <span className={row.original.metrics.growthRate >= 0 ? "text-green-600" : "text-red-600"}>
            {row.original.metrics.growthRate.toFixed(1)}%
          </span>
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

  if (isLoading) {
    return (
      <div className="flex flex-1 flex-col gap-4 p-4 pt-0">
        <div className="text-center p-8">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
          <p className="text-muted-foreground mt-2">Loading company analytics...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-1 flex-col gap-4 p-4 pt-0">
        <div className="text-center p-8">
          <Activity className="mx-auto h-12 w-12 text-red-500 mb-4" />
          <h3 className="text-lg font-semibold mb-2">Error Loading Analytics</h3>
          <p className="text-muted-foreground mb-4">
            {(error as Error).message}
          </p>
          <Button onClick={() => window.location.reload()}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Retry
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-4 pt-0">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Company Analytics</h2>
          <p className="text-muted-foreground">
            Comprehensive analytics and insights for all companies
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => window.location.reload()}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
          <Button onClick={handleExport}>
            <Download className="h-4 w-4 mr-2" />
            Export
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Filter className="h-5 w-5" />
            Analytics Filters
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
          <TabsTrigger value="overview">
            <BarChart3 className="h-4 w-4 mr-2" />
            Overview
          </TabsTrigger>
          <TabsTrigger value="performance">
            <TrendingUp className="h-4 w-4 mr-2" />
            Performance
          </TabsTrigger>
          <TabsTrigger value="trends">
            <Activity className="h-4 w-4 mr-2" />
            Trends
          </TabsTrigger>
          <TabsTrigger value="companies">
            <Building className="h-4 w-4 mr-2" />
            Companies
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          {analytics ? (
            <>
              {/* Summary Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card>
                  <CardContent className="p-6">
                    <div className="flex items-center">
                      <Building className="h-8 w-8 text-blue-500" />
                      <div className="ml-4">
                        <p className="text-sm font-medium text-muted-foreground">Total Companies</p>
                        <p className="text-2xl font-bold">{analytics.summary.totalCompanies}</p>
                        <p className="text-xs text-muted-foreground">
                          {analytics.summary.activeCompanies} active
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
                        <p className="text-sm font-medium text-muted-foreground">Total Revenue</p>
                        <p className="text-2xl font-bold">${analytics.summary.totalRevenue.toLocaleString()}</p>
                        <p className="text-xs text-muted-foreground">
                          {analytics.summary.totalBookings} bookings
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
                        <p className="text-2xl font-bold">{analytics.summary.totalUsers}</p>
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
                      <Target className="h-8 w-8 text-orange-500" />
                      <div className="ml-4">
                        <p className="text-sm font-medium text-muted-foreground">Avg Conversion</p>
                        <p className="text-2xl font-bold">{analytics.summary.avgConversionRate.toFixed(1)}%</p>
                        <p className="text-xs text-muted-foreground">
                          {analytics.summary.avgGrowthRate.toFixed(1)}% avg growth
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Revenue Trend Chart */}
              {analytics.trends.monthlyRevenue && analytics.trends.monthlyRevenue.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Revenue Trend</CardTitle>
                    <CardDescription>Monthly revenue performance across all companies</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="h-80">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={analytics.trends.monthlyRevenue}>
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

              {/* Company Growth Chart */}
              {analytics.trends.companyGrowth && analytics.trends.companyGrowth.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Company Growth</CardTitle>
                    <CardDescription>Growth of airlines vs agencies over time</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="h-80">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={analytics.trends.companyGrowth}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis dataKey="month" />
                          <YAxis />
                          <Tooltip />
                          <Legend />
                          <Bar dataKey="airlines" name="Airlines" fill="#8884d8" />
                          <Bar dataKey="agencies" name="Agencies" fill="#82ca9d" />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </CardContent>
                </Card>
              )}
            </>
          ) : (
            <div className="text-center p-8">
              <BarChart3 className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
              <h3 className="text-lg font-semibold mb-2">No Analytics Data</h3>
              <p className="text-muted-foreground">
                No analytics data available for the selected date range.
              </p>
            </div>
          )}
        </TabsContent>

        <TabsContent value="performance" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Performance Metrics</CardTitle>
              <CardDescription>
                Key performance indicators and metrics for all companies
              </CardDescription>
            </CardHeader>
            <CardContent>
              {analytics?.trends.performanceMetrics && analytics.trends.performanceMetrics.length > 0 ? (
                <div className="h-80">
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart data={analytics.trends.performanceMetrics}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="bookings" name="Bookings" />
                      <YAxis dataKey="revenue" name="Revenue" />
                      <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                      <Scatter dataKey="conversionRate" fill="#8884d8" />
                    </ScatterChart>
                  </ResponsiveContainer>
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

        <TabsContent value="trends" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Trend Analysis</CardTitle>
              <CardDescription>
                Detailed trend analysis and forecasting
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="text-center p-8">
                <Activity className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
                <h3 className="text-lg font-semibold mb-2">Trend Analysis</h3>
                <p className="text-muted-foreground mb-4">
                  Advanced trend analysis and forecasting features coming soon.
                </p>
                <Button variant="outline">
                  <Zap className="h-4 w-4 mr-2" />
                  Enable Advanced Analytics
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="companies" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Company Performance</CardTitle>
              <CardDescription>
                Detailed performance metrics for each company
              </CardDescription>
            </CardHeader>
            <CardContent>
              {analytics?.companies && analytics.companies.length > 0 ? (
                <DataTable
                  columns={companyColumns}
                  data={analytics.companies}
                  searchColumn="name"
                />
              ) : (
                <div className="text-center p-8">
                  <Building className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
                  <h3 className="text-lg font-semibold mb-2">No Company Data</h3>
                  <p className="text-muted-foreground">
                    No company data available for the selected filters.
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
