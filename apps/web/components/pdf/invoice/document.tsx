import React from 'react';
import { Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer';
import { commonStyles, formatCurrency, formatDate } from '../shared/styles';

// Ensure data is not null
const ensureData = (data: any, defaultValue: any = {}) => {
  return data || defaultValue;
};

// Additional styles specific to invoice
const styles = StyleSheet.create({
  invoiceTitle: {
    ...commonStyles.title,
    color: '#111827',
  },
  invoiceInfo: {
    marginBottom: 20,
  },
  amountHighlight: {
    color: '#111827',
    fontWeight: 700,
  },
});

// Types
interface InvoiceDocumentProps {
  invoiceData: {
    invoiceNumber: string;
    invoiceDate: string;
    dueDate: string;
    company: {
      name: string;
      address?: string;
      phone?: string;
      email?: string;
    };
    branch?: {
      name?: string;
      address?: string;
    };
    customer: {
      name: string;
      email?: string;
      phone?: string;
    };
    booking: {
      bookingNumber: string;
      pnr: string;
      bookingDate: string;
      status: string;
      totalAmount: number;
      paidAmount: number;
      outstandingAmount: number;
    };
    tickets: Array<{
      ticketNumber: string;
      passengerName: string;
      flightNumber: string;
      origin: string;
      destination: string;
      totalPrice: number;
    }>;
    payments?: Array<{
      paymentNumber: string;
      date: string;
      method: string;
      status: string;
      amount: number;
    }>;
  };
}

export const InvoiceDocument: React.FC<InvoiceDocumentProps> = ({ invoiceData: rawData }) => {
  // Ensure all data objects exist to prevent null reference errors
  const invoiceData = {
    invoiceNumber: rawData?.invoiceNumber || 'N/A',
    invoiceDate: rawData?.invoiceDate || new Date().toISOString(),
    dueDate: rawData?.dueDate || new Date().toISOString(),
    company: ensureData(rawData?.company, { name: 'Company Name', address: '', phone: '', email: '' }),
    branch: ensureData(rawData?.branch),
    customer: ensureData(rawData?.customer, { name: 'Customer', email: '', phone: '' }),
    booking: ensureData(rawData?.booking, { 
      bookingNumber: 'N/A', 
      pnr: 'N/A', 
      bookingDate: new Date().toISOString(), 
      status: 'N/A',
      totalAmount: 0,
      paidAmount: 0,
      outstandingAmount: 0
    }),
    tickets: Array.isArray(rawData?.tickets) ? rawData.tickets : [],
    payments: Array.isArray(rawData?.payments) ? rawData.payments : []
  };

  return (
    <Document
      title={`Invoice ${invoiceData.invoiceNumber}`}
      author={invoiceData.company.name || 'SkyProperty'}
      creator={invoiceData.company.name || 'SkyProperty'}
      producer="SkyProperty System"
      language="en-US"
    >
      <Page size="A4" style={commonStyles.page}>
        {/* Header */}
        <View style={commonStyles.header}>
          <View style={commonStyles.headerLeft}>
            <Text style={commonStyles.companyName}>{invoiceData.company.name}</Text>
            <Text style={commonStyles.text}>{invoiceData.branch?.address || invoiceData.company.address}</Text>
            <Text style={commonStyles.text}>Tel: {invoiceData.company.phone || 'N/A'}</Text>
            <Text style={commonStyles.text}>{invoiceData.company.email}</Text>
          </View>
          <View style={commonStyles.headerRight}>
            <Text style={styles.invoiceTitle}>INVOICE</Text>
            <Text style={commonStyles.text}>Invoice #: {invoiceData.invoiceNumber}</Text>
            <Text style={commonStyles.text}>Date: {formatDate(invoiceData.invoiceDate)}</Text>
            <Text style={commonStyles.text}>Due Date: {formatDate(invoiceData.dueDate)}</Text>
          </View>
        </View>

        {/* Divider */}
        <View style={commonStyles.divider} />

        {/* Customer and Booking Information */}
        <View style={commonStyles.infoSection}>
          <View style={commonStyles.infoColumn}>
            <Text style={commonStyles.infoLabel}>Customer</Text>
            <Text style={commonStyles.infoValue}>{invoiceData.customer.name}</Text>
            {invoiceData.customer.email && (
              <Text style={commonStyles.infoValue}>Email: {invoiceData.customer.email}</Text>
            )}
            {invoiceData.customer.phone && (
              <Text style={commonStyles.infoValue}>Phone: {invoiceData.customer.phone}</Text>
            )}
          </View>
          <View style={commonStyles.infoColumn}>
            <Text style={commonStyles.infoLabel}>Booking Details</Text>
            <Text style={commonStyles.infoValue}>Booking #: {invoiceData.booking.bookingNumber}</Text>
            <Text style={commonStyles.infoValue}>PNR: {invoiceData.booking.pnr}</Text>
            <Text style={commonStyles.infoValue}>Date: {formatDate(invoiceData.booking.bookingDate)}</Text>
            <Text style={commonStyles.infoValue}>Status: {invoiceData.booking.status}</Text>
          </View>
        </View>

        {/* Tickets Table */}
        <View style={commonStyles.section}>
          <Text style={commonStyles.infoLabel}>Tickets</Text>
          <View style={commonStyles.tableHeader}>
            <Text style={commonStyles.tableCellNarrow}>Ticket #</Text>
            <Text style={commonStyles.tableCell}>Passenger</Text>
            <Text style={commonStyles.tableCell}>Flight</Text>
            <Text style={commonStyles.tableCell}>Route</Text>
            <Text style={[commonStyles.tableCellNarrow, { textAlign: 'right' }]}>Amount</Text>
          </View>
          
          {invoiceData.tickets.map((ticket, index) => (
            <View key={index} style={commonStyles.tableRow}>
              <Text style={commonStyles.tableCellNarrow}>{ticket.ticketNumber}</Text>
              <Text style={commonStyles.tableCell}>{ticket.passengerName}</Text>
              <Text style={commonStyles.tableCell}>{ticket.flightNumber}</Text>
              <Text style={commonStyles.tableCell}>{`${ticket.origin} → ${ticket.destination}`}</Text>
              <Text style={[commonStyles.tableCellNarrow, { textAlign: 'right' }]}>
                {formatCurrency(ticket.totalPrice)}
              </Text>
            </View>
          ))}
        </View>

        {/* Payment History (if available) */}
        {invoiceData.payments && invoiceData.payments.length > 0 && (
          <View style={commonStyles.section}>
            <Text style={commonStyles.infoLabel}>Payment History</Text>
            <View style={commonStyles.tableHeader}>
              <Text style={commonStyles.tableCell}>Payment #</Text>
              <Text style={commonStyles.tableCell}>Date</Text>
              <Text style={commonStyles.tableCell}>Method</Text>
              <Text style={commonStyles.tableCell}>Status</Text>
              <Text style={[commonStyles.tableCell, { textAlign: 'right' }]}>Amount</Text>
            </View>
            
            {invoiceData.payments.map((payment, index) => (
              <View key={index} style={commonStyles.tableRow}>
                <Text style={commonStyles.tableCell}>{payment.paymentNumber}</Text>
                <Text style={commonStyles.tableCell}>{formatDate(payment.date)}</Text>
                <Text style={commonStyles.tableCell}>{payment.method.replace(/_/g, ' ')}</Text>
                <Text style={commonStyles.tableCell}>{payment.status}</Text>
                <Text style={[commonStyles.tableCell, { textAlign: 'right' }]}>
                  {formatCurrency(payment.amount)}
                </Text>
              </View>
            ))}
          </View>
        )}

        {/* Summary Box */}
        <View style={commonStyles.summaryBox}>
          <View style={commonStyles.summaryRow}>
            <Text>Total Amount:</Text>
            <Text>{formatCurrency(invoiceData.booking.totalAmount)}</Text>
          </View>
          <View style={commonStyles.summaryRow}>
            <Text>Amount Paid:</Text>
            <Text>{formatCurrency(invoiceData.booking.paidAmount)}</Text>
          </View>
          <View style={commonStyles.summaryTotal}>
            <Text>Balance Due:</Text>
            <Text style={styles.amountHighlight}>
              {formatCurrency(invoiceData.booking.outstandingAmount)}
            </Text>
          </View>
        </View>

        {/* Footer */}
        <View style={commonStyles.footer}>
          <Text>Thank you for your business!</Text>
          <Text>Generated on {new Date().toLocaleDateString()}</Text>
        </View>

        {/* Page Number */}
        <Text
          style={commonStyles.pageNumber}
          render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`}
          fixed
        />
      </Page>
    </Document>
  );
};
