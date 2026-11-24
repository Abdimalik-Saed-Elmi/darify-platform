'use client';
import React, { useRef } from 'react';
import { Printer } from 'lucide-react';
import BoardingPass from './boarding-pass';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas-pro';

const PrintBoardingPass = () => {
  const componentRef = useRef<HTMLDivElement>(null);

  const handleDownloadPDF = async () => {
    if (!componentRef.current) return;

    // Take a snapshot of the component
    const canvas = await html2canvas(componentRef.current, {
      scale: 3, // better quality
      useCORS: true,
      backgroundColor: '#ffffff',
    });

    const imgData = canvas.toDataURL('image/png');

    // Create PDF (same as real airline size: 203mm × 76mm)
    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: [203, 76],
    });

    // Add image to PDF
    pdf.addImage(imgData, 'PNG', 0, 0, 203, 76);

    // Save the file
    pdf.save('boarding-pass.pdf');
  };

  return (
    <div className="flex flex-col items-center gap-4 py-8">
      {/* Boarding Pass */}
      <div ref={componentRef} className="bg-white">
        <BoardingPass />
      </div>

      {/* Download Button */}
      <button
        onClick={handleDownloadPDF}
        className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 shadow-lg transition"
      >
        <Printer className="w-4 h-4" />
        Download PDF
      </button>
    </div>
  );
};

export default PrintBoardingPass;
