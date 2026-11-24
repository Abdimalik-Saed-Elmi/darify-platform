'use client';
import dynamic from 'next/dynamic';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Font } from '@react-pdf/renderer';

// Register fonts - use standard fonts to avoid loading issues
Font.register({
  family: 'Helvetica',
  fonts: [
    { src: 'Helvetica' },
    { src: 'Helvetica-Bold', fontWeight: 700 },
  ]
});

Font.register({
  family: 'Times',
  fonts: [
    { src: 'Times-Roman' },
    { src: 'Times-Bold', fontWeight: 700 },
  ]
});

// Export PDF documents
export { InvoiceDocument } from './invoice/document';
export { TestDocument } from './test-document';
export { PaymentReceiptPdf } from './financial/PaymentReceiptPdf';
export { InvoicePdf } from './financial/InvoicePdf';
export {
  buildPaymentReceiptDocument,
  buildInvoiceDocument,
  paymentReceiptFilename,
  invoicePdfFilename,
} from './financial/utils';
export { DownloadFinancialPdfButton } from './financial/DownloadFinancialPdfButton';
export { useCompanyPdfInfo } from './financial/useCompanyPdfInfo';

// Dynamically import PDF viewer components
export const PDFViewer = dynamic(
  () => import('@react-pdf/renderer').then((m) => m.PDFViewer),
  { ssr: false, loading: () => <>Loading PDF viewer...</> },
);

export const PDFDownloadLink = dynamic(
  () => import('@react-pdf/renderer').then((m) => m.PDFDownloadLink),
  {
    ssr: false,
    loading: () => (
      <Button variant="outline" disabled>
        <Loader2 className="animate-spin mr-2 h-4 w-4" />
        Loading download link...
      </Button>
    ),
  },
);

// Helper function to create blob URL from PDF document
export const createPdfBlob = async (Document: React.ReactElement<any, any>) => {
  try {
    const { pdf } = await import('@react-pdf/renderer');
    // Create the PDF with more detailed error handling
    const pdfInstance = pdf(Document as any);
    // Convert to blob with detailed error handling
    const blob = await pdfInstance.toBlob();
    return blob;
  } catch (error) {
    console.error('PDF generation error details:', error);
    throw error;
  }
};
