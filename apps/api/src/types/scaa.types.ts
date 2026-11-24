// SCAA Admin Response Types
export interface SCAADashboardResponse {
  overview: {
    totalAirlines: number;
    activeFlights: number;
    totalAircraft: number;
    complianceIssues: number;
  };
  statistics: {
    flightHours: number;
    avgFlightHoursPerDay: number;
    totalRevenue: number;
    avgLoadFactor: number;
  };
  recentActivity: {
    newAirlines: number;
    flightsThisMonth: number;
    complianceUpdates: number;
  };
  alerts: SCAAAlert[];
}

export interface SCAAAlert {
  id: string;
  type: 'COMPLIANCE' | 'SAFETY' | 'OPERATIONAL' | 'FINANCIAL';
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  title: string;
  description: string;
  airlineId?: string;
  createdAt: Date;
}

export interface AirlineReportResponse {
  airlineId: string;
  airlineName: string;
  companyType: string;
  registrationStatus: 'ACTIVE' | 'SUSPENDED' | 'PENDING' | 'INACTIVE';
  flightHours: number;
  flightCount: number;
  aircraftCount: number;
  routes: number;
  avgLoadFactor: number;
  totalRevenue: number;
  lastInspection?: Date;
  complianceStatus: 'COMPLIANT' | 'NON_COMPLIANT' | 'WARNING';
}

export interface AirlineDetailedReportResponse extends AirlineReportResponse {
  financialMetrics: {
    totalRevenue: number;
    operatingCosts: number;
    grossProfit: number;
    profitMargin: number;
    revenuePerFlightHour: number;
  };
  operationalMetrics: {
    totalFlights: number;
    successfulFlights: number;
    cancelledFlights: number;
    delayedFlights: number;
    avgDelayMinutes: number;
    onTimePercentage: number;
  };
  fleetMetrics: {
    totalAircraft: number;
    activeAircraft: number;
    maintenanceAircraft: number;
    avgUtilization: number;
  };
  safetyMetrics: {
    incidents: number;
    accidents: number;
    safetyRating: number;
  };
}

export interface FlightAnalyticsResponse {
  totalFlights: number;
  flightsByStatus: {
    completed: number;
    cancelled: number;
    delayed: number;
    scheduled: number;
  };
  flightsByAirline: {
    airlineId: string;
    airlineName: string;
    flightCount: number;
    flightHours: number;
  }[];
  avgFlightDuration: number;
  avgPassengers: number;
  totalPassengers: number;
  dateRange: {
    startDate: Date;
    endDate: Date;
  };
}

export interface RouteAnalyticsResponse {
  routeId: string;
  origin: string;
  destination: string;
  distance: number;
  frequency: number; // flights per week/month
  totalFlights: number;
  avgPassengers: number;
  totalRevenue: number;
  profitability: number;
  capacityUtilization: number;
  airlines: string[]; // array of airline names operating this route
}

export interface AircraftReportResponse {
  aircraftId: string;
  registration: string;
  model: string;
  manufacturer: string;
  capacity: number;
  airlineId: string;
  airlineName: string;
  status: 'ACTIVE' | 'MAINTENANCE' | 'GROUNDED' | 'RETIRED';
  flightHours: number;
  utilizationRate: number;
  lastMaintenance?: Date;
  nextMaintenance?: Date;
  fuelConsumption: number;
}

export interface ComplianceReportResponse {
  airlineId: string;
  airlineName: string;
  overallComplianceScore: number; // 0-100
  status: 'COMPLIANT' | 'NON_COMPLIANT' | 'WARNING';
  documentationStatus: {
    valid: boolean;
    expiryDate: Date;
  };
  safetyAudit: {
    lastAudit: Date;
    nextAudit: Date;
    findings: string[];
  };
  incidentsAndAccidents: {
    incidents: number;
    accidents: number;
    lastIncident?: Date;
  };
  recommendations: string[];
}

export interface CustomReportResponse {
  reportId: string;
  name: string;
  type: string;
  parameters: Record<string, any>;
  createdAt: Date;
  createdBy: string;
  lastGenerated?: Date;
  data?: Record<string, any>;
}

export interface ScheduledReportResponse {
  scheduleId: string;
  reportName: string;
  reportType: string;
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
  recipients: string[];
  nextRunDate: Date;
  lastRunDate?: Date;
  enabled: boolean;
  createdAt: Date;
}

export interface ExportResponse {
  filename: string;
  format: 'PDF' | 'EXCEL' | 'CSV' | 'JSON';
  generatedAt: Date;
  url: string;
}

export interface StatisticsResponse {
  timestamp: Date;
  metrics: Record<string, number>;
  trend?: {
    direction: 'UP' | 'DOWN' | 'STABLE';
    percentageChange: number;
  };
}
