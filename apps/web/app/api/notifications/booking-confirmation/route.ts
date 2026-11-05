import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Helper function to generate PDF from ticket URL
async function generateTicketPDF(bookingId: string, baseUrl: string): Promise<Buffer | null> {
  try {
    // Try to fetch PDF from the PDF generation API endpoint
    const pdfApiUrl = `${baseUrl}/api/tickets/${bookingId}/pdf`;
    
    try {
      const response = await fetch(pdfApiUrl, {
        method: 'GET',
        headers: {
          'Accept': 'application/pdf',
        },
      });

      if (response.ok) {
        const arrayBuffer = await response.arrayBuffer();
        return Buffer.from(arrayBuffer);
      } else {
        const errorText = await response.text();
        console.warn(`PDF API returned error: ${response.status} - ${errorText}`);
      }
    } catch (fetchError) {
      console.warn('Error fetching PDF from API:', fetchError);
    }

    // Fallback: Try to use puppeteer directly if available (using dynamic import)
    try {
      // Use dynamic import to avoid build-time errors
      const puppeteer = await import('puppeteer').catch(() => null);
      
      if (!puppeteer) {
        console.warn('Puppeteer not available, PDF generation will be skipped. Install puppeteer: npm install puppeteer');
        return null;
      }
      
      const browser = await puppeteer.default.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
      });

      try {
        const page = await browser.newPage();
        const ticketUrl = `${baseUrl}/ticket/${bookingId}`;
        
        // Navigate to ticket page and wait for it to load
        await page.goto(ticketUrl, { 
          waitUntil: 'networkidle0',
          timeout: 30000 
        });

        // Wait a bit for any dynamic content to render
        await new Promise(resolve => setTimeout(resolve, 2000));

        // Generate PDF
        const pdfBuffer = await page.pdf({
          format: 'A4',
          printBackground: true,
          margin: {
            top: '0mm',
            right: '0mm',
            bottom: '0mm',
            left: '0mm',
          },
        });

        return Buffer.from(pdfBuffer);
      } finally {
        await browser.close();
      }
    } catch (puppeteerError) {
      console.warn('Puppeteer error:', puppeteerError);
      return null;
    }
  } catch (error) {
    console.error('Error generating PDF:', error);
    return null;
  }
}

type PassengerEmailData = {
  passengerName: string;
  origin: string;
  destination: string;
  departureTime: string;
  arrivalTime: string;
  airlineName?: string;
  flightNumber?: string;
  bookingNumber: string;
  bookingId?: string; // Added booking ID for PDF generation
  checkInTime?: string;
  ticketDownloadUrl: string;
  tripType?: "ONE_WAY" | "ROUNDTRIP";
  returnFlight?: {
    origin: string;
    destination: string;
    departureTime: string;
    arrivalTime: string;
    checkInTime?: string;
    airlineName?: string;
    flightNumber?: string;
  };
};

interface EmailItem {
  email: string;
  name?: string;
  data: PassengerEmailData;
}

const SMTP_PORT = parseInt(process.env.SMTP_PORT || "587", 10);
const SMTP_SECURE_ENV = process.env.SMTP_SECURE;
// Use SSL/TLS only for port 465 by default; use STARTTLS (secure=false) for 587
const USE_SSL = SMTP_SECURE_ENV ? SMTP_SECURE_ENV === "true" : SMTP_PORT === 465;

function createTransporter() {
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.zoho.com",
    port: SMTP_PORT,
    secure: USE_SSL, // true for 465, false for 587 (STARTTLS)
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
    // For STARTTLS on 587, require TLS upgrade; for 465 SSL, this is ignored
    requireTLS: !USE_SSL,
    tls: {
      rejectUnauthorized: false,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 10000,
  } as any);
  return transporter;
}

function formatDate(dateString: string): string {
  if (!dateString || dateString.trim() === '') {
    return 'Not specified';
  }
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) {
      console.error(`Invalid date string: ${dateString}`);
      return 'Invalid date';
    }
    return date.toLocaleString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch (error) {
    console.error(`Error formatting date: ${error}`);
    return 'Invalid date';
  }
}

function generateCheckInTime(departureTime: string): string {
  if (!departureTime || departureTime.trim() === '') {
    return new Date().toISOString(); // Return current time if invalid
  }
  try {
    const departure = new Date(departureTime);
    if (isNaN(departure.getTime())) {
      console.error(`Invalid departure time: ${departureTime}`);
      return new Date().toISOString();
    }
    const checkIn = new Date(departure.getTime() - 3 * 60 * 60 * 1000);
    return checkIn.toISOString();
  } catch (error) {
    console.error(`Error generating check-in time: ${error}`);
    return new Date().toISOString();
  }
}

function createEmailTemplate(data: PassengerEmailData): string {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Flight Booking Confirmation</title>
  <style>
    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f4f4f4; }
    .container { background-color: white; padding: 30px; border-radius: 10px; box-shadow: 0 0 20px rgba(0,0,0,0.1); }
    .header { text-align: center; border-bottom: 3px solid #2563eb; padding-bottom: 20px; margin-bottom: 30px; }
    .logo { font-size: 28px; font-weight: bold; color: #2563eb; margin-bottom: 10px; }
    .flight-info { background-color: #f8fafc; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #2563eb; }
    .info-row { display: flex; justify-content: space-between; margin: 10px 0; padding: 8px 0; border-bottom: 1px solid #e2e8f0; }
    .info-row:last-child { border-bottom: none; }
    .label { font-weight: bold; color: #4a5568; margin-right: 15px; }
    .value { color: #2d3748; }
    .download-section { background-color: #e6fffa; padding: 20px; border-radius: 8px; margin: 20px 0; text-align: center; border: 2px solid #38b2ac; }
    .download-btn { display: inline-block; background-color: #2563eb; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; margin-top: 10px; }
    .download-btn:hover { background-color: #1d4ed8; }
    .footer { text-align: center; margin-top: 30px; padding-top: 20px; border-top: 1px solid #e2e8f0; color: #718096; font-size: 14px; }
    .warning { background-color: #fef3c7; border: 1px solid #f59e0b; padding: 15px; border-radius: 6px; margin: 20px 0; }
    .warning-title { font-weight: bold; color: #92400e; margin-bottom: 5px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="logo">🏢 SkyProperty</div>
      <h1>Flight Booking Confirmation</h1>
    </div>

    <p>Dear <strong>${data.passengerName}</strong>,</p>
    <p>Your ${data.tripType === 'ROUNDTRIP' ? 'roundtrip ' : ''}flight booking has been confirmed.</p>

    <div class="flight-info">
      <h3 style="margin-top: 0; color: #2563eb;">✈️ Outbound Flight</h3>
      <div class="info-row"><span class="label">Passenger Name:</span><span class="value">${data.passengerName}</span></div>
      <div class="info-row"><span class="label">Airline:</span><span class="value">${data.airlineName || ''}</span></div>
      <div class="info-row"><span class="label">Flight:</span><span class="value">${data.flightNumber || ''}</span></div>
      <div class="info-row"><span class="label">Route:</span><span class="value">${data.origin} → ${data.destination}</span></div>
      <div class="info-row"><span class="label">Booking Number:</span><span class="value">${data.bookingNumber}</span></div>
      <div class="info-row"><span class="label">Departure Time:</span><span class="value">${formatDate(data.departureTime)}</span></div>
      <div class="info-row"><span class="label">Arrival Time:</span><span class="value">${formatDate(data.arrivalTime)}</span></div>
      ${data.checkInTime ? `<div class="info-row"><span class="label">Check-in Time:</span><span class="value">${formatDate(data.checkInTime)}</span></div>` : ''}
    </div>

    ${data.tripType === 'ROUNDTRIP' && data.returnFlight ? `
    <div class="flight-info" style="border-left: 4px solid #10b981;">
      <h3 style="margin-top: 0; color: #10b981;">🔄 Return Flight</h3>
      <div class="info-row"><span class="label">Airline:</span><span class="value">${data.returnFlight.airlineName || ''}</span></div>
      <div class="info-row"><span class="label">Flight:</span><span class="value">${data.returnFlight.flightNumber || ''}</span></div>
      <div class="info-row"><span class="label">Route:</span><span class="value">${data.returnFlight.origin} → ${data.returnFlight.destination}</span></div>
      <div class="info-row"><span class="label">Departure Time:</span><span class="value">${formatDate(data.returnFlight.departureTime)}</span></div>
      <div class="info-row"><span class="label">Arrival Time:</span><span class="value">${formatDate(data.returnFlight.arrivalTime)}</span></div>
      ${data.returnFlight.checkInTime ? `<div class="info-row"><span class="label">Check-in Time:</span><span class="value">${formatDate(data.returnFlight.checkInTime)}</span></div>` : ''}
    </div>` : ''}

    <div class="warning">
      <div class="warning-title">⚠️ Important Reminders:</div>
      <ul style="margin: 10px 0; padding-left: 20px;">
        <li>Please arrive at the airport at least 2 hours before departure for international flights</li>
        <li>Bring a valid passport and this confirmation email</li>
        <li>Check-in opens 3 hours before departure and closes 1 hour before departure</li>
        <li>Download your ticket using the link below</li>
      </ul>
    </div>

    <div class="download-section">
      <h3 style="margin-top: 0; color: #38b2ac;">🎫 Download Your Ticket</h3>
      <p>Click the button below to download your travel document:</p>
      <a href="${data.ticketDownloadUrl}" class="download-btn">Download Ticket PDF</a>
    </div>

    <p>If you have any questions or need assistance, please don't hesitate to contact our customer service team.</p>

    <div class="footer">
      <p>Safe travels! ✈️</p>
      <p><strong>SkyProperty</strong></p>
      <p>Property management platform</p>
    </div>
  </div>
</body>
</html>
  `;
}

async function sendOne(transporter: nodemailer.Transporter, item: EmailItem, baseUrl: string) {
  const dataForTemplate: PassengerEmailData = { ...item.data } as PassengerEmailData;
  // Only generate check-in time if departure time is valid
  if (dataForTemplate.departureTime && dataForTemplate.departureTime.trim() !== '') {
    const outboundCheckIn = dataForTemplate.checkInTime || generateCheckInTime(dataForTemplate.departureTime);
    dataForTemplate.checkInTime = outboundCheckIn;
  } else {
    // If no departure time, set check-in time to empty (will show "Not specified" in email)
    dataForTemplate.checkInTime = dataForTemplate.checkInTime || '';
  }
  
  if (dataForTemplate.returnFlight) {
    if (dataForTemplate.returnFlight.departureTime && dataForTemplate.returnFlight.departureTime.trim() !== '') {
      if (!dataForTemplate.returnFlight.checkInTime) {
        dataForTemplate.returnFlight.checkInTime = generateCheckInTime(dataForTemplate.returnFlight.departureTime);
      }
    } else {
      dataForTemplate.returnFlight.checkInTime = dataForTemplate.returnFlight.checkInTime || '';
    }
  }
  const html = createEmailTemplate(dataForTemplate);
  
  // Prepare attachments
  const attachments: any[] = [];
  
  // Get booking ID - try from data first, then extract from ticket URL
  let bookingId = dataForTemplate.bookingId;
  if (!bookingId && dataForTemplate.ticketDownloadUrl) {
    // Extract booking ID from URL like /ticket/[id]
    const match = dataForTemplate.ticketDownloadUrl.match(/\/ticket\/([^\/\?]+)/);
    if (match && match[1]) {
      bookingId = match[1];
      console.log(`📋 Extracted booking ID from URL: ${bookingId}`);
    }
  }
  
  // Generate and attach PDF if booking ID is available
  if (bookingId) {
    console.log(`🔄 Attempting to generate PDF for booking ${bookingId} (${dataForTemplate.bookingNumber})`);
    try {
      const pdfBuffer = await generateTicketPDF(bookingId, baseUrl);
      if (pdfBuffer && pdfBuffer.length > 0) {
        attachments.push({
          filename: `ticket-${dataForTemplate.bookingNumber}.pdf`,
          content: pdfBuffer,
          contentType: 'application/pdf',
        });
        console.log(`✅ PDF generated and attached for booking ${dataForTemplate.bookingNumber} (${pdfBuffer.length} bytes)`);
      } else {
        console.warn(`⚠️ PDF generation returned empty buffer for booking ${dataForTemplate.bookingNumber}`);
      }
    } catch (error) {
      console.error(`❌ Error generating PDF for booking ${dataForTemplate.bookingNumber}:`, error);
      // Continue without PDF attachment
    }
  } else {
    console.warn(`⚠️ No booking ID available for PDF generation (booking: ${dataForTemplate.bookingNumber})`);
  }

  const mailOptions: any = {
    from: `"SkyProperty" <${process.env.EMAIL_USER}>`,
    to: item.email,
    subject: `✈️ Flight Booking Confirmation - ${item.data.bookingNumber}`,
    html,
  };

  // Only add attachments if we have them
  if (attachments.length > 0) {
    mailOptions.attachments = attachments;
    console.log(`📎 Email will include ${attachments.length} attachment(s)`);
  } else {
    console.log(`📧 Email will be sent without attachments`);
  }

  const emailPromise = transporter.sendMail(mailOptions);
  const timeoutPromise = new Promise((_, reject) =>
    setTimeout(() => reject(new Error("Email timeout after 30 seconds")), 30000)
  );
  return Promise.race([emailPromise, timeoutPromise]) as Promise<any>;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { emails?: EmailItem[] };
    const emails = Array.isArray(body.emails) ? body.emails.filter(e => e && e.email && e.data) : [];

    if (emails.length === 0) {
      return NextResponse.json({ success: false, error: "NO_RECIPIENTS", message: "No valid email recipients provided." }, { status: 400 });
    }

    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
      return NextResponse.json({ success: false, error: "SMTP_CONFIG_MISSING", message: "EMAIL_USER/EMAIL_PASS envs are required." }, { status: 500 });
    }

    // Get base URL for PDF generation
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 
                   process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 
                   req.headers.get('origin') || 
                   'http://localhost:3000';

    const transporter = createTransporter();
    try {
      await transporter.verify();
    } catch (e) {
      // Continue; some providers block verify but send still works
    }

    let success = 0;
    let failed = 0;

    await Promise.all(
      emails.map(async (item) => {
        try {
          await sendOne(transporter, item, baseUrl);
          success += 1;
        } catch (err) {
          failed += 1;
          console.error("Email send failed", { to: item.email, error: err instanceof Error ? err.message : String(err) });
        }
      })
    );

    return NextResponse.json({ success: true, sent: success, failed });
  } catch (error) {
    console.error("Notification API error", error);
    return NextResponse.json({ success: false, error: "INTERNAL_ERROR" }, { status: 500 });
  }
}


