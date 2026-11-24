export interface TaxesPayment {
  id: string;
  paymentNumber: string;
  paymentType: "TAXES";
  amount: number;
  status: "PENDING" | "COMPLETED" | "FAILED";
  method: string;
  paidAt: string;
  notes?: string;
  reference?: string;
  airline: {
    id: string;
    name: string;
    code: string;
    type: "AIRLINE" | "AGENCY" | "GOVERNMENT";
    email: string;
    phone: string;
    address?: string;
    logo?: string;
  };
  paidBy: {
    id: string;
    name: string;
    code: string;
    type: "AIRLINE" | "AGENCY" | "GOVERNMENT";
    email: string;
    phone: string;
    address?: string;
    logo?: string;
  };
  receivedBy: {
    id: string;
    name: string;
    email: string;
    phone: string;
  };
  batchPayment: {
    id: string;
    batchNumber: string;
    totalAmount: number;
    status: string;
    paidAt: string;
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
      contactPhone: string;
    };
    seat: {
      seatNumber: string;
      seatClass: string;
    };
    fareClass: string;
    price: number;
    taxes: number;
    flight: {
      flightNumber: string;
      origin: string;
      destination: string;
      estimatedTime: number;
      airline: {
        id: string;
        name: string;
        code: string;
      };
    };
  };
}

export interface BatchTaxesPayment {
  id: string;
  batchNumber: string;
  totalAmount: number;
  status: "PENDING" | "COMPLETED" | "FAILED";
  paidAt: string;
  method: string;
  reference?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  ticketPayments: TaxesPayment[];
  airline: {
    id: string;
    name: string;
    code: string;
    type: "AIRLINE" | "AGENCY" | "GOVERNMENT";
    email: string;
    phone: string;
  };
  ticketCount: number;
  taxableTicketCount: number;
  nonTaxableTicketCount: number;
}

export interface TaxesFee {
  id: string;
  amount: number;
  rate?: number;
  issuedDate: string;
  isActive: boolean;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  _count: {
    tickets: number;
  };
}

export interface TaxesFeeStats {
  totalTickets: number;
  totalRevenue: number;
  averageTicketValue: number;
  usageByMonth: Array<{
    month: string;
    tickets: number;
    revenue: number;
  }>;
  usageByAirline: Array<{
    airlineId: string;
    airlineName: string;
    tickets: number;
    revenue: number;
  }>;
}

export interface TaxesFeeReport {
  id: string;
  amount: number;
  rate?: number;
  issuedDate: string;
  isActive: boolean;
  createdAt: string;
  _count: {
    tickets: number;
  };
  stats: TaxesFeeStats;
}

export interface UnpaidTaxesByAirline {
  airline: {
    id: string;
    name: string;
    code: string;
    type: "AIRLINE" | "AGENCY" | "GOVERNMENT";
    email: string;
  };
  unpaidAmount: number;
  unpaidCount: number;
  lastPaymentDate: string | null;
  oldestUnpaidDate: string | null;
}
