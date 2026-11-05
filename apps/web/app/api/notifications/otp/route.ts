import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface OTPEmailData {
  email: string;
  otp: string;
  userName?: string;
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
    connectionTimeout: 15000, // Increased from 10s to 15s
    greetingTimeout: 15000,
    socketTimeout: 15000,
    // Disable automatic retries to prevent long delays
    pool: false,
    maxConnections: 1,
    maxMessages: 1,
  } as any);
  return transporter;
}

function createOTPEmailTemplate(data: OTPEmailData): string {
  const userName = data.userName || "User";
  const otpCode = data.otp;
  
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Your Login Verification Code</title>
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
    .otp-container { 
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      padding: 30px; 
      border-radius: 10px; 
      margin: 30px 0; 
      text-align: center; 
    }
    .otp-code { 
      font-size: 42px; 
      font-weight: bold; 
      color: white; 
      letter-spacing: 8px; 
      margin: 20px 0; 
      font-family: 'Courier New', monospace;
    }
    .info-section { 
      background-color: #f8fafc; 
      padding: 20px; 
      border-radius: 8px; 
      margin: 20px 0; 
      border-left: 4px solid #2563eb; 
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
    .footer { 
      text-align: center; 
      margin-top: 30px; 
      padding-top: 20px; 
      border-top: 1px solid #e2e8f0; 
      color: #718096; 
      font-size: 14px; 
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="logo">🏢 SkyProperty</div>
      <h1 style="margin: 10px 0; color: #2563eb;">Login Verification Code</h1>
    </div>

    <p>Dear <strong>${userName}</strong>,</p>
    <p>You've requested to sign in to your SkyProperty account. Please use the verification code below to complete your login:</p>

    <div class="otp-container">
      <p style="color: white; margin: 0; font-size: 16px;">Your verification code is:</p>
      <div class="otp-code">${otpCode}</div>
      <p style="color: rgba(255,255,255,0.9); margin: 10px 0 0 0; font-size: 14px;">This code will expire in 10 minutes</p>
    </div>

    <div class="info-section">
      <h3 style="margin-top: 0; color: #2563eb;">📋 Important Information</h3>
      <ul style="margin: 10px 0; padding-left: 20px;">
        <li>This code is valid for <strong>10 minutes</strong> only</li>
        <li>Do not share this code with anyone</li>
        <li>If you didn't request this code, please ignore this email</li>
        <li>For security reasons, you have a maximum of 5 attempts to enter the code</li>
      </ul>
    </div>

    <div class="warning">
      <div class="warning-title">⚠️ Security Notice</div>
      <p style="margin: 10px 0; color: #92400e;">
        SkyProperty will never ask you for your password or verification code via email or phone. 
        If you receive such a request, it's likely a phishing attempt. Please report it immediately.
      </p>
    </div>

    <p>If you have any questions or need assistance, please don't hesitate to contact our support team.</p>

    <div class="footer">
      <p>Stay secure! 🔒</p>
      <p><strong>SkyProperty</strong></p>
      <p>Property management platform</p>
      <p style="font-size: 12px; color: #a0aec0; margin-top: 10px;">
        This is an automated email. Please do not reply to this message.
      </p>
    </div>
  </div>
</body>
</html>
  `;
}

async function sendOTPEmail(transporter: nodemailer.Transporter, data: OTPEmailData) {
  const html = createOTPEmailTemplate(data);
  const mailOptions = {
    from: `"SkyProperty" <${process.env.EMAIL_USER}>`,
    to: data.email,
    subject: `🔐 Your SkyProperty Login Verification Code: ${data.otp}`,
    html,
  };

  const emailPromise = transporter.sendMail(mailOptions);
  const timeoutPromise = new Promise((_, reject) =>
    setTimeout(() => reject(new Error("Email timeout after 12 seconds")), 12000)
  );

  return Promise.race([emailPromise, timeoutPromise]) as Promise<any>;
}

export async function POST(req: NextRequest) {
  try {
    // Validate API key
    const apiKey = req.headers.get('x-api-key') || req.headers.get('authorization')?.replace('Bearer ', '');
    const expectedApiKey = process.env.NOTIFICATION_API_KEY || process.env.API_KEY;

    if (!expectedApiKey) {
      console.error('❌ NOTIFICATION_API_KEY environment variable is not set');
      return NextResponse.json(
        { success: false, error: "SERVER_CONFIG_ERROR", message: "Server configuration error." },
        { status: 500 }
      );
    }

    if (!apiKey || apiKey !== expectedApiKey) {
      console.warn('⚠️ Invalid API key attempt to access OTP email endpoint');
      return NextResponse.json(
        { success: false, error: "UNAUTHORIZED", message: "Invalid API key." },
        { status: 401 }
      );
    }

    const body = (await req.json()) as OTPEmailData;

    if (!body.email || !body.otp) {
      return NextResponse.json(
        { success: false, error: "MISSING_DATA", message: "Email and OTP are required." },
        { status: 400 }
      );
    }

    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
      return NextResponse.json(
        { success: false, error: "SMTP_CONFIG_MISSING", message: "EMAIL_USER/EMAIL_PASS envs are required." },
        { status: 500 }
      );
    }

    const transporter = createTransporter();
    try {
      await transporter.verify();
    } catch (e) {
      // Continue; some providers block verify but send still works
    }

    try {
      await sendOTPEmail(transporter, body);
      console.log("✅ OTP email sent successfully to:", body.email);
      return NextResponse.json({ success: true, message: "OTP email sent successfully" });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      console.error("❌ OTP email send failed", { 
        to: body.email, 
        error: errorMessage,
        stack: err instanceof Error ? err.stack : undefined
      });
      return NextResponse.json(
        { success: false, error: "EMAIL_SEND_FAILED", message: `Failed to send OTP email: ${errorMessage}` },
        { status: 500 }
      );
    }
  } catch (error) {
    console.error("OTP notification API error", error);
    return NextResponse.json({ success: false, error: "INTERNAL_ERROR" }, { status: 500 });
  }
}

