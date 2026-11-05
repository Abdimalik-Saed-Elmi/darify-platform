import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Generate PDF for a booking ticket
 * This endpoint uses puppeteer to render the ticket page and generate PDF
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: bookingId } = await params;
    
    if (!bookingId) {
      return NextResponse.json(
        { success: false, error: "Booking ID is required" },
        { status: 400 }
      );
    }

    // Try to use puppeteer if available (using dynamic import)
    let puppeteer: any;
    try {
      puppeteer = await import('puppeteer').catch(() => null);
      if (!puppeteer) {
        return NextResponse.json(
          { 
            success: false, 
            error: "PDF generation not available. Please install puppeteer: npm install puppeteer" 
          },
          { status: 503 }
        );
      }
      puppeteer = puppeteer.default;
    } catch (e) {
      return NextResponse.json(
        { 
          success: false, 
          error: "PDF generation not available. Please install puppeteer: npm install puppeteer" 
        },
        { status: 503 }
      );
    }

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 
                   process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 
                   req.headers.get('origin') || 
                   'http://localhost:3000';

    const ticketUrl = `${baseUrl}/ticket/${bookingId}`;

    const browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    try {
      const page = await browser.newPage();
      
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

      // Return PDF as response
      return new NextResponse(pdfBuffer, {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="ticket-${bookingId}.pdf"`,
        },
      });
    } finally {
      await browser.close();
    }
  } catch (error) {
    console.error('Error generating PDF:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Failed to generate PDF' 
      },
      { status: 500 }
    );
  }
}

