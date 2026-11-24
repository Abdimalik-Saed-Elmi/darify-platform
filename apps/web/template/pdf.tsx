'use client';
import React, { useRef, forwardRef, useImperativeHandle, useState, useEffect } from 'react';
import { Printer } from 'lucide-react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas-pro';
import QRCode from 'qrcode';

interface FlightData {
  leg: number;
  flightNumber: string;
  date: string;
  type: 'OUTBOUND' | 'RETURN';
  departure: {
    city: string;
    code: string;
    time: string;
    terminal: string;
  };
  arrival: {
    city: string;
    code: string;
    time: string;
    terminal: string;
  };
  bookingClass: string;
  baggageAllowance: string;
  status: string;
}

interface PassengerInfo {
  name: string;
  type?: 'ADULT' | 'CHILD' | 'INFANT';
  seat: string;
  ticketNumber: string;
}

interface TicketData {
  id?: string; // Ticket ID for verification QR code
  bookingReference: string;
  pnr: string;
  companyLogo?: string;
  companyName?: string;
  fareClass?: string;
  passenger: PassengerInfo | PassengerInfo[]; // Support single or multiple passengers
  flights: FlightData[];
  fare: {
    baseFare: number;
    taxes: number;
    extras: number;
    total: number;
    currency: string; // Should be 'KSH' or 'Ksh'
  };
  payment: {
    method: string;
    referenceNo: string;
    cardHolder: string;
    agency: string;
  };
}

interface TravelDocumentProps {
  data: TicketData;
}

export interface TravelDocumentRef {
  handleDownloadPDF: () => Promise<void>;
}

const formatKsh = (n: number) =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const TravelDocument = forwardRef<TravelDocumentRef, TravelDocumentProps>(({ data }, ref) => {
  const componentRef = useRef<HTMLDivElement>(null);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);

  // Generate QR code from ticket ID
  useEffect(() => {
    const generateQRCode = async () => {
      if (!data.id) return;
      
      try {
        const baseUrl = process.env.NEXT_PUBLIC_APP_URL || (typeof window !== 'undefined' ? window.location.origin : '');
        const verifyUrl = `${baseUrl}/ticket/${data.id}/verify`;
        const qrCodeDataUrl = await QRCode.toDataURL(verifyUrl, {
          width: 200,
          margin: 2,
          color: {
            dark: '#000000',
            light: '#FFFFFF'
          }
        });
        setQrCodeDataUrl(qrCodeDataUrl);
      } catch (error) {
        console.error('Error generating QR code:', error);
      }
    };

    generateQRCode();
  }, [data.id]);

  // Helper function to preload images and convert to base64 using proxy (optimized for speed)
  const preloadAndConvertImages = async (element: HTMLElement): Promise<void> => {
    const images = element.querySelectorAll('img');
    if (images.length === 0) {
      return;
    }

    // Track processed URLs to avoid duplicate fetches
    const processedUrls = new Map<string, string>();
    
    const convertImageToBase64 = async (img: HTMLImageElement): Promise<string | null> => {
      const originalSrc = img.src;
      
      // Skip if already a data URL
      if (originalSrc.startsWith('data:')) {
        return originalSrc;
      }

      // Skip local images (same origin) - they should work without conversion
      if (originalSrc.startsWith('/') || originalSrc.startsWith(window.location.origin)) {
        // Try canvas method for same-origin images (faster)
        if (img.complete && img.naturalWidth > 0) {
          try {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            if (ctx) {
              canvas.width = img.naturalWidth;
              canvas.height = img.naturalHeight;
              ctx.drawImage(img, 0, 0);
              return canvas.toDataURL('image/png');
            }
          } catch (error) {
            // Canvas failed, continue with proxy
          }
        }
        // If canvas fails, return original (should work with html2canvas)
        return originalSrc;
      }

      // Check if we've already processed this URL
      if (processedUrls.has(originalSrc)) {
        return processedUrls.get(originalSrc) || null;
      }

      try {
        // Use proxy endpoint to avoid CORS issues (server-side fetch)
        const proxyUrl = `/api/proxy-image?url=${encodeURIComponent(originalSrc)}`;
        
        // Add timeout to prevent hanging (reduced to 3 seconds for speed)
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3000);
        
        const response = await fetch(proxyUrl, { signal: controller.signal });
        clearTimeout(timeoutId);
        
        if (!response.ok) {
          throw new Error('Failed to fetch image via proxy');
        }

        const blob = await response.blob();
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });

        // Cache the result
        processedUrls.set(originalSrc, base64);
        return base64;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          console.warn('Image fetch timeout:', originalSrc);
        } else {
          console.warn('Failed to convert image to base64 via proxy:', originalSrc, error);
        }
        // Return original src as fallback
        return originalSrc;
      }
    };

    // Convert all images to base64 in parallel (faster)
    const conversionPromises = Array.from(images).map(async (img: HTMLImageElement) => {
      try {
        // Skip if already a data URL
        if (img.src.startsWith('data:')) {
          return;
        }

        // Quick check if image is loaded (don't wait long)
        if (!img.complete || img.naturalWidth === 0) {
          // Wait max 1 second for image to load
          await new Promise<void>((resolve) => {
            if (img.complete && img.naturalWidth > 0) {
              resolve();
              return;
            }

            const timeout = setTimeout(() => {
              resolve(); // Continue even if timeout
            }, 1000); // Reduced to 1 second

            const cleanup = () => {
              clearTimeout(timeout);
              img.removeEventListener('load', onLoad);
              img.removeEventListener('error', onError);
            };

            const onLoad = () => {
              cleanup();
              resolve();
            };

            const onError = () => {
              cleanup();
              resolve(); // Continue even on error
            };

            img.addEventListener('load', onLoad, { once: true });
            img.addEventListener('error', onError, { once: true });
          });
        }

        // Convert to base64 using proxy (only for external images)
        const base64 = await convertImageToBase64(img);
        
        // Update if we got a base64 string (or keep original for local images)
        if (base64 && base64.startsWith('data:')) {
          img.src = base64;
        }
      } catch (error) {
        console.warn('Error processing image:', img.src, error);
        // Continue with original image
      }
    });

    await Promise.all(conversionPromises);
    // Minimal wait for DOM to update
    await new Promise(resolve => setTimeout(resolve, 100));
  };

  const handleDownloadPDF = async () => {
    if (!componentRef.current) return;

    try {
      // Show loading state
      setIsGenerating(true);

      // Store original styles to restore later
      const element = componentRef.current;
      const originalStyles = {
        position: element.style.position,
        left: element.style.left,
        top: element.style.top,
        width: element.style.width,
        height: element.style.height,
        overflow: element.style.overflow,
        transform: element.style.transform,
        zIndex: element.style.zIndex,
      };

      // Force element to be visible and at full size (regardless of viewport)
      // This ensures consistent rendering across all screen sizes
      const A4_WIDTH_MM = 210;
      const MM_TO_PX = 3.779527559; // 1mm = 3.779527559px at 96 DPI
      const targetWidthPx = A4_WIDTH_MM * MM_TO_PX;
      
      // Temporarily position element to ensure full rendering
      element.style.position = 'fixed';
      element.style.left = '-9999px'; // Move off-screen but still render
      element.style.top = '0';
      element.style.width = `${targetWidthPx}px`; // Use pixel width for consistency
      element.style.height = 'auto';
      element.style.overflow = 'visible';
      element.style.transform = 'none';
      element.style.zIndex = '9999';
      element.style.backgroundColor = '#ffffff';
      
      // Ensure parent container allows full width
      const parent = element.parentElement;
      const originalParentStyles = parent ? {
        overflow: parent.style.overflow,
        width: parent.style.width,
        position: parent.style.position,
      } : null;
      
      if (parent) {
        parent.style.overflow = 'visible';
        parent.style.width = '100%';
        parent.style.position = 'relative';
      }

      // Wait for layout to update
      await new Promise(resolve => setTimeout(resolve, 300));

      // Only convert external images (skip data URLs and local images)
      await preloadAndConvertImages(element);
      
      // Wait to ensure everything is rendered
      await new Promise(resolve => setTimeout(resolve, 200));

      // Get actual dimensions - force recalculation
      const actualHeight = Math.max(
        element.scrollHeight || element.offsetHeight,
        element.getBoundingClientRect().height
      );
      
      // Use fixed width to ensure consistency across devices
      const canvas = await html2canvas(element, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        logging: false,
        backgroundColor: '#ffffff',
        imageTimeout: 8000,
        removeContainer: false, // Keep container for proper rendering
        foreignObjectRendering: false,
        width: targetWidthPx, // Fixed width based on A4 in pixels
        height: actualHeight,
        windowWidth: targetWidthPx,
        windowHeight: actualHeight,
        x: 0,
        y: 0,
        scrollX: 0,
        scrollY: 0,
        onclone: (clonedDoc, clonedElement) => {
          // Ensure the cloned element has proper dimensions
          const clonedEl = clonedElement as HTMLElement;
          clonedEl.style.width = `${targetWidthPx}px`;
          clonedEl.style.height = 'auto';
          clonedEl.style.position = 'relative';
          clonedEl.style.overflow = 'visible';
          clonedEl.style.backgroundColor = '#ffffff';
          
          // Ensure images are visible in the cloned document
          const clonedImages = clonedDoc.querySelectorAll('img');
          clonedImages.forEach((img: HTMLImageElement) => {
            img.style.display = 'block';
            img.style.visibility = 'visible';
            img.style.opacity = '1';
            img.style.maxWidth = '100%';
            img.style.height = 'auto';
          });
          
          // Ensure tables and other elements maintain their width
          const tables = clonedDoc.querySelectorAll('table');
          tables.forEach((table: HTMLTableElement) => {
            table.style.width = '100%';
            table.style.tableLayout = 'auto';
          });
        },
      });

      // Restore original styles
      element.style.position = originalStyles.position || '';
      element.style.left = originalStyles.left || '';
      element.style.top = originalStyles.top || '';
      element.style.width = originalStyles.width || '';
      element.style.height = originalStyles.height || '';
      element.style.overflow = originalStyles.overflow || '';
      element.style.transform = originalStyles.transform || '';
      element.style.zIndex = originalStyles.zIndex || '';
      element.style.backgroundColor = '';
      
      if (parent && originalParentStyles) {
        parent.style.overflow = originalParentStyles.overflow || '';
        parent.style.width = originalParentStyles.width || '';
        parent.style.position = originalParentStyles.position || '';
      }

      // Check if canvas has content
      if (canvas.width === 0 || canvas.height === 0) {
        throw new Error('Canvas is empty - no content to convert to PDF');
      }

      // Convert to JPEG with balanced quality/size (0.85 is good balance)
      const imgData = canvas.toDataURL('image/jpeg', 0.85);
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });
      
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();
      const imgHeightMm = (canvas.height * pdfWidth) / canvas.width;

      // Fit to full page width; scale height to fit one page so footer stays with content
      const scale = Math.min(1, pdfHeight / imgHeightMm);
      const w = pdfWidth * scale;
      const h = imgHeightMm * scale;
      const x = (pdfWidth - w) / 2;
      const y = (pdfHeight - h) / 2;

      pdf.addImage(imgData, 'JPEG', x, y, w, h, undefined, 'FAST');

      pdf.save(`Ticket_${data.bookingReference}.pdf`);
    } catch (error) {
      console.error('Error generating PDF:', error);
      alert('Failed to generate PDF. Please ensure all images are loaded and try again.');
    } finally {
      // Restore button state
      setIsGenerating(false);
    }
  };

  useImperativeHandle(ref, () => ({
    handleDownloadPDF
  }));

  return (
    <div className="flex flex-col items-center bg-zinc-100 min-h-screen p-4 font-sans overflow-x-auto">
      {/* A4 Container - Fixed width for consistent PDF generation */}
      <div
        ref={componentRef}
        className="w-[210mm] pt-[6mm] px-[12mm] pb-[10mm] shadow-2xl flex flex-col"
        style={{ 
          boxSizing: 'border-box', 
          backgroundColor: '#ffffff', 
          color: '#1a1a1a',
          minWidth: '210mm',
          maxWidth: '210mm',
          margin: '0 auto',
        }}
      >
        {/* Header */}
        <div className="flex justify-between items-center mb-2">
          {/* Company Logo */}
          <div className="w-36 h-36 flex items-center justify-center shrink-0">
            <img 
              src={"/ebb.png"} 
              alt={data.companyName || "EBB AIR"} 
              className="w-full h-full object-contain"
              loading="eager"
              decoding="sync"
              onError={(e) => {
                // Fallback to EBB logo if company logo fails to load
                const target = e.target as HTMLImageElement;
                if (target.src !== window.location.origin + "/ebb.png") {
                  target.src = "/ebb.png";
                }
              }}
              style={{ maxWidth: '100%', maxHeight: '100%', display: 'block', visibility: 'visible', opacity: 1 }}
            />
          </div>
          
          {/* QR Code - verification only, no numbers */}
          <div className="flex flex-col items-center justify-center shrink-0">
            {qrCodeDataUrl ? (
              <div className="bg-white p-2 rounded border border-gray-300">
                <img 
                  src={qrCodeDataUrl} 
                  alt="Ticket Verification QR Code" 
                  className="w-24 h-24"
                  style={{ display: 'block', visibility: 'visible', opacity: 1, maxWidth: '100%', height: 'auto' }}
                />
              </div>
            ) : data.id ? (
              <div className="w-24 h-24 bg-gray-200 rounded flex items-center justify-center">
                <span className="text-xs text-gray-500">Loading QR...</span>
              </div>
            ) : null}
          </div>
        </div>

        {/* Booking Status */}
        <div className="flex justify-between items-end mb-3">
          <div>
            <h1 className="text-xl font-normal">
              Your booking is <span className="font-bold" style={{ color: '#2563eb' }}>CONFIRMED</span>
            </h1>
            <p className="text-xs mt-1" style={{ color: '#4b5563' }}>Thank you for your booking</p>
          </div>
          <div className="text-right">
            <h2 className="text-lg font-bold">
              Booking Reference <span className="uppercase" style={{ color: '#2563eb' }}>{data.bookingReference}</span>
            </h2>
            <p className="text-xs mt-1" style={{ color: '#4b5563' }}>This is your booking reference number</p>
          </div>
        </div>

        {/* Passenger Details Table */}
        <div className="mb-4">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b-2 border-black text-sm font-bold">
                <th className="py-1.5 w-2/5">Passenger Name</th>
                <th className="py-1.5 w-1/6">Type</th>
                <th className="py-1.5 w-1/6">Seat</th>
                <th className="py-1.5 w-1/4">Ticket #</th>
              </tr>
            </thead>
            <tbody>
              {Array.isArray(data.passenger) ? (
                // Multiple passengers
                data.passenger.map((passenger, index) => (
                  <tr key={index} className="text-sm border-b border-gray-200">
                    <td className="py-2 font-medium uppercase">{passenger.name}</td>
                    <td className="py-2">
                      <span className="text-xs font-semibold px-2 py-0.5 rounded" style={{
                        backgroundColor: passenger.type === 'ADULT' ? '#dbeafe' : passenger.type === 'CHILD' ? '#fef3c7' : '#fce7f3',
                        color: passenger.type === 'ADULT' ? '#1e40af' : passenger.type === 'CHILD' ? '#92400e' : '#9f1239'
                      }}>
                        {passenger.type || 'ADULT'}
                      </span>
                    </td>
                    <td className="py-2">{passenger.seat}</td>
                    <td className="py-2 font-mono text-xs">{passenger.ticketNumber}</td>
                  </tr>
                ))
              ) : (
                // Single passenger (backward compatibility)
                <tr className="text-sm">
                  <td className="py-2 font-medium uppercase">{data.passenger.name}</td>
                  <td className="py-2">
                    <span className="text-xs font-semibold px-2 py-0.5 rounded bg-blue-100 text-blue-800">
                      {data.passenger.type || 'ADULT'}
                    </span>
                  </td>
                  <td className="py-2">{data.passenger.seat}</td>
                  <td className="py-2 font-mono text-xs">{data.passenger.ticketNumber}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Flight Itinerary */}
        <div className="mb-4">
          <h3 className="text-base font-bold mb-2">Flight Itinerary</h3>
          <div className="border-2 border-black">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-white text-[11px] font-bold uppercase" style={{ 
                  background: 'linear-gradient(135deg, #667eea 0%, #764ba2 50%, #f093fb 100%)',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
                }}>
                  <th className="py-2 px-2 border-r" style={{ borderColor: 'rgba(255,255,255,0.2)' }}>Leg</th>
                  <th className="py-2 px-2 border-r" style={{ borderColor: 'rgba(255,255,255,0.2)' }}>Flight #</th>
                  <th className="py-2 px-2 border-r" style={{ borderColor: 'rgba(255,255,255,0.2)' }}>Date</th>
                  <th className="py-2 px-2 border-r" style={{ borderColor: 'rgba(255,255,255,0.2)' }}>Departure</th>
                  <th className="py-2 px-2 border-r" style={{ borderColor: 'rgba(255,255,255,0.2)' }}>Arrival</th>
                  <th className="py-2 px-2 border-r" style={{ borderColor: 'rgba(255,255,255,0.2)' }}>Booking Class</th>
                  <th className="py-2 px-2 border-r" style={{ borderColor: 'rgba(255,255,255,0.2)' }}>Baggage Allowance</th>
                  <th className="py-2 px-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.flights.map((flight, index) => (
                  <tr key={index} className="text-[11px] border-b border-gray-300 hover:bg-gray-50">
                    <td className="py-2.5 px-2 font-bold text-center border-r border-gray-200">{flight.leg}</td>
                    <td className="py-2.5 px-2 font-bold border-r border-gray-200">{flight.flightNumber}</td>
                    <td className="py-2.5 px-2 border-r border-gray-200">{flight.date}</td>
                    <td className="py-2.5 px-2 border-r border-gray-200">
                      <div className="font-bold">{flight.departure.city} ({flight.departure.code}) {flight.departure.time}</div>
                      <div className="text-[10px]" style={{ color: '#4b5563' }}>{flight.departure.terminal}</div>
                    </td>
                    <td className="py-2.5 px-2 border-r border-gray-200">
                      <div className="font-bold">{flight.arrival.city} ({flight.arrival.code}) {flight.arrival.time}</div>
                      <div className="text-[10px]" style={{ color: '#4b5563' }}>{flight.arrival.terminal}</div>
                    </td>
                    <td className="py-2.5 px-2 border-r border-gray-200 font-medium">{flight.bookingClass}</td>
                    <td className="py-2.5 px-2 border-r font-bold text-center border-gray-200">5 kg</td>
                    <td className="py-2.5 px-2 font-bold uppercase">confirmed</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[10px] italic text-right mt-2" style={{ color: '#4b5563' }}>All timings are local</p>
        </div>

        {/* Fare & Payment Details */}
        <div className="mb-4">
          <h3 className="text-base font-bold mb-2">Fare & Payment Details</h3>
          <div className="grid grid-cols-2 gap-6">
            {/* Fare Details */}
            <div>
              <h4 className="text-sm font-bold border-b-2 border-black pb-1 mb-1.5">Fare Details</h4>
              <div className="space-y-1 text-sm">
                {data.fareClass && (
                  <div className="flex justify-between mb-2 pb-2 border-b" style={{ borderColor: '#d1d5db' }}>
                    <span className="font-medium">Fare Class</span>
                    <span className="font-bold uppercase">{data.fareClass}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Base fare</span>
                  <span className="font-medium">Ksh {formatKsh(data.fare.baseFare)}</span>
                </div>
                <div className="flex justify-between pt-1 border-t font-bold" style={{ borderColor: '#d1d5db' }}>
                  <span>Total Fare</span>
                  <span>Ksh {formatKsh(data.fare.total)}</span>
                </div>
              </div>
            </div>

            {/* Payment Details */}
            <div>
              <h4 className="text-sm font-bold border-b-2 border-black pb-1 mb-1.5">Payment Details</h4>
              <div className="space-y-1 text-sm">
                <div className="flex justify-between gap-4">
                  <span style={{ color: '#4b5563' }}>Paid by</span>
                  <span className="font-medium text-right">{data.payment.method}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span style={{ color: '#4b5563' }}>Passenger Name:</span>
                  <span className="font-medium text-right">{data.payment.cardHolder}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span style={{ color: '#4b5563' }}>Paid via :</span>
                  <span className="font-medium text-right">{data.payment.agency}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Policies */}
        <div className="space-y-2 text-[11px] leading-relaxed" style={{ color: '#1f2937' }}>
          <section>
            <h5 className="font-bold text-sm mb-0.5">Baggage Allowance</h5>
            <p>Checked Baggage: <span className="font-bold">5 kg</span> per passenger + Carry-on: <span className="font-bold">5 kg</span> (max 55×38×22 cm).</p>
          </section>

          <section>
            <h5 className="font-bold text-sm mb-0.5">Hazardous Materials</h5>
            <p>Aerosols, fireworks, inflammables and devices with large lithium batteries (e.g. hoverboards) are not allowed in cabin or checked baggage.</p>
          </section>
        </div>

        {/* Footer - official, with contact numbers */}
        <footer className="mt-4 pt-5 border-t-2" style={{ borderColor: '#e5e7eb' }}>
          {/* Contact strip - clear, prominent numbers */}
          <div
            className="rounded-lg px-4 py-3 mb-4 text-center"
            style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}
          >
            <p className="text-[9px] uppercase tracking-widest font-bold mb-2" style={{ color: '#64748b' }}>
              Customer support &amp; reservations
            </p>
            <div className="flex flex-wrap justify-center items-center gap-x-6 gap-y-1">
              <a href="tel:+254722288868" className="text-sm font-bold tracking-wide hover:underline" style={{ color: '#1e40af', letterSpacing: '0.02em' }}>
                +254 722 288 868
              </a>
              <span className="text-gray-300 font-light" aria-hidden>|</span>
              <a href="tel:+254116082082" className="text-sm font-bold tracking-wide hover:underline" style={{ color: '#1e40af', letterSpacing: '0.02em' }}>
                +254 11 608 2082
              </a>
              <span className="text-gray-300 font-light" aria-hidden>|</span>
              <a href="mailto:info@ebblinkaviation.co.ke" className="text-sm font-bold tracking-wide hover:underline" style={{ color: '#1e40af', letterSpacing: '0.02em' }}>
                info@ebblinkaviation.co.ke
              </a>
            </div>
            <p className="text-[10px] mt-1.5" style={{ color: '#64748b' }}>
              For assistance, contact your travel agency or EBB Air.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-[10px] leading-relaxed" style={{ color: '#475569' }}>
            <div>
              <h6 className="font-bold uppercase tracking-wide mb-1.5 text-[9px]" style={{ color: '#0f172a' }}>Important notice</h6>
              <p>This document is your proof of booking. Present it at check-in with a valid ID. All times are local. Terms and conditions apply.</p>
            </div>
            <div>
              <h6 className="font-bold uppercase tracking-wide mb-1.5 text-[9px]" style={{ color: '#0f172a' }}>Booking reference</h6>
              <p><span className="font-bold uppercase" style={{ color: '#2563eb' }}>{data.bookingReference}</span></p>
              <p className="mt-1">Thank you for flying with EBB Air.</p>
            </div>
            <div>
              <h6 className="font-bold uppercase tracking-wide mb-1.5 text-[9px]" style={{ color: '#0f172a' }}>Legal</h6>
              <p>© {new Date().getFullYear()} EBB Air. All rights reserved. Conditions of carriage apply.</p>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t text-[9px] text-center" style={{ borderColor: '#e2e8f0', color: '#94a3b8' }}>
            This e-ticket has been issued by EBB Air. For assistance, contact your travel agency or the numbers and email above.
          </div>

          {/* Footer gradient stroke - blue end line */}
          <div
            className="w-full mt-4"
            style={{
              height: '10px',
              background: 'linear-gradient(90deg, #4f46e5 0%, #6366f1 25%, #7c3aed 50%, #a855f7 75%, #ec4899 100%)',
              borderRadius: '0 0 2px 2px',
            }}
            aria-hidden
          />
        </footer>
      </div>

      {/* Action Buttons */}
      <div className="mt-8 flex gap-4 no-print">
        <button
          onClick={handleDownloadPDF}
          disabled={isGenerating}
          className="flex items-center gap-2 bg-red-600 text-white px-6 py-3 rounded-lg font-bold hover:bg-red-700 transition-colors shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Printer className="w-5 h-5" />
          {isGenerating ? 'Generating PDF...' : 'Download PDF'}
        </button>
      </div>
    </div>
  );
});

TravelDocument.displayName = 'TravelDocument';

export default TravelDocument;
