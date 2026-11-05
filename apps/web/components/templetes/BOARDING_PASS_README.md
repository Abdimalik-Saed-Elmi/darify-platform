# 🎫 Professional Boarding Pass Component - Quick Start

## Overview
A professional, image-based boarding pass component that overlays text on your custom template, matching the exact design of your reference images.

## 📁 Files Created
- `boardingPass.tsx` - Main component
- `BOARDING_PASS_GUIDE.md` - Comprehensive documentation
- Updated `frontend/app/test/page.tsx` - Live demo

## 🚀 Quick Start

### 1. Import the Component
```tsx
import BoardingPass, { 
  BoardingPassData, 
  BoardingPassRef,
  downloadBoardingPassPDF 
} from '@/components/templetes/boardingPass';
```

### 2. Prepare Your Data
```tsx
const data: BoardingPassData = {
  passengerName: "DANIEL CALLEGO",
  flightNumber: "01234",
  gate: "03",
  seat: "20 A",
  boardingTime: "10:30",
  date: "2024-01-15",
  fromCode: "USA",
  toCode: "JPN",
  companyName: "Your Company Name",
  companyLogo: "https://your-logo-url.png", // Optional
};
```

### 3. Render and Download
```tsx
const boardingPassRef = useRef<BoardingPassRef>(null);

return (
  <>
    <BoardingPass ref={boardingPassRef} data={data} />
    <Button onClick={() => boardingPassRef.current?.downloadPDF()}>
      Download PDF
    </Button>
  </>
);
```

## 🎯 Key Features

### ✅ What's Included
- ✨ Professional design matching your template
- 📄 High-quality PDF generation (2 methods)
- 🏢 Company logo support
- 📊 Barcode-like graphics
- 🎨 Precise text positioning
- 📱 Responsive layout
- 🔧 Fully customizable

### 📋 Template Setup
Place your boarding pass template at:
```
/public/boarding/boarding-pass.png
```
- **Dimensions**: 203mm x 76mm (landscape)
- **Format**: PNG, JPG, or SVG
- **Design**: Should match the blue/white professional style shown in reference

## 🎨 Text Positioning

The component automatically positions text to match your template:

### Main Boarding Pass (Left Side)
| Element | Position | Style |
|---------|----------|-------|
| Passenger Name | (135px, 75px) | 24px, Bold, Uppercase |
| Flight Number | (135px, 465px) | 20px, Bold, Uppercase |
| Gate | (135px, 600px) | 20px, Bold, Uppercase |
| Seat | (135px, 705px) | 20px, Bold, Uppercase |
| Boarding Time | (195px, 75px) | 20px, Bold, Uppercase |
| From Airport | (195px, 465px) | 36px, Blue, Bold |
| To Airport | (195px, 710px) | 36px, Blue, Bold |

### Boarding Stub (Right Side)
| Element | Position | Style |
|---------|----------|-------|
| Flight Number | (65px, 35px) | 18px, Bold |
| Gate | (65px, 160px) | 18px, Bold |
| Seat | (135px, 35px) | 20px, Bold |
| Time | (135px, 160px) | 20px, Bold |
| From Airport | (195px, 40px) | 24px, Blue, Bold |
| To Airport | (195px, 155px) | 24px, Blue, Bold |

## 📱 Two Ways to Generate PDFs

### Method 1: Component Ref
```tsx
const ref = useRef<BoardingPassRef>(null);
<BoardingPass ref={ref} data={data} />
<Button onClick={() => ref.current?.downloadPDF()}>Download</Button>
```

### Method 2: Helper Function (No Component)
```tsx
await downloadBoardingPassPDF(data, "Company", "logoUrl");
```

## 🧪 Test It Out

Visit `/test` in your browser to see:
- ✅ Live preview with sample data
- ✅ Both download methods working
- ✅ Sample data matching your reference design
- ✅ Usage instructions

## 📊 Data Structure

```typescript
interface BoardingPassData {
  // Required
  passengerName: string;
  flightNumber: string;
  seat: string;
  boardingTime: string;
  date: string;
  fromCode: string;
  toCode: string;
  
  // Optional
  gate?: string;
  companyName?: string;
  companyLogo?: string;
  ticketNumber?: string;
  pnr?: string;
  fareClass?: string;
}
```

## 🎯 Real-World Integration

### With Backend Data
```tsx
const boardingPassData = {
  passengerName: `${passenger.firstName} ${passenger.lastName}`.toUpperCase(),
  flightNumber: flight.flightNumber,
  gate: flight.gate || "TBD",
  seat: passenger.seatNumber,
  boardingTime: format(new Date(flight.departureTime), "HH:mm"),
  date: format(new Date(flight.departureTime), "yyyy-MM-dd"),
  fromCode: flight.origin,
  toCode: flight.destination,
  companyName: company.name,
  companyLogo: company.logo,
  ticketNumber: ticket.ticketNumber,
  pnr: booking.pnr,
  fareClass: passenger.seatClass
};
```

### In Existing Dialogs
Replace your current boarding pass display:

**Before:**
```tsx
<SkyPortBoardingPass 
  firstName={passenger.firstName}
  lastName={passenger.lastName}
  // ... many props
/>
```

**After:**
```tsx
<BoardingPass 
  data={createBoardingPassData(passenger, flight)} 
/>
```

## 🔧 Customization

### Adjust Positions
Edit the `style` props in `boardingPass.tsx`:
```tsx
<div className="absolute" style={{ top: '135px', left: '75px' }}>
```

### Change Colors
Modify Tailwind classes:
```tsx
className="text-blue-900 text-4xl font-black"
```

### PDF Settings
Adjust in the component:
```tsx
scale: 3,           // Resolution (2-4)
quality: 0.95,      // JPEG quality (0.1-1)
format: [203, 76],  // PDF size in mm
```

## 📦 Dependencies

All dependencies are already in your project:
- `jspdf` - PDF generation
- `html2canvas-pro` - HTML to canvas
- `react` - Component framework
- Tailwind CSS - Styling

## 🎓 Best Practices

1. ✅ **Always uppercase** passenger names and airport codes
2. ✅ **Provide company logo** when available
3. ✅ **Validate data** before rendering
4. ✅ **Test PDF output** with real data
5. ✅ **Use proper date formatting** (e.g., "2024-01-15", "10:30")

## 🚨 Common Issues

### Text Not Aligned?
- Verify template is 203mm x 76mm
- Check positioning values match your design

### Logo Not Showing?
- Ensure URL is accessible
- Check CORS settings for external images
- Try base64 encoding for local images

### PDF Quality Low?
- Increase `scale` parameter (try 3 or 4)
- Use higher quality template image
- Adjust JPEG quality to 0.95 or higher

## 📚 Full Documentation

See `BOARDING_PASS_GUIDE.md` for complete documentation including:
- Detailed positioning guide
- Advanced customization
- Integration examples
- Troubleshooting
- API reference

## 🎉 Result

You now have a professional boarding pass that:
- ✅ Matches your exact design template
- ✅ Overlays text precisely where needed
- ✅ Generates high-quality PDFs
- ✅ Supports company branding
- ✅ Works with your existing data structure
- ✅ Is fully customizable

## 🎯 Next Steps

1. Visit `/test` to see it in action
2. Replace template image if needed
3. Adjust text positions if necessary
4. Integrate with your existing flight/booking pages
5. Test PDF generation with real data

---

**Created for SkyPort Aviation System**  
Professional boarding pass solution matching industry standards

