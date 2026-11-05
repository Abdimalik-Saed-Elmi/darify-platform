'use client';
import React, { useRef, forwardRef, useImperativeHandle } from 'react';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas-pro';

export interface BoardingPassData {
  // Passenger information
  passengerName: string;
  
  // Flight information
  flightNumber: string;
  gate?: string;
  seat: string;
  boardingTime: string;
  date: string;
  
  // Airport codes
  fromCode: string;
  toCode: string;
  
  // Company information
  companyName?: string;
  companyLogo?: string;
  
  // Additional information
  ticketNumber?: string;
  pnr?: string;
  fareClass?: string;
}

interface BoardingPassProps {
  data: BoardingPassData;
}

export interface BoardingPassRef {
  downloadPDF: () => Promise<void>;
}

const BoardingPass = forwardRef<BoardingPassRef, BoardingPassProps>(({ data }, ref) => {
  const boardingPassRef = useRef<HTMLDivElement>(null);
  const downloadPDF = async () => {
    if (!boardingPassRef.current) return;

    try {
      const canvas = await html2canvas(boardingPassRef.current, {
        scale: 3,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff',
        logging: false,
        imageTimeout: 15000,
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.95);
      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: [203, 76],
      });

      const imgWidth = 203;
      const imgHeight = 76;

      pdf.addImage(imgData, 'JPEG', 0, 0, imgWidth, imgHeight, '', 'SLOW');
      pdf.save(`boarding-pass-${data.passengerName.replace(/\s+/g, '-')}.pdf`);
    } catch (error) {
      console.error('Error generating PDF:', error);
    }
  };

  useImperativeHandle(ref, () => ({
    downloadPDF,
  }));

  return (
    <div ref={boardingPassRef} className="relative w-[250mm] h-[80mm] bg-white">
      {/* Background Image */}
      <div className="absolute inset-0">
        <img
          src="/boarding/boarding-pass.png"
          alt="Boarding Pass Template"
          className="w-full h-full object-cover"
        />
      </div>

      {/* Content Overlay */}
      <div className="absolute inset-0 flex">
        {/* Left Section - Main Boarding Pass */}
        <div className="flex-[3] relative">
          {/* Company Logo (Top Left) */}
          {data.companyLogo && (
            <div className="absolute top-10 left-8">
              <p className="text-white text-xl font-bold tracking-wider">
                {data.companyName}
              </p>
            </div>
          )}

          {/* Company Name (Top Left - if no logo) */}
          {!data.companyLogo && data.companyName && (
            <div className="absolute top-8 left-8">
              <p className="text-white text-xl font-bold tracking-wider">
                {data.companyName}
              </p>
            </div>
          )}

          {/* Passenger Name */}
          <div className="absolute" style={{ top: '80px', left: '225px' }}>
            <p className="text-blue-900 text-2xl font-black uppercase tracking-wide">
              {data.passengerName}
            </p>
          </div>

          {/* Flight Number */}
          <div className="absolute" style={{ top: '130px', left: '150px' }}>
            <p className="text-blue-900 text-lg font-black uppercase">
              {data.flightNumber}
            </p>
          </div>

          {/* Gate */}
          <div className="absolute" style={{ top: '130px', left: '270px' }}>
            <p className="text-blue-900 text-lg font-black uppercase">
              {data.gate || '03'}
            </p>
          </div>
          {/* Seat */}
          <div className="absolute" style={{ top: '120px', left: '590px' }}>
            <p className="text-white text-4xl font-black uppercase">
              {data.seat}
            </p>
          </div>

          {/* Seat */}
          <div className="absolute" style={{ top: '175px', left: '150px' }}>
            <p className="text-blue-900 text-lg font-black uppercase">
              {data.seat}
            </p>
          </div>

          {/* Boarding Time */}
          <div className="absolute" style={{ top: '175px', left: '265px' }}>
            <p className="text-blue-900 text-lg font-black uppercase">
              {data.boardingTime}
            </p>
          </div>

          {/* From (USA) */}
          <div className="absolute" style={{ top: '225px', left: '140px' }}>
            <p className="text-blue-900 text-4xl font-black uppercase tracking-wider">
              {data.fromCode}
            </p>
          </div>

          {/* To (JPN) */}
          <div className="absolute" style={{ top: '225px', left: '333px' }}>
            <p className="text-blue-900 text-4xl font-black uppercase tracking-wider">
              {data.toCode}
            </p>
          </div>

          {/* Barcode Area - Left */}
          <div className="absolute" style={{ bottom: '105px', left: '-35px', rotate: '-90deg' }}>
            <svg width="200" height="50" className="opacity-90">
              {/* Generate barcode-like pattern */}
              {Array.from({ length: 40 }).map((_, i) => (
                <rect
                  key={i}
                  x={i * 5}
                  y={0}
                  width={Math.random() > 0.5 ? 3 : 2}
                  height={50}
                  fill="#000"
                />
              ))}
            </svg>
          </div>
        </div>

        {/* Right Section - Stub */}
        <div className="flex-1 relative">
          {/* Flight Number (Stub) */}
          <div className="absolute" style={{ top: '80px', left: '45px' }}>
            <p className="text-blue-900 text-sm font-black uppercase">
              {data.flightNumber}
            </p>
          </div>

          {/* Gate (Stub) */}
          <div className="absolute" style={{ top: '80px', left: '170px' }}>
            <p className="text-blue-900 text-sm font-black uppercase">
              {data.gate || '03'}
            </p>
          </div>

          {/* Seat (Stub) */}
          <div className="absolute" style={{ top: '125px', left: '45px' }}>
            <p className="text-blue-900 text-sm font-black uppercase">
              {data.seat}
            </p>
          </div>

          {/* Time (Stub) */}
          <div className="absolute" style={{ top: '125px', left: '170px' }}>
            <p className="text-blue-900 text-sm font-black uppercase">
              {data.boardingTime}
            </p>
          </div>

          {/* From (Stub) */}
          <div className="absolute" style={{ top: '165px', left: '45px' }}>
            <p className="text-blue-900 text-sm font-black uppercase">
              {data.fromCode}
            </p>
          </div>

          {/* To (Stub) */}
          <div className="absolute" style={{ top: '165px', left: '180px' }}>
            <p className="text-blue-900 text-sm font-black uppercase">
              {data.toCode}
            </p>
          </div>

          {/* Barcode Area - Right */}
          <div className="absolute" style={{ bottom: '45px', left: '40px' }}>
            <svg width="180" height="50" className="opacity-90">
              {/* Generate barcode-like pattern */}
              {Array.from({ length: 35 }).map((_, i) => (
                <rect
                  key={i}
                  x={i * 5}
                  y={0}
                  width={Math.random() > 0.5 ? 3 : 2}
                  height={50}
                  fill="#000"
                />
              ))}
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
});

BoardingPass.displayName = 'BoardingPass';

export default BoardingPass;

// Helper function to download boarding pass PDF
export const downloadBoardingPassPDF = async (
  data: BoardingPassData,
  companyName?: string,
  companyLogo?: string
) => {
  const boardingPassData: BoardingPassData = {
    ...data,
    companyName: companyName || data.companyName || 'SkyProperty',
    companyLogo: companyLogo || data.companyLogo,
  };

  // Create a temporary container
  const tempContainer = document.createElement('div');
  tempContainer.style.position = 'absolute';
  tempContainer.style.left = '-9999px';
  document.body.appendChild(tempContainer);

  // Create temporary div for rendering
  const tempDiv = document.createElement('div');
  tempDiv.style.width = '203mm';
  tempDiv.style.height = '76mm';
  tempContainer.appendChild(tempDiv);

  try {
    // Create the boarding pass HTML
    tempDiv.innerHTML = `
      <div style="position: relative; width: 203mm; height: 76mm; background: white;">
        <!-- Background Image -->
        <div style="position: absolute; inset: 0;">
          <img src="/boarding/boarding-pass.png" alt="Boarding Pass Template" style="width: 100%; height: 100%; object-fit: cover;" />
        </div>

        <!-- Content Overlay -->
        <div style="position: absolute; inset: 0; display: flex;">
          <!-- Left Section -->
          <div style="flex: 3; position: relative;">
            ${
              boardingPassData.companyLogo
                ? `<div style="position: absolute; top: 24px; left: 32px;">
                     <img src="${boardingPassData.companyLogo}" alt="${boardingPassData.companyName || 'Airline'}" style="height: 48px; width: auto; object-fit: contain;" />
                   </div>`
                : boardingPassData.companyName
                ? `<div style="position: absolute; top: 32px; left: 32px;">
                     <p style="color: white; font-size: 20px; font-weight: bold; letter-spacing: 0.05em; margin: 0;">
                       ${boardingPassData.companyName}
                     </p>
                   </div>`
                : ''
            }

            <div style="position: absolute; top: 135px; left: 75px;">
              <p style="color: #111827; font-size: 24px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.025em; margin: 0;">
                ${boardingPassData.passengerName}
              </p>
            </div>

            <div style="position: absolute; top: 135px; left: 465px;">
              <p style="color: #111827; font-size: 20px; font-weight: 900; text-transform: uppercase; margin: 0;">
                ${boardingPassData.flightNumber}
              </p>
            </div>

            <div style="position: absolute; top: 135px; left: 600px;">
              <p style="color: #111827; font-size: 20px; font-weight: 900; text-transform: uppercase; margin: 0;">
                ${boardingPassData.gate || '03'}
              </p>
            </div>

            <div style="position: absolute; top: 135px; left: 705px;">
              <p style="color: #111827; font-size: 20px; font-weight: 900; text-transform: uppercase; margin: 0;">
                ${boardingPassData.seat}
              </p>
            </div>

            <div style="position: absolute; top: 195px; left: 75px;">
              <p style="color: #111827; font-size: 20px; font-weight: 900; text-transform: uppercase; margin: 0;">
                ${boardingPassData.boardingTime}
              </p>
            </div>

            <div style="position: absolute; top: 195px; left: 465px;">
              <p style="color: #1e3a8a; font-size: 36px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.05em; margin: 0;">
                ${boardingPassData.fromCode}
              </p>
            </div>

            <div style="position: absolute; top: 195px; left: 710px;">
              <p style="color: #1e3a8a; font-size: 36px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.05em; margin: 0;">
                ${boardingPassData.toCode}
              </p>
            </div>
          </div>

          <!-- Right Section -->
          <div style="flex: 1; position: relative;">
            <div style="position: absolute; top: 65px; left: 35px;">
              <p style="color: #111827; font-size: 18px; font-weight: 900; text-transform: uppercase; margin: 0;">
                ${boardingPassData.flightNumber}
              </p>
            </div>

            <div style="position: absolute; top: 65px; left: 160px;">
              <p style="color: #111827; font-size: 18px; font-weight: 900; text-transform: uppercase; margin: 0;">
                ${boardingPassData.gate || '03'}
              </p>
            </div>

            <div style="position: absolute; top: 135px; left: 35px;">
              <p style="color: #111827; font-size: 20px; font-weight: 900; text-transform: uppercase; margin: 0;">
                ${boardingPassData.seat}
              </p>
            </div>

            <div style="position: absolute; top: 135px; left: 160px;">
              <p style="color: #111827; font-size: 20px; font-weight: 900; text-transform: uppercase; margin: 0;">
                ${boardingPassData.boardingTime}
              </p>
            </div>

            <div style="position: absolute; top: 195px; left: 40px;">
              <p style="color: #1e3a8a; font-size: 24px; font-weight: 900; text-transform: uppercase; margin: 0;">
                ${boardingPassData.fromCode}
              </p>
            </div>

            <div style="position: absolute; top: 195px; left: 155px;">
              <p style="color: #1e3a8a; font-size: 24px; font-weight: 900; text-transform: uppercase; margin: 0;">
                ${boardingPassData.toCode}
              </p>
            </div>
          </div>
        </div>
      </div>
    `;

    // Wait for images to load
    await new Promise((resolve) => setTimeout(resolve, 1000));

    // Generate canvas from HTML
    const canvas = await html2canvas(tempDiv, {
      scale: 3,
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#ffffff',
      logging: false,
      imageTimeout: 15000,
    });

    // Convert to PDF
    const imgData = canvas.toDataURL('image/jpeg', 0.95);
    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: [203, 76],
    });

    pdf.addImage(imgData, 'JPEG', 0, 0, 203, 76, '', 'SLOW');
    pdf.save(`boarding-pass-${boardingPassData.passengerName.replace(/\s+/g, '-')}.pdf`);
  } catch (error) {
    console.error('Error generating boarding pass PDF:', error);
    throw error;
  } finally {
    // Clean up
    document.body.removeChild(tempContainer);
  }
};

