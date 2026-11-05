import { apiFetch } from '@/lib/api';
import {
  SystemFeePayment,
  SystemFeePaymentStats,
  BatchSystemFeePayment,
  CompanyUnpaidFees,
  CompanyWithUnpaidFees,
  RecentSystemFeePayment,
  SystemFeePaymentFilters,
  ApproveRejectRequest,
  SystemFeePaymentResponse,
  SystemFeePaymentStatsResponse,
  BatchSystemFeePaymentResponse,
  CompanyUnpaidFeesResponse,
  RecentSystemFeePaymentResponse,
  SystemFeePaymentMethods
} from '@/types/systemFeePayment';

const BASE_URL = '/api/v1/global/system-fee-payments';

/**
 * Get system fee payment statistics
 */
export const getSystemFeePaymentStats = async (): Promise<SystemFeePaymentStats> => {
  const response = await apiFetch<SystemFeePaymentStats>(`${BASE_URL}/stats`);
  if (!response || !response.data) {
    throw new Error('Failed to fetch system fee payment stats');
  }
  return response.data;
};

/**
 * Get recent system fee payments for dashboard
 */
export const getRecentSystemFeePayments = async (): Promise<RecentSystemFeePayment[]> => {
  const response = await apiFetch<RecentSystemFeePayment[]>(`${BASE_URL}/recent`);
  if (!response || !response.data) {
    throw new Error('Failed to fetch recent system fee payments');
  }
  return response.data;
};

/**
 * Get all system fee payments with filters
 */
export const getAllSystemFeePayments = async (filters?: SystemFeePaymentFilters): Promise<{
  data: SystemFeePayment[];
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
}> => {
  const params = new URLSearchParams();
  
  if (filters?.page) params.append('page', filters.page.toString());
  if (filters?.limit) params.append('limit', filters.limit.toString());
  if (filters?.status) params.append('status', filters.status);
  if (filters?.method) params.append('method', filters.method);
  if (filters?.companyType) params.append('companyType', filters.companyType);
  if (filters?.startDate) params.append('startDate', filters.startDate);
  if (filters?.endDate) params.append('endDate', filters.endDate);

  const queryString = params.toString();
  const url = queryString ? `${BASE_URL}/payments?${queryString}` : `${BASE_URL}/payments`;
  
  const response = await apiFetch<SystemFeePayment[]>(url);
  if (!response || !response.data) {
    throw new Error('Failed to fetch system fee payments');
  }
  return {
    data: response.data,
    pagination: response.pagination!
  };
};

/**
 * Get system fee payment details by ID
 */
export const getSystemFeePaymentDetails = async (paymentId: string): Promise<SystemFeePayment> => {
  const response = await apiFetch<SystemFeePayment>(`${BASE_URL}/payments/${paymentId}`);
  if (!response || !response.data) {
    throw new Error('Failed to fetch system fee payment details');
  }
  return response.data;
};

/**
 * Approve system fee payment
 */
export const approveSystemFeePayment = async (paymentId: string, request: ApproveRejectRequest): Promise<void> => {
  await apiFetch(`${BASE_URL}/payments/${paymentId}/approve`, {
    method: 'POST',
    body: JSON.stringify(request)
  });
};

/**
 * Reject system fee payment
 */
export const rejectSystemFeePayment = async (paymentId: string, request: ApproveRejectRequest): Promise<void> => {
  await apiFetch(`${BASE_URL}/payments/${paymentId}/reject`, {
    method: 'POST',
    body: JSON.stringify(request)
  });
};

/**
 * Get system fee batch payments
 */
export const getSystemFeeBatchPayments = async (filters?: SystemFeePaymentFilters): Promise<{
  data: BatchSystemFeePayment[];
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
}> => {
  const params = new URLSearchParams();
  
  if (filters?.page) params.append('page', filters.page.toString());
  if (filters?.limit) params.append('limit', filters.limit.toString());
  if (filters?.status) params.append('status', filters.status);
  if (filters?.method) params.append('method', filters.method);
  if (filters?.companyType) params.append('companyType', filters.companyType);
  if (filters?.startDate) params.append('startDate', filters.startDate);
  if (filters?.endDate) params.append('endDate', filters.endDate);

  const queryString = params.toString();
  const url = queryString ? `${BASE_URL}/batch-payments?${queryString}` : `${BASE_URL}/batch-payments`;
  
  const response = await apiFetch<BatchSystemFeePayment[]>(url);
  if (!response || !response.data) {
    throw new Error('Failed to fetch system fee batch payments');
  }
  return {
    data: response.data,
    pagination: response.pagination!
  };
};

/**
 * Get system fee batch payment details
 */
export const getSystemFeeBatchPaymentDetails = async (batchId: string): Promise<BatchSystemFeePayment> => {
  const response = await apiFetch<BatchSystemFeePayment>(`${BASE_URL}/batch-payments/${batchId}`);
  if (!response || !response.data) {
    throw new Error('Failed to fetch system fee batch payment details');
  }
  return response.data;
};

/**
 * Approve batch system fee payment
 */
export const approveBatchSystemFeePayment = async (batchId: string, request: ApproveRejectRequest): Promise<void> => {
  await apiFetch(`${BASE_URL}/batch-payments/${batchId}/approve`, {
    method: 'POST',
    body: JSON.stringify(request)
  });
};

/**
 * Reject batch system fee payment
 */
export const rejectBatchSystemFeePayment = async (batchId: string, request: ApproveRejectRequest): Promise<void> => {
  await apiFetch(`${BASE_URL}/batch-payments/${batchId}/reject`, {
    method: 'POST',
    body: JSON.stringify(request)
  });
};

/**
 * Get companies with unpaid system fees
 */
export const getUnpaidSystemFeesByCompany = async (): Promise<CompanyWithUnpaidFees[]> => {
  const response = await apiFetch<CompanyWithUnpaidFees[]>(`${BASE_URL}/unpaid/companies`);
  if (!response || !response.data) {
    throw new Error('Failed to fetch companies with unpaid system fees');
  }
  return response.data;
};

/**
 * Get unpaid system fees for a specific company
 */
export const getCompanyUnpaidSystemFees = async (companyId: string): Promise<CompanyUnpaidFees> => {
  const response = await apiFetch<CompanyUnpaidFees>(`${BASE_URL}/unpaid/companies/${companyId}`);
  if (!response || !response.data) {
    throw new Error('Failed to fetch company unpaid system fees');
  }
  return response.data;
};

/**
 * Get system fee payment methods breakdown
 */
export const getSystemFeePaymentMethods = async (): Promise<SystemFeePaymentMethods> => {
  const response = await apiFetch<SystemFeePaymentMethods>(`${BASE_URL}/methods`);
  if (!response || !response.data) {
    throw new Error('Failed to fetch system fee payment methods');
  }
  return response.data;
};

