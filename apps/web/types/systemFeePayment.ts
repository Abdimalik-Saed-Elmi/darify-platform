export interface SystemFeePayment {
  id: string;
  paymentNumber: string;
  paymentType: "SYSTEM_FEE";
  amount: number;
  status: "PENDING" | "COMPLETED" | "FAILED";
  method: string;
  paidAt: Date;
  notes?: string;
  reference?: string;
  agency: {
    id: string;
    name: string;
    code: string;
    type: "AGENCY" | "AIRLINE";
    email: string;
    phone: string;
    address?: string;
    logo?: string;
  };
  paidBy?: {
    id: string;
    name: string;
    email: string;
    phone?: string;
  };
  receivedBy?: {
    id: string;
    name: string;
    email: string;
    phone?: string;
  };
  batchPayment?: {
    id: string;
    batchNumber: string;
    totalAmount: number;
    status: string;
    paidAt: Date;
    method: string;
    reference?: string;
    notes?: string;
  };
  ticket: {
    id: string;
    ticketNumber: string;
    passenger: {
      firstName: string;
      lastName: string;
      contactEmail: string;
      contactPhone?: string;
    };
    seat?: {
      seatNumber: string;
      seatClass: string;
    };
    fareClass: string;
    price: number;
    systemFeeAmount: number;
    flight?: {
      flightNumber: string;
      origin: string;
      destination: string;
      estimatedTime: number;
      airline?: {
        id: string;
        name: string;
        code: string;
      };
    };
  };
}

export interface SystemFeePaymentStats {
  totalPayments: number;
  pendingPayments: number;
  completedPayments: number;
  failedPayments: number;
  totalAmount: number;
  pendingAmount: number;
  completedAmount: number;
  companiesCount: number;
  unpaidSystemFeesCount: number;
  unpaidSystemFeesTotal: number;
}

export interface BatchSystemFeePayment {
  id: string;
  batchNumber: string;
  totalAmount: number;
  status: "PENDING" | "COMPLETED" | "FAILED";
  method: string;
  notes?: string;
  reference?: string;
  createdAt: Date;
  paidAt: Date;
  agency: {
    id: string;
    name: string;
    code: string;
    type: "AGENCY" | "AIRLINE";
    email: string;
    phone: string;
  };
  ticketCount: number;
  paymentType: "SYSTEM_FEE";
  ticketPayments: SystemFeePayment[];
}

export interface UnpaidSystemFee {
  id: string;
  ticketNumber: string;
  passenger: {
    firstName: string;
    lastName: string;
    contactEmail: string;
    contactPhone?: string;
  };
  flight?: {
    flightNumber: string;
    origin: string;
    destination: string;
    estimatedTime: number;
    company?: {
      name: string;
      code: string;
    };
  };
  seat?: {
    seatNumber: string;
    seatClass: string;
  };
  fareClass: string;
  price: number;
  systemFeeAmount: number;
  systemFeePaid: boolean;
  issueDate: Date;
}

export interface CompanyUnpaidFees {
  company: {
    id: string;
    name: string;
    code: string;
    type: "AGENCY" | "AIRLINE";
    email: string;
    phone: string;
  };
  unpaidSystemFees: UnpaidSystemFee[];
  totalUnpaidAmount: number;
  unpaidSystemFeesCount: number;
}

export interface CompanyWithUnpaidFees {
  id: string;
  name: string;
  code: string;
  type: "AGENCY" | "AIRLINE";
  email: string;
  phone: string;
  unpaidSystemFeesCount: number;
  unpaidSystemFeesTotal: number;
}

export interface RecentSystemFeePayment {
  id: string;
  paymentNumber: string;
  amount: number;
  status: "PENDING" | "COMPLETED" | "FAILED";
  paymentType: "SYSTEM_FEE";
  agency: {
    id: string;
    name: string;
    code: string;
    type: "AGENCY" | "AIRLINE";
  };
  paidAt: Date;
  ticketCount: number;
}

export interface SystemFeePaymentFilters {
  page?: number;
  limit?: number;
  status?: "PENDING" | "COMPLETED" | "FAILED";
  method?: string;
  companyType?: "AGENCY" | "AIRLINE";
  startDate?: string;
  endDate?: string;
}

export interface ApproveRejectRequest {
  notes?: string;
}

export interface SystemFeePaymentResponse {
  success: boolean;
  data: SystemFeePayment | SystemFeePayment[];
  pagination?: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
}

export interface SystemFeePaymentStatsResponse {
  success: boolean;
  data: SystemFeePaymentStats;
}

export interface BatchSystemFeePaymentResponse {
  success: boolean;
  data: BatchSystemFeePayment | BatchSystemFeePayment[];
  pagination?: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
}

export interface CompanyUnpaidFeesResponse {
  success: boolean;
  data: CompanyWithUnpaidFees[] | CompanyUnpaidFees;
}

export interface RecentSystemFeePaymentResponse {
  success: boolean;
  data: RecentSystemFeePayment[];
}

export interface PaymentMethodStats {
  method: string;
  count: number;
  total: number;
  percentage: number;
}

export interface SystemFeePaymentMethods {
  methods: PaymentMethodStats[];
  totalPayments: number;
  totalAmount: number;
}
