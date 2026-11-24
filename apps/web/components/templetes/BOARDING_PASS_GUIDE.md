# Professional Boarding Pass Component

A professional, image-based boarding pass component that overlays text on a template image. This component writes passenger and flight information on top of your custom boarding pass design.

## 🎨 Design

The boarding pass uses your template image (`/boarding/boarding-pass.png`) and overlays text at precise positions to match the design, creating a professional-looking boarding pass similar to real airline tickets.

## 📋 Features

- **Image-Based Template**: Uses your custom boarding pass background image
- **Precise Text Positioning**: Text overlays are positioned to match the template design
- **PDF Generation**: High-quality PDF output with multiple generation methods
- **Company Logo Support**: Optional company/airline logo display
- **Barcode-Like Graphics**: Automatically generated barcode visuals
- **Professional Styling**: Matches real airline boarding pass standards

## 🚀 Usage

### Basic Implementation

```tsx
import BoardingPass, { BoardingPassData, BoardingPassRef } from '@/components/templetes/boardingPass';
import { useRef } from 'react';
import { Button } from '@/components/ui/button';

function MyComponent() {
  const boardingPassRef = useRef<BoardingPassRef>(null);

  const boardingPassData: BoardingPassData = {
    passengerName: "DANIEL CALLEGO",
    flightNumber: "01234",
    gate: "03",
    seat: "20 A",
    boardingTime: "10:30",
    date: "2024-01-15",
    fromCode: "USA",
    toCode: "JPN",
    companyName: "SkyPort Airlines",
    companyLogo: "https://example.com/logo.png", // Optional
    ticketNumber: "TKT-123456789",
    pnr: "ABC123",
    fareClass: "EXECUTIVE CLASS"
  };

  const handleDownload = async () => {
    if (boardingPassRef.current) {
      await boardingPassRef.current.downloadPDF();
    }
  };

  return (
    <div>
      <BoardingPass ref={boardingPassRef} data={boardingPassData} />
      <Button onClick={handleDownload}>Download PDF</Button>
    </div>
  );
}
```

### Using the Helper Function

```tsx
import { downloadBoardingPassPDF, BoardingPassData } from '@/components/templetes/boardingPass';

const handleDownload = async () => {
  const data: BoardingPassData = {
    passengerName: "JOHN DOE",
    flightNumber: "SK101",
    gate: "A5",
    seat: "12B",
    boardingTime: "14:30",
    date: "2024-01-20",
    fromCode: "NYC",
    toCode: "LAX",
  };

  await downloadBoardingPassPDF(data, "My Airline", "https://example.com/logo.png");
};
```

## 📊 Data Structure

### BoardingPassData Interface

```typescript
interface BoardingPassData {
  // Required fields
  passengerName: string;        // Full passenger name (uppercase recommended)
  flightNumber: string;          // Flight number (e.g., "SK101")
  seat: string;                  // Seat number (e.g., "20 A")
  boardingTime: string;          // Boarding time (e.g., "10:30")
  date: string;                  // Flight date
  fromCode: string;              // Origin airport code (e.g., "USA", "NYC")
  toCode: string;                // Destination airport code (e.g., "JPN", "LAX")

  // Optional fields
  gate?: string;                 // Gate number (default: "03")
  companyName?: string;          // Airline/Company name
  companyLogo?: string;          // Logo URL
  ticketNumber?: string;         // Ticket reference number
  pnr?: string;                  // Passenger Name Record
  fareClass?: string;            // Fare class (e.g., "EXECUTIVE CLASS")
}
```

## 🎯 Text Positioning

The component overlays text at specific positions to match the template design:

### Left Section (Main Pass)
- **Company Logo**: Top-left (24px from top, 32px from left)
- **Passenger Name**: 135px from top, 75px from left
- **Flight Number**: 135px from top, 465px from left
- **Gate**: 135px from top, 600px from left
- **Seat**: 135px from top, 705px from left
- **Boarding Time**: 195px from top, 75px from left
- **From Code**: 195px from top, 465px from left (large blue text)
- **To Code**: 195px from top, 710px from left (large blue text)

### Right Section (Stub)
- **Flight Number**: 65px from top, 35px from left
- **Gate**: 65px from top, 160px from left
- **Seat**: 135px from top, 35px from left
- **Time**: 135px from top, 160px from left
- **From Code**: 195px from top, 40px from left
- **To Code**: 195px from top, 155px from left

## 🖼️ Template Requirements

Your boarding pass template image should:
- Be located at `/public/boarding/boarding-pass.png`
- Have dimensions of **203mm x 76mm** (landscape format)
- Include a dashed perforation line separating the main pass from the stub
- Have clear areas for text overlay (as shown in the reference images)
- Use a professional color scheme (typically blue/white)

## 📱 PDF Generation

The component provides two methods for PDF generation:

### Method 1: Using Ref (Component Instance)
```tsx
const boardingPassRef = useRef<BoardingPassRef>(null);

const handleDownload = async () => {
  if (boardingPassRef.current) {
    await boardingPassRef.current.downloadPDF();
  }
};
```

### Method 2: Using Helper Function (No Component Mount)
```tsx
import { downloadBoardingPassPDF } from '@/components/templetes/boardingPass';

await downloadBoardingPassPDF(data, "Company Name", "logoUrl");
```

Both methods generate high-quality PDFs with:
- **Scale**: 3x for crisp text rendering
- **Format**: Landscape 203mm x 76mm
- **Quality**: 95% JPEG compression
- **Output**: Professional-grade PDF file

## 🎨 Styling Guide

### Text Styles
- **Passenger Name**: 24px, black, bold, uppercase
- **Flight Number**: 20px, black, bold, uppercase
- **Gate/Seat**: 20px, black, bold, uppercase
- **Airport Codes**: 36px, blue (#1e3a8a), bold, uppercase
- **Company Name**: 20px, white, bold (if no logo)

### Colors
- **Primary Text**: `#111827` (gray-900)
- **Airport Codes**: `#1e3a8a` (blue-900)
- **Company Text**: `white` (when on blue background)
- **Barcode**: `black`

## 🔧 Customization

### Adding Custom Styling
You can customize the component by modifying the absolute positioning values in the component file:

```tsx
<div className="absolute" style={{ top: '135px', left: '75px' }}>
  <p className="text-gray-900 text-2xl font-black uppercase tracking-wide">
    {data.passengerName}
  </p>
</div>
```

### Adjusting for Different Templates
If your template has different dimensions or layout:
1. Update the positioning values in both component and PDF generation
2. Adjust text sizes to match your design
3. Modify the PDF format dimensions if needed

## 🧪 Testing

Visit `/test` to see a live demo with sample data. The test page includes:
- Live preview of the boarding pass
- Two download buttons (both methods)
- Sample data that matches the reference design
- Usage instructions

## 📦 Dependencies

- `jspdf`: PDF generation
- `html2canvas-pro`: HTML to canvas conversion
- `react`: Component framework
- Tailwind CSS: Styling

## 🎯 Integration Examples

### With Flight Data
```tsx
// Convert flight data to boarding pass format
const createBoardingPassFromFlight = (passenger, flight) => {
  return {
    passengerName: `${passenger.firstName} ${passenger.lastName}`.toUpperCase(),
    flightNumber: flight.flightNumber,
    gate: flight.gate || "TBD",
    seat: passenger.seatNumber,
    boardingTime: format(new Date(flight.departureTime), "HH:mm"),
    date: format(new Date(flight.departureTime), "yyyy-MM-dd"),
    fromCode: flight.origin,
    toCode: flight.destination,
    companyName: flight.company.name,
    companyLogo: flight.company.logo,
    ticketNumber: passenger.ticketNumber,
    pnr: passenger.booking.pnr,
    fareClass: passenger.seatClass
  };
};
```

### In a Dialog/Modal
```tsx
<Dialog>
  <DialogContent className="max-w-[210mm]">
    <BoardingPass ref={boardingPassRef} data={boardingPassData} />
    <Button onClick={() => boardingPassRef.current?.downloadPDF()}>
      Download
    </Button>
  </DialogContent>
</Dialog>
```

## 🎓 Best Practices

1. **Always use uppercase** for passenger names and airport codes
2. **Provide gate information** when available (defaults to "03")
3. **Include company logo** for branding consistency
4. **Test PDF output** before production deployment
5. **Ensure image loads** before PDF generation (1000ms timeout included)
6. **Validate data** before passing to component

## 🐛 Troubleshooting

### Text Not Aligned
- Check your template image dimensions (should be 203mm x 76mm)
- Adjust positioning values in the component

### Logo Not Showing
- Verify the logo URL is accessible
- Check for CORS issues with external images
- Ensure the logo is in a supported format (PNG, JPG, SVG)

### PDF Quality Issues
- Increase the `scale` parameter in html2canvas options
- Adjust JPEG quality (currently 0.95)
- Verify the template image is high resolution

## 📝 License

Part of the SkyPort Aviation System. All rights reserved.

## 👥 Support

For issues or questions, contact the development team or refer to the main project documentation.

