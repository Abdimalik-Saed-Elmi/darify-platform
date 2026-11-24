import { StyleSheet } from "@react-pdf/renderer";
import { PDF_COLORS } from "../theme";
import { formatMoney as formatCompanyMoney } from "@/lib/money";

export const pdfStyles = StyleSheet.create({
  page: {
    padding: 0,
    fontFamily: "Helvetica",
    fontSize: 10,
    lineHeight: 1.45,
    color: PDF_COLORS.slate800,
    backgroundColor: PDF_COLORS.white,
  },
  body: {
    paddingHorizontal: 40,
    paddingTop: 28,
    paddingBottom: 72,
  },
  headerBand: {
    backgroundColor: PDF_COLORS.slate900,
    paddingHorizontal: 40,
    paddingVertical: 22,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  headerAccent: {
    height: 4,
    backgroundColor: PDF_COLORS.blue600,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    maxWidth: "58%",
  },
  logo: {
    width: 52,
    height: 52,
    objectFit: "contain",
    borderRadius: 6,
    backgroundColor: PDF_COLORS.white,
  },
  logoFallback: {
    width: 52,
    height: 52,
    borderRadius: 8,
    backgroundColor: PDF_COLORS.blue600,
    alignItems: "center",
    justifyContent: "center",
  },
  logoFallbackText: {
    color: PDF_COLORS.white,
    fontSize: 22,
    fontWeight: 700,
  },
  companyName: {
    fontSize: 15,
    fontWeight: 700,
    color: PDF_COLORS.white,
    marginBottom: 3,
  },
  companyMeta: {
    fontSize: 8.5,
    color: PDF_COLORS.slate400,
    lineHeight: 1.4,
  },
  headerRight: {
    alignItems: "flex-end",
    maxWidth: "38%",
  },
  docTitle: {
    fontSize: 22,
    fontWeight: 700,
    color: PDF_COLORS.white,
    letterSpacing: 1.2,
    marginBottom: 6,
  },
  docMeta: {
    fontSize: 9,
    color: PDF_COLORS.slate400,
    textAlign: "right",
    marginBottom: 2,
  },
  badge: {
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: PDF_COLORS.emerald600,
  },
  badgeText: {
    fontSize: 8,
    fontWeight: 700,
    color: PDF_COLORS.white,
    letterSpacing: 0.8,
  },
  badgeWarning: {
    backgroundColor: PDF_COLORS.amber600,
  },
  badgeDanger: {
    backgroundColor: PDF_COLORS.red600,
  },
  badgeMuted: {
    backgroundColor: PDF_COLORS.slate700,
  },
  section: {
    marginBottom: 18,
  },
  sectionTitle: {
    fontSize: 9,
    fontWeight: 700,
    color: PDF_COLORS.slate500,
    textTransform: "uppercase",
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  twoCol: {
    flexDirection: "row",
    gap: 20,
  },
  col: {
    flex: 1,
  },
  infoBox: {
    backgroundColor: PDF_COLORS.slate50,
    borderRadius: 6,
    padding: 12,
    borderWidth: 1,
    borderColor: PDF_COLORS.slate200,
  },
  infoLabel: {
    fontSize: 8,
    color: PDF_COLORS.slate500,
    marginBottom: 2,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  infoValue: {
    fontSize: 10,
    fontWeight: 700,
    color: PDF_COLORS.slate900,
    marginBottom: 6,
  },
  amountHero: {
    marginVertical: 16,
    padding: 18,
    borderRadius: 8,
    backgroundColor: PDF_COLORS.emerald50,
    borderWidth: 1,
    borderColor: "#a7f3d0",
    alignItems: "center",
  },
  amountHeroLabel: {
    fontSize: 9,
    fontWeight: 700,
    color: PDF_COLORS.emerald700,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  amountHeroValue: {
    fontSize: 28,
    fontWeight: 700,
    color: PDF_COLORS.emerald700,
  },
  amountDueHero: {
    backgroundColor: PDF_COLORS.blue50,
    borderColor: "#bfdbfe",
  },
  amountDueLabel: {
    color: PDF_COLORS.blue600,
  },
  amountDueValue: {
    color: PDF_COLORS.slate900,
  },
  table: {
    borderWidth: 1,
    borderColor: PDF_COLORS.slate200,
    borderRadius: 6,
    overflow: "hidden",
  },
  tableHead: {
    flexDirection: "row",
    backgroundColor: PDF_COLORS.slate900,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  tableHeadCell: {
    fontSize: 8,
    fontWeight: 700,
    color: PDF_COLORS.white,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: PDF_COLORS.slate200,
    backgroundColor: PDF_COLORS.white,
  },
  tableRowAlt: {
    backgroundColor: PDF_COLORS.slate50,
  },
  tableCell: {
    fontSize: 9,
    color: PDF_COLORS.slate800,
  },
  summaryBox: {
    marginTop: 14,
    alignSelf: "flex-end",
    width: "46%",
    borderWidth: 1,
    borderColor: PDF_COLORS.slate200,
    borderRadius: 6,
    overflow: "hidden",
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: PDF_COLORS.slate200,
  },
  summaryLabel: {
    fontSize: 9,
    color: PDF_COLORS.slate500,
  },
  summaryValue: {
    fontSize: 9,
    fontWeight: 700,
    color: PDF_COLORS.slate900,
  },
  summaryTotal: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 9,
    paddingHorizontal: 12,
    backgroundColor: PDF_COLORS.slate900,
  },
  summaryTotalLabel: {
    fontSize: 10,
    fontWeight: 700,
    color: PDF_COLORS.white,
  },
  summaryTotalValue: {
    fontSize: 11,
    fontWeight: 700,
    color: PDF_COLORS.white,
  },
  footer: {
    position: "absolute",
    bottom: 24,
    left: 40,
    right: 40,
    borderTopWidth: 1,
    borderTopColor: PDF_COLORS.slate200,
    paddingTop: 10,
    alignItems: "center",
  },
  footerThanks: {
    fontSize: 9,
    color: PDF_COLORS.slate700,
    marginBottom: 3,
    fontWeight: 700,
  },
  footerMeta: {
    fontSize: 7.5,
    color: PDF_COLORS.slate400,
    textAlign: "center",
    lineHeight: 1.4,
  },
  pageNumber: {
    position: "absolute",
    bottom: 24,
    right: 40,
    fontSize: 7.5,
    color: PDF_COLORS.slate400,
  },
  notesBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 6,
    backgroundColor: PDF_COLORS.slate50,
    borderWidth: 1,
    borderColor: PDF_COLORS.slate200,
  },
  notesLabel: {
    fontSize: 8,
    fontWeight: 700,
    color: PDF_COLORS.slate500,
    marginBottom: 3,
    textTransform: "uppercase",
  },
  notesText: {
    fontSize: 9,
    color: PDF_COLORS.slate700,
    lineHeight: 1.4,
  },
});

export function formatPdfMoney(
  amount: number | null | undefined,
  currency?: string | null,
): string {
  return formatCompanyMoney(amount, currency);
}

export function formatPdfDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
