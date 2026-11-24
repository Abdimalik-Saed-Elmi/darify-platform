import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Download } from "lucide-react";
import { 
    PDFDownloadLink, 
    Document, 
    Page, 
    Text, 
    View, 
    StyleSheet 
} from "@react-pdf/renderer";

// TypeScript interfaces
interface PassengerData {
    name: string;
    nationality: string;
    passportOrId: string;
    pnr: string;
}

interface ManifestProps {
    flightNumber: string;
    date: string;
    origin: string;
    destination: string;
    passengers: PassengerData[];
}

// Styles for PDF
const styles = StyleSheet.create({
    page: {
        flexDirection: "column",
        backgroundColor: "#fff",
        padding: 30,
        fontFamily: "Helvetica",
    },
    header: {
        marginBottom: 20,
        borderBottomWidth: 2,
        borderBottomColor: "#34465d",
        paddingBottom: 10,
    },
    title: {
        fontSize: 20,
        fontWeight: "bold",
        marginBottom: 5,
    },
    subtitle: {
        fontSize: 12,
        marginBottom: 10,
    },
    flightInfo: {
        flexDirection: "row",
        justifyContent: "space-between",
        marginBottom: 10,
    },
    infoItem: {
        fontSize: 10,
        marginBottom: 5,
    },
    table: {
        display: "flex",
        width: "auto",
        borderWidth: 1,
        borderColor: "#eaeaea",
        marginTop: 10,
    },
    tableHeader: {
        flexDirection: "row",
        borderBottomWidth: 1,
        borderBottomColor: "#000",
        backgroundColor: "#34465d",
        alignItems: "center",
        height: 30,
        textAlign: "center",
    },
    tableRow: {
        flexDirection: "row",
        borderBottomWidth: 1,
        borderBottomColor: "#eaeaea",
        alignItems: "center",
        height: 30,
    },
    tableRowEven: {
        backgroundColor: "#f9f9f9",
    },
    tableRowOdd: {
        backgroundColor: "#e6f7ff",
    },
    tableCol1: {
        width: "35%",
        paddingLeft: 5,
    },
    tableCol2: {
        width: "20%",
        paddingLeft: 5,
    },
    tableCol3: {
        width: "25%",
        paddingLeft: 5,
    },
    tableCol4: {
        width: "20%",
        paddingLeft: 5,
    },
    tableHeaderCell: {
        color: "#fff",
        fontWeight: "bold",
        fontSize: 10,
        paddingLeft: 5,
    },
    tableCell: {
        fontSize: 9,
    },
    footer: {
        position: "absolute",
        bottom: 30,
        left: 30,
        right: 30,
        fontSize: 8,
        textAlign: "center",
        color: "#666",
        borderTopWidth: 1,
        borderTopColor: "#eaeaea",
        paddingTop: 10,
    },
});

// Manifest PDF Document Component
export const FlightManifestDocument = ({
    flightNumber,
    date,
    origin,
    destination,
    passengers,
}: ManifestProps) => {
    return (
        <Document>
            <Page size="A4" style={styles.page}>
                {/* Header */}
                <View style={styles.header}>
                    <Text style={styles.title}>FLIGHT MANIFEST</Text>
                    <Text style={styles.subtitle}>Passenger List - FLIGHT {flightNumber}</Text>
                    
                    <View style={styles.flightInfo}>
                        <View>
                            <Text style={styles.infoItem}>Date: {date}</Text>
                            <Text style={styles.infoItem}>From: {origin}</Text>
                        </View>
                        <View>
                            <Text style={styles.infoItem}>Flight: {flightNumber}</Text>
                            <Text style={styles.infoItem}>To: {destination}</Text>
                        </View>
                    </View>
                </View>

                {/* Table */}
                <View style={styles.table}>
                    {/* Table Header */}
                    <View style={styles.tableHeader}>
                        <View style={styles.tableCol1}>
                            <Text style={styles.tableHeaderCell}>PASSENGER NAME</Text>
                        </View>
                        <View style={styles.tableCol2}>
                            <Text style={styles.tableHeaderCell}>NATIONALITY</Text>
                        </View>
                        <View style={styles.tableCol3}>
                            <Text style={styles.tableHeaderCell}>PASSPORT/ID</Text>
                        </View>
                        <View style={styles.tableCol4}>
                            <Text style={styles.tableHeaderCell}>PNR</Text>
                        </View>
                    </View>

                    {/* Table Rows */}
                    {passengers.map((passenger, i) => (
                        <View 
                            key={i} 
                            style={[
                                styles.tableRow, 
                                i % 2 ? styles.tableRowEven : styles.tableRowOdd
                            ]}
                        >
                            <View style={styles.tableCol1}>
                                <Text style={styles.tableCell}>{passenger.name}</Text>
                            </View>
                            <View style={styles.tableCol2}>
                                <Text style={styles.tableCell}>{passenger.nationality}</Text>
                            </View>
                            <View style={styles.tableCol3}>
                                <Text style={styles.tableCell}>{passenger.passportOrId}</Text>
                            </View>
                            <View style={styles.tableCol4}>
                                <Text style={styles.tableCell}>{passenger.pnr}</Text>
                            </View>
                        </View>
                    ))}
                </View>

                {/* Footer */}
                <View style={styles.footer}>
                    <Text>This manifest is for official use only. Total passengers: {passengers.length}</Text>
                    <Text>Generated on: {new Date().toLocaleDateString()} at {new Date().toLocaleTimeString()}</Text>
                </View>
            </Page>
        </Document>
    );
};

// Main Component
const FlightManifest: React.FC<ManifestProps> = ({
    flightNumber,
    date,
    origin,
    destination,
    passengers,
}) => {
    const [isClient, setIsClient] = useState(false);

    useEffect(() => {
        setIsClient(true);
    }, []);

    return (
        <div className="flex flex-col items-center w-full">
            <div className="w-full max-w-5xl mb-4">
                <h1 className="text-2xl font-bold mb-2">Flight Manifest</h1>
                <p className="text-gray-600">
                    Flight {flightNumber} • {date} • {origin} to {destination}
                </p>
            </div>

            {/* Responsive Table */}
            <div className="w-full max-w-5xl overflow-x-auto mb-6">
                <table className="w-full border-collapse">
                    <thead>
                        <tr className="bg-[#34465d] text-white">
                            <th className="p-2 text-left">Passenger Name</th>
                            <th className="p-2 text-left">Nationality</th>
                            <th className="p-2 text-left">Passport/ID</th>
                            <th className="p-2 text-left">PNR</th>
                        </tr>
                    </thead>
                    <tbody>
                        {passengers.map((passenger, index) => (
                            <tr 
                                key={index} 
                                className={index % 2 === 0 ? "bg-[#1ab7ea] text-white" : "bg-white"}
                            >
                                <td className="p-2 border-b border-gray-200">{passenger.name}</td>
                                <td className="p-2 border-b border-gray-200">{passenger.nationality}</td>
                                <td className="p-2 border-b border-gray-200">{passenger.passportOrId}</td>
                                <td className="p-2 border-b border-gray-200">{passenger.pnr}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {/* PDF Download Button */}
            {isClient ? (
                <PDFDownloadLink
                    document={
                        <FlightManifestDocument
                            flightNumber={flightNumber}
                            date={date}
                            origin={origin}
                            destination={destination}
                            passengers={passengers}
                        />
                    }
                    fileName={`manifest-${flightNumber}-${date.replace(/\//g, '-')}.pdf`}
                    className="w-full max-w-5xl"
                >
                    {({ loading }) => (
                        <Button className="w-full" size="lg">
                            <Download className="h-5 w-5 mr-2" />
                            {loading ? "Generating Manifest..." : "Download Manifest"}
                        </Button>
                    )}
                </PDFDownloadLink>
            ) : (
                <Button className="w-full max-w-5xl" size="lg" disabled>
                    <Download className="h-5 w-5 mr-2" />
                    Download Manifest
                </Button>
            )}
            
            {/* Responsive design note */}
            <div className="text-sm text-gray-500 mt-4 w-full max-w-5xl">
                <p>
                    Note: On smaller screens, swipe horizontally to view all columns. This manifest is for official use only.
                </p>
            </div>
        </div>
    );
};

// Default export
export default FlightManifest;