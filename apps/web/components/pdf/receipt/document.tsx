import React from 'react';
import { Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer';
import { commonStyles, formatCurrency, formatDate } from '../shared/styles';

// Ensure data is not null
const ensureData = (data: any, defaultValue: any = {}) => {
  return data || defaultValue;
};

// Additional styles specific to receipt
const styles = StyleSheet.create({
  receiptTitle: {
    ...commonStyles.title,
    color: '#111827',
  },
  amountBox: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderStyle: 'solid',
    padding: 10,
    marginVertical: 15,
  },
  amountLabel: {
    fontSize: 12,
    fontWeight: 700,
  },
  amountValue: {
    fontSize: 18,
    fontWeight: 700,
    color: '#111827',
    textAlign: 'right',
  },
  detailsRow: {
    flexDirection: 'row',
    marginBottom: 5,
  },
  detailsLabel: {
    width: '40%',
    fontWeight: 700,
  },
  detailsValue: {
    width: '60%',
  },
});

// Types
interface ReceiptDocumentProps {
  receiptData: {
    receipt: {
      receiptNumber?: string;
      date: string;
      totalAmount?: number;
      paidAmount?: number;
      remainingAmount?: number;
    };
    payment: {
      paymentNumber: string;
      paymentDate: string;
      amount: number;
      method?: string;
      status: string;
      reference?: string;
      notes?: string;
      senderName?: string;
      senderPhone?: string;
      senderDetails?: any;
    };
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
      balanceDue: number;
    };
    createdBy?: {
      name: string;
      email?: string;
    };
    receivedBy?: {
      name: string;
      email?: string;
    };
  };
}

export const ReceiptDocument: React.FC<ReceiptDocumentProps> = ({ receiptData: rawData }) => {
  // Ensure all data objects exist to prevent null reference errors
  const receiptData = {
    receipt: ensureData(rawData?.receipt, {
      receiptNumber: 'N/A',
      date: new Date().toISOString(),
      totalAmount: 0,
      paidAmount: 0,
      remainingAmount: 0
    }),
    payment: ensureData(rawData?.payment, {
      paymentNumber: 'N/A',
      paymentDate: new Date().toISOString(),
      amount: 0,
      method: 'N/A',
      status: 'N/A',
      reference: '',
      notes: '',
      senderName: '',
      senderPhone: '',
      senderDetails: null
    }),
    company: ensureData(rawData?.company, { 
      name: 'Company Name', 
      address: '', 
      phone: '', 
      email: '' 
    }),
    branch: ensureData(rawData?.branch),
    customer: ensureData(rawData?.customer, { 
      name: 'Customer', 
      email: '', 
      phone: '' 
    }),
    booking: ensureData(rawData?.booking, { 
      bookingNumber: 'N/A', 
      pnr: 'N/A', 
      bookingDate: new Date().toISOString(), 
      status: 'N/A',
      totalAmount: 0,
      paidAmount: 0,
      balanceDue: 0
    }),
    createdBy: ensureData(rawData?.createdBy),
    receivedBy: ensureData(rawData?.receivedBy)
  };

  return (
    <Document
      title={`Receipt ${receiptData.payment.paymentNumber}`}
      author={receiptData.company.name || 'SkyProperty'}
      creator={receiptData.company.name || 'SkyProperty'}
      producer="SkyProperty System"
      language="en-US"
    >
      <Page size="A4" style={commonStyles.page}>
        {/* Header */}
        <View style={commonStyles.header}>
          <View style={commonStyles.headerLeft}>
            <Text style={commonStyles.companyName}>{receiptData.company.name}</Text>
            <Text style={commonStyles.text}>{receiptData.branch?.address || receiptData.company.address}</Text>
            <Text style={commonStyles.text}>Tel: {receiptData.company.phone || 'N/A'}</Text>
            <Text style={commonStyles.text}>{receiptData.company.email}</Text>
          </View>
          <View style={commonStyles.headerRight}>
            <Text style={styles.receiptTitle}>RECEIPT</Text>
            <Text style={commonStyles.text}>
              Receipt #: {receiptData.receipt.receiptNumber || receiptData.payment.paymentNumber}
            </Text>
            <Text style={commonStyles.text}>Date: {formatDate(receiptData.receipt.date)}</Text>
          </View>
        </View>

        {/* Divider */}
        <View style={commonStyles.divider} />

        {/* Customer and Booking Information */}
        <View style={commonStyles.infoSection}>
          <View style={commonStyles.infoColumn}>
            <Text style={commonStyles.infoLabel}>Customer</Text>
            <Text style={commonStyles.infoValue}>{receiptData.customer.name}</Text>
            {receiptData.customer.email && (
              <Text style={commonStyles.infoValue}>Email: {receiptData.customer.email}</Text>
            )}
            {receiptData.customer.phone && (
              <Text style={commonStyles.infoValue}>Phone: {receiptData.customer.phone}</Text>
            )}
          </View>
          <View style={commonStyles.infoColumn}>
            <Text style={commonStyles.infoLabel}>Booking Details</Text>
            <Text style={commonStyles.infoValue}>Booking #: {receiptData.booking.bookingNumber}</Text>
            <Text style={commonStyles.infoValue}>PNR: {receiptData.booking.pnr}</Text>
            <Text style={commonStyles.infoValue}>Date: {formatDate(receiptData.booking.bookingDate)}</Text>
            <Text style={commonStyles.infoValue}>Status: {receiptData.booking.status}</Text>
          </View>
        </View>

        {/* Payment Information */}
        <View style={commonStyles.section}>
          <Text style={commonStyles.infoLabel}>Payment Information</Text>
          
          <View style={styles.detailsRow}>
            <Text style={styles.detailsLabel}>Payment Number:</Text>
            <Text style={styles.detailsValue}>{receiptData.payment.paymentNumber}</Text>
          </View>
          
          <View style={styles.detailsRow}>
            <Text style={styles.detailsLabel}>Payment Date:</Text>
            <Text style={styles.detailsValue}>{formatDate(receiptData.payment.paymentDate)}</Text>
          </View>
          
          <View style={styles.detailsRow}>
            <Text style={styles.detailsLabel}>Payment Method:</Text>
            <Text style={styles.detailsValue}>
              {receiptData.payment.method ? receiptData.payment.method.replace(/_/g, ' ') : 'N/A'}
            </Text>
          </View>
          
          <View style={styles.detailsRow}>
            <Text style={styles.detailsLabel}>Reference:</Text>
            <Text style={styles.detailsValue}>{receiptData.payment.reference || 'N/A'}</Text>
          </View>
          
          <View style={styles.detailsRow}>
            <Text style={styles.detailsLabel}>Status:</Text>
            <Text style={styles.detailsValue}>{receiptData.payment.status}</Text>
          </View>
          
          {receiptData.payment.notes && (
            <View style={styles.detailsRow}>
              <Text style={styles.detailsLabel}>Notes:</Text>
              <Text style={styles.detailsValue}>{receiptData.payment.notes}</Text>
            </View>
          )}
        </View>

        {/* Amount Box */}
        <View style={styles.amountBox}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={styles.amountLabel}>AMOUNT PAID:</Text>
            <Text style={styles.amountValue}>{formatCurrency(receiptData.payment.amount)}</Text>
          </View>
        </View>

        {/* Payment Tracking */}
        <View style={commonStyles.section}>
          <Text style={commonStyles.infoLabel}>Payment Tracking</Text>
          
          <View style={styles.detailsRow}>
            <Text style={styles.detailsLabel}>Total Amount:</Text>
            <Text style={styles.detailsValue}>{formatCurrency(receiptData.receipt.totalAmount)}</Text>
          </View>
          
          <View style={styles.detailsRow}>
            <Text style={styles.detailsLabel}>Paid Amount:</Text>
            <Text style={styles.detailsValue}>{formatCurrency(receiptData.receipt.paidAmount)}</Text>
          </View>
          
          <View style={styles.detailsRow}>
            <Text style={styles.detailsLabel}>Remaining Amount:</Text>
            <Text style={styles.detailsValue}>{formatCurrency(receiptData.receipt.remainingAmount)}</Text>
          </View>
        </View>

        {/* Sender Information (if available) */}
        {(receiptData.payment.senderName || receiptData.payment.senderPhone || receiptData.payment.senderDetails) && (
          <View style={commonStyles.section}>
            <Text style={commonStyles.infoLabel}>Sender Information</Text>
            
            {receiptData.payment.senderName && (
              <View style={styles.detailsRow}>
                <Text style={styles.detailsLabel}>Sender Name:</Text>
                <Text style={styles.detailsValue}>{receiptData.payment.senderName}</Text>
              </View>
            )}
            
            {receiptData.payment.senderPhone && (
              <View style={styles.detailsRow}>
                <Text style={styles.detailsLabel}>Sender Phone:</Text>
                <Text style={styles.detailsValue}>{receiptData.payment.senderPhone}</Text>
              </View>
            )}
            
            {receiptData.payment.senderDetails && (
              <View style={styles.detailsRow}>
                <Text style={styles.detailsLabel}>Additional Details:</Text>
                <Text style={styles.detailsValue}>
                  {typeof receiptData.payment.senderDetails === 'object'
                    ? JSON.stringify(receiptData.payment.senderDetails)
                    : receiptData.payment.senderDetails}
                </Text>
              </View>
            )}
          </View>
        )}

        {/* Transaction Information */}
        <View style={commonStyles.section}>
          <Text style={commonStyles.infoLabel}>Transaction Information</Text>
          
          {receiptData.createdBy && (
            <View style={styles.detailsRow}>
              <Text style={styles.detailsLabel}>Created By:</Text>
              <Text style={styles.detailsValue}>{receiptData.createdBy.name}</Text>
            </View>
          )}
          
          {receiptData.receivedBy && (
            <View style={styles.detailsRow}>
              <Text style={styles.detailsLabel}>Received By:</Text>
              <Text style={styles.detailsValue}>{receiptData.receivedBy.name}</Text>
            </View>
          )}
        </View>

        {/* Footer */}
        <View style={commonStyles.footer}>
          <Text>Thank you for your payment. Please retain this receipt for your records.</Text>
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
