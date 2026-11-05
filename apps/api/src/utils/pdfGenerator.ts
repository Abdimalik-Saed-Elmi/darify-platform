import PDFDocument from 'pdfkit';

/**
 * Generate a professional PDF invoice
 * @param invoiceData The data to include in the invoice
 * @param stream The stream to write the PDF to
 */
export const generateInvoicePDF = (invoiceData: any, stream: any) => {
  // Create a document
  const doc = new PDFDocument({ margin: 50 });
  
  // Pipe the PDF into the response stream
  doc.pipe(stream);
  
  // Add company logo if available
  if (invoiceData.company?.logo) {
    try {
      doc.image(invoiceData.company.logo, 50, 45, { width: 150 });
    } catch (error) {
      console.error("Error adding logo:", error);
    }
  }

  // Set up some document properties
  doc.font('Helvetica-Bold')
     .fontSize(20)
     .text('INVOICE', 450, 50, { align: 'right' });
  
  // Add invoice number and date
  doc.fontSize(10)
     .font('Helvetica')
     .text(`Invoice #: ${invoiceData.invoiceNumber}`, 450, 75, { align: 'right' })
     .text(`Date: ${invoiceData.invoiceDate}`, 450, 90, { align: 'right' })
     .text(`Due Date: ${invoiceData.dueDate}`, 450, 105, { align: 'right' })
     .moveDown();
  
  // Add a horizontal line
  doc.strokeColor('#cccccc')
     .lineWidth(1)
     .moveTo(50, 125)
     .lineTo(550, 125)
     .stroke();
  
  // Company Information
  doc.fontSize(12)
     .font('Helvetica-Bold')
     .text('FROM:', 50, 140);
  
  doc.fontSize(10)
     .font('Helvetica')
     .text(invoiceData.company?.name || 'Company Name', 50, 155)
     .text(invoiceData.company?.address || 'Company Address', 50, 170)
     .text(`Phone: ${invoiceData.company?.phone || 'N/A'}`, 50, 185)
     .text(`Email: ${invoiceData.company?.email || 'N/A'}`, 50, 200)
     .text(`Tax Number: ${invoiceData.company?.taxNumber || 'N/A'}`, 50, 215);
  
  // Customer Information
  doc.fontSize(12)
     .font('Helvetica-Bold')
     .text('TO:', 300, 140);
  
  doc.fontSize(10)
     .font('Helvetica')
     .text(invoiceData.customer?.name || 'Customer Name', 300, 155)
     .text(invoiceData.customer?.email || 'Customer Email', 300, 170)
     .text(`Phone: ${invoiceData.customer?.phone || 'N/A'}`, 300, 185);
  
  // Booking Information
  doc.fontSize(12)
     .font('Helvetica-Bold')
     .text('BOOKING DETAILS:', 50, 245);
  
  doc.fontSize(10)
     .font('Helvetica')
     .text(`Booking Number: ${invoiceData.booking?.bookingNumber || 'N/A'}`, 50, 260)
     .text(`PNR: ${invoiceData.booking?.pnr || 'N/A'}`, 50, 275)
     .text(`Booking Date: ${invoiceData.booking?.bookingDate || 'N/A'}`, 50, 290)
     .text(`Status: ${invoiceData.booking?.status || 'N/A'}`, 50, 305);
  
  // Add another horizontal line
  doc.strokeColor('#cccccc')
     .lineWidth(1)
     .moveTo(50, 330)
     .lineTo(550, 330)
     .stroke();
  
  // Ticket Table Header
  const tableTop = 350;
  doc.fontSize(10)
     .font('Helvetica-Bold')
     .text('TICKET', 50, tableTop)
     .text('PASSENGER', 150, tableTop)
     .text('FLIGHT', 250, tableTop)
     .text('ROUTE', 350, tableTop)
     .text('AMOUNT', 475, tableTop, { align: 'right' });
  
  // Add a horizontal line for table header
  doc.strokeColor('#cccccc')
     .lineWidth(1)
     .moveTo(50, tableTop + 15)
     .lineTo(550, tableTop + 15)
     .stroke();
  
  // Ticket Table Content
  let y = tableTop + 30;
  let totalAmount = 0;
  
  if (invoiceData.tickets && invoiceData.tickets.length > 0) {
    invoiceData.tickets.forEach((ticket: any, i: number) => {
      // Check if we need a new page
      if (y > 700) {
        doc.addPage();
        y = 50;
        
        // Add table header to new page
        doc.fontSize(10)
           .font('Helvetica-Bold')
           .text('TICKET', 50, y)
           .text('PASSENGER', 150, y)
           .text('FLIGHT', 250, y)
           .text('ROUTE', 350, y)
           .text('AMOUNT', 475, y, { align: 'right' });
        
        // Add a horizontal line for table header
        doc.strokeColor('#cccccc')
           .lineWidth(1)
           .moveTo(50, y + 15)
           .lineTo(550, y + 15)
           .stroke();
        
        y += 30;
      }
      
      doc.fontSize(9)
         .font('Helvetica')
         .text(ticket.ticketNumber || 'N/A', 50, y)
         .text(ticket.passengerName || 'N/A', 150, y)
         .text(ticket.flightNumber || 'N/A', 250, y)
         .text(`${ticket.origin || ''} → ${ticket.destination || ''}`, 350, y)
         .text(`$${ticket.totalPrice?.toFixed(2) || '0.00'}`, 475, y, { align: 'right' });
      
      totalAmount += ticket.totalPrice || 0;
      y += 20;
    });
  } else {
    doc.fontSize(10)
       .font('Helvetica')
       .text('No tickets found', 50, y);
    y += 20;
  }
  
  // Add a horizontal line after the table
  doc.strokeColor('#cccccc')
     .lineWidth(1)
     .moveTo(50, y + 10)
     .lineTo(550, y + 10)
     .stroke();
  
  // Payment Summary
  y += 30;
  
  doc.fontSize(12)
     .font('Helvetica-Bold')
     .text('PAYMENT SUMMARY', 50, y);
  y += 20;
  
  doc.fontSize(10)
     .font('Helvetica')
     .text('Total Amount:', 350, y)
     .text(`$${invoiceData.booking?.totalAmount?.toFixed(2) || '0.00'}`, 475, y, { align: 'right' });
  y += 15;
  
  doc.text('Amount Paid:', 350, y)
     .text(`$${invoiceData.booking?.paidAmount?.toFixed(2) || '0.00'}`, 475, y, { align: 'right' });
  y += 15;
  
  doc.font('Helvetica-Bold')
     .text('Outstanding Amount:', 350, y)
     .text(`$${invoiceData.booking?.outstandingAmount?.toFixed(2) || '0.00'}`, 475, y, { align: 'right' });
  
  // Payment Information
  y += 40;
  doc.fontSize(12)
     .font('Helvetica-Bold')
     .text('PAYMENT INFORMATION', 50, y);
  y += 20;
  
  if (invoiceData.payments && invoiceData.payments.length > 0) {
    doc.fontSize(10)
       .font('Helvetica-Bold')
       .text('PAYMENT #', 50, y)
       .text('DATE', 150, y)
       .text('METHOD', 250, y)
       .text('STATUS', 350, y)
       .text('AMOUNT', 475, y, { align: 'right' });
    y += 15;
    
    // Add a horizontal line for payment table header
    doc.strokeColor('#cccccc')
       .lineWidth(1)
       .moveTo(50, y)
       .lineTo(550, y)
       .stroke();
    y += 15;
    
    invoiceData.payments.forEach((payment: any) => {
      // Check if we need a new page
      if (y > 700) {
        doc.addPage();
        y = 50;
      }
      
      doc.fontSize(9)
         .font('Helvetica')
         .text(payment.paymentNumber || 'N/A', 50, y)
         .text(payment.date || 'N/A', 150, y)
         .text(payment.method?.replace(/_/g, ' ') || 'N/A', 250, y)
         .text(payment.status || 'N/A', 350, y)
         .text(`$${payment.amount?.toFixed(2) || '0.00'}`, 475, y, { align: 'right' });
      y += 20;
    });
  } else {
    doc.fontSize(10)
       .font('Helvetica')
       .text('No payments found', 50, y);
    y += 20;
  }
  
  // Notes
  if (invoiceData.booking?.notes) {
    y += 20;
    doc.fontSize(12)
       .font('Helvetica-Bold')
       .text('NOTES', 50, y);
    y += 15;
    
    doc.fontSize(10)
       .font('Helvetica')
       .text(invoiceData.booking.notes, 50, y, { width: 500 });
  }
  
  // Footer
  const pageCount = doc.bufferedPageRange().count;
  for (let i = 0; i < pageCount; i++) {
    doc.switchToPage(i);
    
    // Add page number
    doc.fontSize(8)
       .font('Helvetica')
       .text(
         `Page ${i + 1} of ${pageCount}`,
         50,
         doc.page.height - 50,
         { align: 'center', width: doc.page.width - 100 }
       );
    
    // Add footer text
    doc.fontSize(8)
       .font('Helvetica')
       .text(
         'Thank you for your business!',
         50,
         doc.page.height - 35,
         { align: 'center', width: doc.page.width - 100 }
       );
  }
  
  // Finalize the PDF
  doc.end();
};

/**
 * Generate a professional PDF receipt
 * @param receiptData The data to include in the receipt
 * @param stream The stream to write the PDF to
 */
export const generateReceiptPDF = (receiptData: any, stream: any) => {
  // Create a document
  const doc = new PDFDocument({ margin: 50 });
  
  // Pipe the PDF into the response stream
  doc.pipe(stream);
  
  // Add company logo if available
  if (receiptData.company?.logo) {
    try {
      doc.image(receiptData.company.logo, 50, 45, { width: 150 });
    } catch (error) {
      console.error("Error adding logo:", error);
    }
  }

  // Set up some document properties
  doc.font('Helvetica-Bold')
     .fontSize(20)
     .text('RECEIPT', 450, 50, { align: 'right' });
  
  // Add receipt number and date
  doc.fontSize(10)
     .font('Helvetica')
     .text(`Receipt #: ${receiptData.receipt?.receiptNumber || receiptData.payment?.paymentNumber}`, 450, 75, { align: 'right' })
     .text(`Date: ${receiptData.receipt?.date || new Date().toLocaleDateString()}`, 450, 90, { align: 'right' })
     .moveDown();
  
  // Add a horizontal line
  doc.strokeColor('#cccccc')
     .lineWidth(1)
     .moveTo(50, 125)
     .lineTo(550, 125)
     .stroke();
  
  // Company Information
  doc.fontSize(12)
     .font('Helvetica-Bold')
     .text('FROM:', 50, 140);
  
  doc.fontSize(10)
     .font('Helvetica')
     .text(receiptData.company?.name || 'Company Name', 50, 155)
     .text(receiptData.company?.address || 'Company Address', 50, 170)
     .text(`Phone: ${receiptData.company?.phone || 'N/A'}`, 50, 185)
     .text(`Email: ${receiptData.company?.email || 'N/A'}`, 50, 200);
  
  // Customer Information
  doc.fontSize(12)
     .font('Helvetica-Bold')
     .text('TO:', 300, 140);
  
  doc.fontSize(10)
     .font('Helvetica')
     .text(receiptData.customer?.name || 'Customer Name', 300, 155)
     .text(receiptData.customer?.email || 'Customer Email', 300, 170)
     .text(`Phone: ${receiptData.customer?.phone || 'N/A'}`, 300, 185);
  
  // Payment Information
  doc.fontSize(12)
     .font('Helvetica-Bold')
     .text('PAYMENT DETAILS:', 50, 245);
  
  doc.fontSize(10)
     .font('Helvetica')
     .text(`Payment Number: ${receiptData.payment?.paymentNumber || 'N/A'}`, 50, 260)
     .text(`Payment Date: ${receiptData.payment?.paymentDate || 'N/A'}`, 50, 275)
     .text(`Payment Method: ${receiptData.payment?.method?.replace(/_/g, ' ') || 'N/A'}`, 50, 290)
     .text(`Payment Status: ${receiptData.payment?.status || 'N/A'}`, 50, 305)
     .text(`Reference: ${receiptData.payment?.reference || 'N/A'}`, 50, 320);
  
  // Booking Information
  doc.fontSize(12)
     .font('Helvetica-Bold')
     .text('BOOKING DETAILS:', 300, 245);
  
  doc.fontSize(10)
     .font('Helvetica')
     .text(`Booking Number: ${receiptData.booking?.bookingNumber || 'N/A'}`, 300, 260)
     .text(`PNR: ${receiptData.booking?.pnr || 'N/A'}`, 300, 275)
     .text(`Booking Date: ${receiptData.booking?.bookingDate || 'N/A'}`, 300, 290);
  
  // Add another horizontal line
  doc.strokeColor('#cccccc')
     .lineWidth(1)
     .moveTo(50, 350)
     .lineTo(550, 350)
     .stroke();
  
  // Payment Amount
  doc.fontSize(14)
     .font('Helvetica-Bold')
     .text('AMOUNT PAID:', 50, 380);
  
  doc.fontSize(24)
     .font('Helvetica-Bold')
     .text(`$${receiptData.payment?.amount?.toFixed(2) || '0.00'}`, 200, 380);
  
  // Payment Tracking
  doc.fontSize(12)
     .font('Helvetica-Bold')
     .text('PAYMENT TRACKING:', 50, 430);
  
  doc.fontSize(10)
     .font('Helvetica')
     .text(`Total Amount: $${receiptData.receipt?.totalAmount?.toFixed(2) || '0.00'}`, 50, 450)
     .text(`Paid Amount: $${receiptData.receipt?.paidAmount?.toFixed(2) || '0.00'}`, 50, 465)
     .text(`Remaining Amount: $${receiptData.receipt?.remainingAmount?.toFixed(2) || '0.00'}`, 50, 480);
  
  // Sender Information
  if (receiptData.payment?.senderName || receiptData.payment?.senderPhone) {
    doc.fontSize(12)
       .font('Helvetica-Bold')
       .text('SENDER INFORMATION:', 300, 430);
    
    doc.fontSize(10)
       .font('Helvetica')
       .text(`Sender Name: ${receiptData.payment?.senderName || 'N/A'}`, 300, 450)
       .text(`Sender Phone: ${receiptData.payment?.senderPhone || 'N/A'}`, 300, 465);
    
    if (receiptData.payment?.senderDetails) {
      doc.text('Additional Details:', 300, 480)
         .text(receiptData.payment.senderDetails, 300, 495, { width: 250 });
    }
  }
  
  // Transaction Information
  doc.fontSize(12)
     .font('Helvetica-Bold')
     .text('TRANSACTION INFORMATION:', 50, 530);
  
  doc.fontSize(10)
     .font('Helvetica');
  
  let y = 550;
  if (receiptData.createdBy) {
    doc.text(`Created By: ${receiptData.createdBy.name || 'N/A'}`, 50, y);
    y += 15;
  }
  
  if (receiptData.receivedBy) {
    doc.text(`Received By: ${receiptData.receivedBy.name || 'N/A'}`, 50, y);
    y += 15;
  }
  
  // Notes
  if (receiptData.payment?.notes) {
    y += 20;
    doc.fontSize(12)
       .font('Helvetica-Bold')
       .text('NOTES:', 50, y);
    y += 15;
    
    doc.fontSize(10)
       .font('Helvetica')
       .text(receiptData.payment.notes, 50, y, { width: 500 });
  }
  
  // Add a horizontal line
  doc.strokeColor('#cccccc')
     .lineWidth(1)
     .moveTo(50, doc.page.height - 100)
     .lineTo(550, doc.page.height - 100)
     .stroke();
  
  // Footer
  doc.fontSize(10)
     .font('Helvetica-Bold')
     .text('Thank you for your payment!', 50, doc.page.height - 80, { align: 'center', width: 500 });
  
  doc.fontSize(8)
     .font('Helvetica')
     .text('This receipt is proof of payment. Please retain for your records.', 50, doc.page.height - 60, { align: 'center', width: 500 });
  
  // Finalize the PDF
  doc.end();
};
