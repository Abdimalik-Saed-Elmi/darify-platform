import { Router } from "express";
import {
  adminReportAccountStatement,
  adminReportBuildingPerformance,
  adminReportDashboardFinancials,
  adminReportExpenseAnalysis,
  adminReportExpenses,
  adminReportLeaseAnalytics,
  adminReportMaintenanceCosts,
  adminReportMaintenanceSummary,
  adminReportMonthlyIncome,
  adminReportOccupancy,
  adminReportOccupancyVacancy,
  adminReportOutstanding,
  adminReportOverdue,
  adminReportRentCollection,
  adminReportStockValuation,
  adminReportTenantHistory,
  adminReportTenantStatement,
  adminReportUtilityProfit,
} from "@/controller/admin/report/AdminReportController";
import {
  adminReportCommunicationRentReminderEffectiveness,
  adminReportCommunicationSmsByBuilding,
  adminReportCommunicationSmsDelivery,
  adminReportCommunicationSmsExport,
  adminReportCommunicationSmsFailed,
} from "@/controller/admin/report/AdminCommunicationReportController";

const router = Router();

router.get("/dashboard-financials", adminReportDashboardFinancials);
router.get("/maintenance-summary", adminReportMaintenanceSummary);
router.get("/rent-collection", adminReportRentCollection);
router.get("/expenses", adminReportExpenses);
router.get("/occupancy-vacancy", adminReportOccupancyVacancy);
router.get("/maintenance-costs", adminReportMaintenanceCosts);
router.get("/tenant-history", adminReportTenantHistory);
router.get("/tenant-statement", adminReportTenantStatement);
router.get("/account-statement", adminReportAccountStatement);
router.get("/monthly-income", adminReportMonthlyIncome);
router.get("/overdue", adminReportOverdue);
router.get("/outstanding", adminReportOutstanding);
router.get("/occupancy", adminReportOccupancy);
router.get("/lease-analytics", adminReportLeaseAnalytics);
router.get("/expense-analysis", adminReportExpenseAnalysis);
router.get("/building-performance", adminReportBuildingPerformance);
router.get("/stock-valuation", adminReportStockValuation);
router.get("/utility-profit", adminReportUtilityProfit);

router.get("/communication/sms-delivery", adminReportCommunicationSmsDelivery);
router.get("/communication/sms-failed", adminReportCommunicationSmsFailed);
router.get("/communication/sms-by-building", adminReportCommunicationSmsByBuilding);
router.get(
  "/communication/rent-reminder-effectiveness",
  adminReportCommunicationRentReminderEffectiveness,
);
router.get("/communication/sms-export", adminReportCommunicationSmsExport);

export default router;
