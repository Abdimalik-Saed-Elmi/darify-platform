import nodemailer from 'nodemailer';

// Email configuration
const emailConfig = {
  user: process.env.EMAIL_USER || 'info@skyport.so',
  pass: process.env.EMAIL_PASS || 'E02kZzxWi7Xt',
};

// Create transporter with explicit settings and timeout handling
// Try port 465 with SSL if 587 doesn't work (firewall issues)
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '587');
const USE_SSL = SMTP_PORT === 465; // true for 465 (SSL), false for 587 (STARTTLS)

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.zoho.com',
  port: SMTP_PORT,
  secure: USE_SSL, // true for 465, false for 587
  auth: {
    user: emailConfig.user,
    pass: emailConfig.pass,
  },
  requireTLS: !USE_SSL, // Require TLS upgrade for port 587
  tls: {
    rejectUnauthorized: false, // Don't fail on invalid certificates
  },
  connectionTimeout: 15000, // Increased from 10s to 15s
  greetingTimeout: 15000,
  socketTimeout: 15000,
  // Disable automatic retries to prevent long delays
  pool: false,
  maxConnections: 1,
  maxMessages: 1,
} as any);

// Verify transporter configuration
// console.log(`📧 Email configuration: ${emailConfig.user} via ${process.env.SMTP_HOST || 'smtp.gmail.com'}:${SMTP_PORT} (SSL: ${USE_SSL})`);
transporter.verify((error, success) => {
  if (error) {
    // console.error('❌ Email transporter verification failed:', error);
    // console.log('💡 Tip: If you get connection timeout, check firewall and try port 465 or 587');
  } else {
    console.log('✅ Email transporter is ready to send emails');
  }
});

interface PassengerEmailData {
  passengerName: string;
  origin: string;
  destination: string;
  departureTime: string;
  arrivalTime: string;
  bookingNumber: string;
  checkInTime: string;
  ticketDownloadUrl: string;
  tripType?: 'ONE_WAY' | 'ROUNDTRIP';
  returnFlight?: {
    origin: string;
    destination: string;
    departureTime: string;
    arrivalTime: string;
    checkInTime: string;
  };
}

// Generate check-in time (3 hours before departure)
const generateCheckInTime = (departureTime: string): string => {
  if (!departureTime) {
    return new Date().toISOString(); // Return current time if invalid
  }
  try {
    const departure = new Date(departureTime);
    if (isNaN(departure.getTime())) {
      console.error(`Invalid departure time: ${departureTime}`);
      return new Date().toISOString();
    }
    const checkIn = new Date(departure.getTime() - (3 * 60 * 60 * 1000)); // 3 hours before
    return checkIn.toISOString();
  } catch (error) {
    console.error(`Error generating check-in time: ${error}`);
    return new Date().toISOString();
  }
};

// Format date for display
const formatDate = (dateString: string): string => {
  if (!dateString) {
    return 'Not specified';
  }
  try {
    const date = new Date(dateString);
    if (isNaN(date.getTime())) {
      console.error(`Invalid date string: ${dateString}`);
      return 'Invalid date';
    }
    return date.toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch (error) {
    console.error(`Error formatting date: ${error}`);
    return 'Invalid date';
  }
};

// Create email template
const createEmailTemplate = (data: PassengerEmailData): string => {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Flight Booking Confirmation</title>
    <style>
        body {
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
            line-height: 1.6;
            color: #333;
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
            background-color: #f4f4f4;
        }
        .container {
            background-color: white;
            padding: 30px;
            border-radius: 10px;
            box-shadow: 0 0 20px rgba(0,0,0,0.1);
        }
        .header {
            text-align: center;
            border-bottom: 3px solid #2563eb;
            padding-bottom: 20px;
            margin-bottom: 30px;
        }
        .logo {
            font-size: 28px;
            font-weight: bold;
            color: #2563eb;
            margin-bottom: 10px;
        }
        .flight-info {
            background-color: #f8fafc;
            padding: 20px;
            border-radius: 8px;
            margin: 20px 0;
            border-left: 4px solid #2563eb;
        }
        .info-row {
            display: flex;
            justify-content: space-between;
            margin: 10px 0;
            padding: 8px 0;
            border-bottom: 1px solid #e2e8f0;
        }
        .info-row:last-child {
            border-bottom: none;
        }
        .label {
            font-weight: bold;
            color: #4a5568;
        }
        .value {
            color: #2d3748;
        }
        .download-section {
            background-color: #e6fffa;
            padding: 20px;
            border-radius: 8px;
            margin: 20px 0;
            text-align: center;
            border: 2px solid #38b2ac;
        }
        .download-btn {
            display: inline-block;
            background-color: #2563eb;
            color: white;
            padding: 12px 24px;
            text-decoration: none;
            border-radius: 6px;
            font-weight: bold;
            margin-top: 10px;
        }
        .download-btn:hover {
            background-color: #1d4ed8;
        }
        .footer {
            text-align: center;
            margin-top: 30px;
            padding-top: 20px;
            border-top: 1px solid #e2e8f0;
            color: #718096;
            font-size: 14px;
        }
        .warning {
            background-color: #fef3c7;
            border: 1px solid #f59e0b;
            padding: 15px;
            border-radius: 6px;
            margin: 20px 0;
        }
        .warning-title {
            font-weight: bold;
            color: #92400e;
            margin-bottom: 5px;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <div class="logo">🏢 SkyProperty</div>
            <h1>Flight Booking Confirmation</h1>
        </div>

        <p>Dear <strong>${data.passengerName}</strong>,</p>
        
        <p>Thank you for choosing SkyProperty for your travel needs. Your ${data.tripType === 'ROUNDTRIP' ? 'roundtrip ' : ''}flight booking has been confirmed successfully!</p>

        <div class="flight-info">
            <h3 style="margin-top: 0; color: #2563eb;">✈️ Outbound Flight</h3>
            
            <div class="info-row">
                <span class="label">Passenger Name:</span>
                <span class="value">${data.passengerName}</span>
            </div>
            
            <div class="info-row">
                <span class="label">Route:</span>
                <span class="value">${data.origin} → ${data.destination}</span>
            </div>
            
            <div class="info-row">
                <span class="label">Booking Number:</span>
                <span class="value">${data.bookingNumber}</span>
            </div>
            
            <div class="info-row">
                <span class="label">Departure Time:</span>
                <span class="value">${formatDate(data.departureTime)}</span>
            </div>
            
            <div class="info-row">
                <span class="label">Arrival Time:</span>
                <span class="value">${formatDate(data.arrivalTime)}</span>
            </div>
            
            <div class="info-row">
                <span class="label">Check-in Time:</span>
                <span class="value">${formatDate(data.checkInTime)}</span>
            </div>
        </div>

        ${data.tripType === 'ROUNDTRIP' && data.returnFlight ? `
        <div class="flight-info" style="border-left: 4px solid #10b981;">
            <h3 style="margin-top: 0; color: #10b981;">🔄 Return Flight</h3>
            
            <div class="info-row">
                <span class="label">Route:</span>
                <span class="value">${data.returnFlight.origin} → ${data.returnFlight.destination}</span>
            </div>
            
            <div class="info-row">
                <span class="label">Departure Time:</span>
                <span class="value">${formatDate(data.returnFlight.departureTime)}</span>
            </div>
            
            <div class="info-row">
                <span class="label">Arrival Time:</span>
                <span class="value">${formatDate(data.returnFlight.arrivalTime)}</span>
            </div>
            
            <div class="info-row">
                <span class="label">Check-in Time:</span>
                <span class="value">${formatDate(data.returnFlight.checkInTime)}</span>
            </div>
        </div>
        ` : ''}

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
};

// Send booking confirmation email with timeout protection
/** Plain notification / transactional email (property management). */
export const sendSimpleMail = async (
  to: string,
  subject: string,
  textBody: string,
  fromLabel = 'Property Management',
): Promise<boolean> => {
  try {
    const mailOptions = {
      from: `"${fromLabel}" <${emailConfig.user}>`,
      to,
      subject,
      text: textBody,
    };
    const emailPromise = transporter.sendMail(mailOptions);
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Email timeout after 10 seconds')), 10000);
    });
    await Promise.race([emailPromise, timeoutPromise]);
    return true;
  } catch (error) {
    console.error('sendSimpleMail failed:', {
      to,
      error: error instanceof Error ? error.message : 'Unknown',
    });
    return false;
  }
};

export const sendBookingConfirmationEmail = async (
  passengerEmail: string,
  data: PassengerEmailData
): Promise<boolean> => {
  try {
    const checkInTime = generateCheckInTime(data.departureTime);
    
    const emailData = {
      ...data,
      checkInTime,
    };

    const mailOptions = {
      from: `"SkyProperty" <${emailConfig.user}>`,
      to: passengerEmail,
      subject: `✈️ Flight Booking Confirmation - ${data.bookingNumber}`,
      html: createEmailTemplate(emailData),
    };

    // Add timeout wrapper to prevent long waits
    const emailPromise = transporter.sendMail(mailOptions);
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Email timeout after 10 seconds')), 10000);
    });

    const result = await Promise.race([emailPromise, timeoutPromise]) as any;
    
    console.log('✅ Booking confirmation email sent successfully:', {
      to: passengerEmail,
      messageId: result?.messageId || 'unknown',
      bookingNumber: data.bookingNumber,
    });
    
    return true;
  } catch (error) {
    console.error('❌ Failed to send booking confirmation email:', {
      to: passengerEmail,
      error: error instanceof Error ? error.message : 'Unknown error',
      bookingNumber: data.bookingNumber,
    });
    return false;
  }
};

// Send multiple emails for multiple passengers
export const sendBookingConfirmationEmails = async (
  passengers: Array<{
    email: string;
    name: string;
    data: PassengerEmailData;
  }>
): Promise<{ success: number; failed: number }> => {
  let successCount = 0;
  let failedCount = 0;

  const emailPromises = passengers.map(async (passenger) => {
    const success = await sendBookingConfirmationEmail(passenger.email, passenger.data);
    if (success) {
      successCount++;
    } else {
      failedCount++;
    }
    return success;
  });

  await Promise.all(emailPromises);

  console.log(`📧 Email sending completed: ${successCount} successful, ${failedCount} failed`);
  
  return { success: successCount, failed: failedCount };
};

// Quick connection test function
export const testEmailConnection = async (): Promise<boolean> => {
  try {
    console.log('🔍 Testing email connection...');
    const startTime = Date.now();
    
    await new Promise((resolve, reject) => {
      transporter.verify((error, success) => {
        const duration = Date.now() - startTime;
        console.log(`⏱️ Connection test took ${duration}ms`);
        
        if (error) {
          console.error('❌ Connection test failed:', error.message);
          reject(error);
        } else {
          console.log('✅ Connection test successful');
          resolve(success);
        }
      });
    });
    
    return true;
  } catch (error) {
    console.error('❌ Email connection test failed:', error);
    return false;
  }
};

export default {
  sendBookingConfirmationEmail,
  sendBookingConfirmationEmails,
  sendSimpleMail,
  testEmailConnection,
};
