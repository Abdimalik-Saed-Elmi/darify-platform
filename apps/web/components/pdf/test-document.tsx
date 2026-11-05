import React from 'react';
import { Document, Page, Text, View, StyleSheet } from '@react-pdf/renderer';

// Create styles
const styles = StyleSheet.create({
  page: {
    flexDirection: 'column',
    backgroundColor: '#FFFFFF',
    padding: 30,
  },
  section: {
    margin: 10,
    padding: 10,
    flexGrow: 1,
  },
  heading: {
    fontSize: 18,
    marginBottom: 10,
    fontFamily: 'Helvetica-Bold',
  },
  text: {
    fontSize: 12,
    fontFamily: 'Helvetica',
    marginBottom: 5,
  },
});

// Create Document Component
export const TestDocument = () => (
  <Document
    title="Test PDF Document"
    author="SkyProperty Travel"
    creator="SkyProperty Travel"
    producer="SkyProperty Travel System"
    language="en-US"
  >
    <Page size="A4" style={styles.page}>
      <View style={styles.section}>
        <Text style={styles.heading}>Test PDF Document</Text>
        <Text style={styles.text}>
          This is a simple test document to verify that PDF generation is working correctly.
        </Text>
        <Text style={styles.text}>
          If you can see this document, then the PDF generation is working!
        </Text>
      </View>
    </Page>
  </Document>
);
