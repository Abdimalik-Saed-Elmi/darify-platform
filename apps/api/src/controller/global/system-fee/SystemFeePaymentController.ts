import { Request as ExpressRequest, Response } from "express";
import prisma from "@/lib/prisma";

// Custom user interface for authentication
interface User {
    id: string;
    companyId?: string;
    branchId?: string;
    role?: string;
}

interface Request extends ExpressRequest {
    user?: User;
}

/**
 * Get system fee payment statistics
 */
export const getSystemFeePaymentStats = async (req: Request, res: Response) => {
    try {
        // Get total SYSTEM_FEE payments count and amount
        const totalPayments = await prisma.ticketPayment.count({
            where: {
                paymentType: "SYSTEM_FEE"
            }
        });

        const totalAmountResult = await prisma.ticketPayment.aggregate({
            where: {
                paymentType: "SYSTEM_FEE"
            },
            _sum: {
                amount: true
            }
        });

        // Get pending SYSTEM_FEE payments count and amount
        const pendingPayments = await prisma.ticketPayment.count({
            where: {
                paymentType: "SYSTEM_FEE",
                status: "PENDING"
            }
        });

        const pendingAmountResult = await prisma.ticketPayment.aggregate({
            where: {
                paymentType: "SYSTEM_FEE",
                status: "PENDING"
            },
            _sum: {
                amount: true
            }
        });

        // Get completed SYSTEM_FEE payments count and amount
        const completedPayments = await prisma.ticketPayment.count({
            where: {
                paymentType: "SYSTEM_FEE",
                status: "COMPLETED"
            }
        });

        const completedAmountResult = await prisma.ticketPayment.aggregate({
            where: {
                paymentType: "SYSTEM_FEE",
                status: "COMPLETED"
            },
            _sum: {
                amount: true
            }
        });

        // Get failed SYSTEM_FEE payments count
        const failedPayments = await prisma.ticketPayment.count({
            where: {
                paymentType: "SYSTEM_FEE",
                status: "FAILED"
            }
        });

        // Get unique companies count for SYSTEM_FEE payments
        const companiesCount = await prisma.ticketPayment.groupBy({
            by: ['agencyId'],
            where: {
                paymentType: "SYSTEM_FEE"
            },
            _count: {
                agencyId: true
            }
        });

        // Get unpaid system fees count and total
        const unpaidSystemFeesCount = await prisma.ticket.count({
            where: {
                systemFeePaid: false,
                systemFeeAmount: {
                    gt: 0
                },
                status: { not: "CANCELLED" }
            }
        });

        const unpaidSystemFeesTotal = await prisma.ticket.aggregate({
            where: {
                systemFeePaid: false,
                systemFeeAmount: {
                    gt: 0
                },
                status: { not: "CANCELLED" }
            },
            _sum: {
                systemFeeAmount: true
            }
        });

        return res.json({
            success: true,
            data: {
                totalPayments,
                pendingPayments,
                completedPayments,
                failedPayments,
                totalAmount: totalAmountResult._sum.amount || 0,
                pendingAmount: pendingAmountResult._sum.amount || 0,
                completedAmount: completedAmountResult._sum.amount || 0,
                companiesCount: companiesCount.length,
                unpaidSystemFeesCount,
                unpaidSystemFeesTotal: unpaidSystemFeesTotal._sum.systemFeeAmount || 0
            }
        });
    } catch (error) {
        console.error("Error fetching system fee payment stats:", error);
        return res.status(500).json({ success: false, error: "Failed to fetch system fee payment stats" });
    }
};

/**
 * Get all system fee payments with filters
 */
export const getAllSystemFeePayments = async (req: Request, res: Response) => {
    try {
        const page = Number(req.query.page) || 1;
        const limit = Number(req.query.limit) || 20;
        const skip = (page - 1) * limit;

        // Build filter based on provided query parameters
        const filter: any = {
            paymentType: "SYSTEM_FEE"
        };

        // Add date range filter if provided
        if (req.query.startDate || req.query.endDate) {
            filter.paidAt = {};
            if (req.query.startDate)
                filter.paidAt.gte = new Date(req.query.startDate as string);
            if (req.query.endDate)
                filter.paidAt.lte = new Date(req.query.endDate as string);
        }

        // Add status filter if provided
        if (req.query.status) filter.status = req.query.status;

        // Add method filter if provided
        if (req.query.method) filter.method = req.query.method;

        // Add company type filter if provided
        if (req.query.companyType) {
            filter.agency = {
                type: req.query.companyType
            };
        }

        // Get payments with pagination
        const [payments, totalCount] = await prisma.$transaction([
            prisma.ticketPayment.findMany({
                where: filter,
                skip,
                take: limit,
                orderBy: { paidAt: "desc" },
                include: {
                    agency: {
                        select: {
                            id: true,
                            name: true,
                            code: true,
                            type: true,
                            email: true,
                            phone: true
                        }
                    },
                    paidBy: {
                        select: {
                            id: true,
                            name: true,
                            email: true
                        }
                    },
                    receivedBy: {
                        select: {
                            id: true,
                            name: true,
                            email: true
                        }
                    },
                    ticket: {
                        select: {
                            id: true,
                            ticketNumber: true,
                            price: true,
                            systemFeeAmount: true
                        }
                    },
                    batchPayment: {
                        select: {
                            id: true,
                            batchNumber: true,
                            totalAmount: true
                        }
                    }
                }
            }),
            prisma.ticketPayment.count({ where: filter })
        ]);

        return res.json({
            success: true,
            data: payments,
            pagination: {
                page,
                limit,
                totalItems: totalCount,
                totalPages: Math.ceil(totalCount / limit)
            }
        });
    } catch (error) {
        console.error("Error fetching system fee payments:", error);
        return res.status(500).json({ success: false, error: "Failed to fetch system fee payments" });
    }
};

/**
 * Get system fee payment details by ID
 */
export const getSystemFeePaymentDetails = async (req: Request, res: Response) => {
    try {
        const { paymentId } = req.params;

        const payment = await prisma.ticketPayment.findFirst({
            where: {
                id: paymentId,
                paymentType: "SYSTEM_FEE"
            },
            include: {
                agency: {
                    select: {
                        id: true,
                        name: true,
                        code: true,
                        type: true,
                        email: true,
                        phone: true,
                        address: true,
                        logo: true
                    }
                },
                paidBy: {
                    select: {
                        id: true,
                        name: true,
                        email: true,
                        phone: true
                    }
                },
                receivedBy: {
                    select: {
                        id: true,
                        name: true,
                        email: true,
                        phone: true
                    }
                },
                batchPayment: {
                    select: {
                        id: true,
                        batchNumber: true,
                        totalAmount: true,
                        status: true,
                        paidAt: true,
                        method: true,
                        reference: true,
                        notes: true
                    }
                },
                ticket: {
                    include: {
                        passenger: {
                            select: {
                                firstName: true,
                                lastName: true,
                                contactEmail: true,
                                contactPhone: true
                            }
                        },
                        seat: {
                            select: {
                                seatNumber: true,
                                seatClass: true
                            }
                        },
                        flight: {
                            include: {
                                company: {
                                    select: {
                                        id: true,
                                        name: true,
                                        code: true
                                    }
                                }
                            }
                        }
                    }
                }
            }
        });

        if (!payment) {
            return res.status(404).json({ success: false, error: "System fee payment not found" });
        }

        const paymentDetails = {
            id: payment.id,
            paymentNumber: payment.paymentNumber,
            paymentType: payment.paymentType,
            amount: payment.amount,
            status: payment.status,
            method: payment.method,
            paidAt: payment.paidAt,
            notes: payment.notes,
            reference: payment.reference,
            agency: payment.agency,
            paidBy: payment.paidBy,
            receivedBy: payment.receivedBy,
            batchPayment: payment.batchPayment,
            ticket: {
                id: payment.ticket.id,
                ticketNumber: payment.ticket.ticketNumber,
                passenger: payment.ticket.passenger,
                seat: payment.ticket.seat,
                fareClass: payment.ticket.fareClass,
                price: payment.ticket.price,
                systemFeeAmount: payment.ticket.systemFeeAmount,
                flight: {
                    flightNumber: payment.ticket.flight.flightNumber,
                    origin: payment.ticket.flight.origin,
                    destination: payment.ticket.flight.destination,
                    estimatedTime: payment.ticket.flight.estimatedTime,
                    airline: payment.ticket.flight.company
                }
            }
        };

        return res.json({
            success: true,
            data: paymentDetails
        });
    } catch (error) {
        console.error("Error fetching system fee payment details:", error);
        return res.status(500).json({ success: false, error: "Failed to fetch system fee payment details" });
    }
};

/**
 * Approve system fee payment
 */
export const approveSystemFeePayment = async (req: Request, res: Response) => {
    try {
        const { paymentId } = req.params;
        const { notes } = req.body;

        const payment = await prisma.ticketPayment.findFirst({
            where: {
                id: paymentId,
                paymentType: "SYSTEM_FEE",
                status: "PENDING"
            },
            include: {
                ticket: true,
                batchPayment: true
            }
        });

        if (!payment) {
            return res.status(404).json({
                success: false,
                error: "System fee payment not found or cannot be approved"
            });
        }

        // Update payment status
        await prisma.ticketPayment.update({
            where: { id: paymentId },
            data: {
                status: "COMPLETED",
                receivedById: req.user?.id,
                notes: notes || payment.notes
            }
        });

        // Update ticket system fee paid flag
        await prisma.ticket.update({
            where: { id: payment.ticketId },
            data: { systemFeePaid: true }
        });

        // Update batch payment if applicable
        if (payment.batchPaymentId) {
            // Check if all payments in batch are completed
            const remainingPendingPayments = await prisma.ticketPayment.count({
                where: {
                    batchPaymentId: payment.batchPaymentId,
                    status: "PENDING"
                }
            });

            if (remainingPendingPayments === 0) {
                await prisma.batchPayment.update({
                    where: { id: payment.batchPaymentId },
                    data: {
                        status: "COMPLETED",
                        notes: notes || payment.batchPayment?.notes
                    }
                });
            }
        }

        return res.json({
            success: true,
            message: "System fee payment approved successfully"
        });
    } catch (error) {
        console.error("Error approving system fee payment:", error);
        return res.status(500).json({ success: false, error: "Failed to approve system fee payment" });
    }
};

/**
 * Reject system fee payment
 */
export const rejectSystemFeePayment = async (req: Request, res: Response) => {
    try {
        const { paymentId } = req.params;
        const { notes } = req.body;

        const payment = await prisma.ticketPayment.findFirst({
            where: {
                id: paymentId,
                paymentType: "SYSTEM_FEE",
                status: "PENDING"
            }
        });

        if (!payment) {
            return res.status(404).json({
                success: false,
                error: "System fee payment not found or cannot be rejected"
            });
        }

        // Update payment status
        await prisma.ticketPayment.update({
            where: { id: paymentId },
            data: {
                status: "FAILED",
                receivedById: req.user?.id,
                notes: notes || payment.notes
            }
        });

        // Update batch payment if applicable
        if (payment.batchPaymentId) {
            await prisma.batchPayment.update({
                where: { id: payment.batchPaymentId },
                data: {
                    status: "FAILED",
                    notes: notes || payment.notes
                }
            });
        }

        return res.json({
            success: true,
            message: "System fee payment rejected successfully"
        });
    } catch (error) {
        console.error("Error rejecting system fee payment:", error);
        return res.status(500).json({ success: false, error: "Failed to reject system fee payment" });
    }
};

/**
 * Get system fee batch payments
 */
export const getSystemFeeBatchPayments = async (req: Request, res: Response) => {
    try {
        const page = Number(req.query.page) || 1;
        const limit = Number(req.query.limit) || 20;
        const skip = (page - 1) * limit;

        const batchPayments = await prisma.batchPayment.findMany({
            where: {
                ticketPayments: {
                    some: {
                        paymentType: "SYSTEM_FEE"
                    }
                }
            },
            include: {
                ticketPayments: {
                    where: {
                        paymentType: "SYSTEM_FEE"
                    },
                    include: {
                        agency: {
                            select: {
                                id: true,
                                name: true,
                                code: true,
                                type: true
                            }
                        }
                    },
                    take: 1
                }
            },
            orderBy: {
                createdAt: "desc"
            },
            skip,
            take: limit
        });

        const totalCount = await prisma.batchPayment.count({
            where: {
                ticketPayments: {
                    some: {
                        paymentType: "SYSTEM_FEE"
                    }
                }
            }
        });

        const formattedBatchPayments = await Promise.all(batchPayments.map(async (batch) => {
            // Get the actual count of system fee ticket payments for this batch
            const actualTicketCount = await prisma.ticketPayment.count({
                where: {
                    batchPaymentId: batch.id,
                    paymentType: "SYSTEM_FEE"
                }
            });

            return {
                id: batch.id,
                batchNumber: batch.batchNumber,
                totalAmount: batch.totalAmount,
                status: batch.status,
                method: batch.method,
                notes: batch.notes,
                reference: batch.reference,
                createdAt: batch.createdAt,
                paidAt: batch.paidAt,
                agency: batch.ticketPayments[0]?.agency || { id: "unknown", name: "Unknown", code: "N/A", type: "AGENCY" },
                ticketCount: actualTicketCount,
                paymentType: "SYSTEM_FEE"
            };
        }));

        return res.json({
            success: true,
            data: formattedBatchPayments,
            pagination: {
                page,
                limit,
                totalItems: totalCount,
                totalPages: Math.ceil(totalCount / limit)
            }
        });
    } catch (error) {
        console.error("Error fetching system fee batch payments:", error);
        return res.status(500).json({ success: false, error: "Failed to fetch system fee batch payments" });
    }
};

/**
 * Get system fee batch payment details
 */
export const getSystemFeeBatchPaymentDetails = async (req: Request, res: Response) => {
    try {
        const { batchId } = req.params;

        const batchPayment = await prisma.batchPayment.findFirst({
            where: {
                id: batchId,
                ticketPayments: {
                    some: {
                        paymentType: "SYSTEM_FEE"
                    }
                }
            },
            include: {
                ticketPayments: {
                    where: {
                        paymentType: "SYSTEM_FEE"
                    },
                    include: {
                        agency: {
                            select: {
                                id: true,
                                name: true,
                                code: true,
                                type: true,
                                email: true,
                                phone: true
                            }
                        },
                        ticket: {
                            include: {
                                passenger: {
                                    select: {
                                        firstName: true,
                                        lastName: true,
                                        contactEmail: true
                                    }
                                },
                                flight: {
                                    select: {
                                        flightNumber: true,
                                        origin: true,
                                        destination: true,
                                        estimatedTime: true
                                    }
                                }
                            }
                        }
                    }
                }
            }
        });

        if (!batchPayment) {
            return res.status(404).json({
                success: false,
                error: "System fee batch payment not found"
            });
        }

        // Format the response
        const formattedBatchPayment = {
            ...batchPayment,
            agency: batchPayment.ticketPayments[0]?.agency || { id: "unknown", name: "Unknown", code: "N/A", type: "AGENCY", email: "", phone: "" },
            ticketCount: batchPayment.ticketPayments.length,
            ticketPayments: batchPayment.ticketPayments.map(tp => ({
                ...tp,
                ticket: {
                    ...tp.ticket,
                    flight: {
                        flightNumber: tp.ticket.flight.flightNumber,
                        origin: tp.ticket.flight.origin,
                        destination: tp.ticket.flight.destination,
                        estimatedTime: tp.ticket.flight.estimatedTime
                    }
                }
            }))
        };

        return res.json({
            success: true,
            data: formattedBatchPayment
        });
    } catch (error) {
        console.error("Error fetching system fee batch payment details:", error);
        return res.status(500).json({ success: false, error: "Failed to fetch system fee batch payment details" });
    }
};

/**
 * Approve batch system fee payment
 */
export const approveBatchSystemFeePayment = async (req: Request, res: Response) => {
    try {
        const { batchId } = req.params;
        const { notes } = req.body;

        const batchPayment = await prisma.batchPayment.findFirst({
            where: {
                id: batchId,
                status: "PENDING",
                ticketPayments: {
                    some: {
                        paymentType: "SYSTEM_FEE"
                    }
                }
            },
            include: {
                ticketPayments: {
                    where: {
                        paymentType: "SYSTEM_FEE"
                    }
                }
            }
        });

        if (!batchPayment) {
            return res.status(404).json({
                success: false,
                error: "System fee batch payment not found or cannot be approved"
            });
        }

        // Update batch payment status
        await prisma.batchPayment.update({
            where: { id: batchId },
            data: {
                status: "COMPLETED",
                notes: notes || batchPayment.notes
            }
        });

        // Update all system fee ticket payments in the batch
        await prisma.ticketPayment.updateMany({
            where: {
                batchPaymentId: batchId,
                paymentType: "SYSTEM_FEE"
            },
            data: {
                status: "COMPLETED",
                receivedById: req.user?.id,
                notes: notes || undefined
            }
        });

        // Update ticket system fee paid flags
        for (const ticketPayment of batchPayment.ticketPayments) {
            await prisma.ticket.update({
                where: { id: ticketPayment.ticketId },
                data: { systemFeePaid: true }
            });
        }

        return res.json({
            success: true,
            message: "System fee batch payment approved successfully"
        });
    } catch (error) {
        console.error("Error approving system fee batch payment:", error);
        return res.status(500).json({ success: false, error: "Failed to approve system fee batch payment" });
    }
};

/**
 * Reject batch system fee payment
 */
export const rejectBatchSystemFeePayment = async (req: Request, res: Response) => {
    try {
        const { batchId } = req.params;
        const { notes } = req.body;

        const batchPayment = await prisma.batchPayment.findFirst({
            where: {
                id: batchId,
                status: "PENDING",
                ticketPayments: {
                    some: {
                        paymentType: "SYSTEM_FEE"
                    }
                }
            }
        });

        if (!batchPayment) {
            return res.status(404).json({
                success: false,
                error: "System fee batch payment not found or cannot be rejected"
            });
        }

        // Update batch payment status
        await prisma.batchPayment.update({
            where: { id: batchId },
            data: {
                status: "FAILED",
                notes: notes || batchPayment.notes
            }
        });

        // Update all system fee ticket payments in the batch
        await prisma.ticketPayment.updateMany({
            where: {
                batchPaymentId: batchId,
                paymentType: "SYSTEM_FEE"
            },
            data: {
                status: "FAILED",
                receivedById: req.user?.id,
                notes: notes || undefined
            }
        });

        return res.json({
            success: true,
            message: "System fee batch payment rejected successfully"
        });
    } catch (error) {
        console.error("Error rejecting system fee batch payment:", error);
        return res.status(500).json({ success: false, error: "Failed to reject system fee batch payment" });
    }
};

/**
 * Get companies with unpaid system fees
 */
export const getUnpaidSystemFeesByCompany = async (req: Request, res: Response) => {
    try {
        // Get companies with unpaid system fees
        const companiesWithUnpaidFees = await prisma.company.findMany({
            where: {
                bookings: {
                    some: {
                        tickets: {
                            some: {
                                systemFeePaid: false,
                                systemFeeAmount: {
                                    gt: 0
                                }
                            }
                        }
                    }
                }
            },
            include: {
                _count: {
                    select: {
                        bookings: {
                            where: {
                                tickets: {
                                    some: {
                                        systemFeePaid: false,
                                        systemFeeAmount: {
                                            gt: 0
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        });

        // Calculate total unpaid amount for each company
        const companiesWithTotals = await Promise.all(companiesWithUnpaidFees.map(async (company) => {
            // Get unpaid system fees count for this company
            const unpaidSystemFeesCount = await prisma.ticket.count({
                where: {
                    systemFeePaid: false,
                    systemFeeAmount: {
                        gt: 0
                    },
                    booking: {
                        companyId: company.id
                    }
                }
            });

            // Get unpaid system fees total amount for this company
            const unpaidSystemFeesTotal = await prisma.ticket.aggregate({
                where: {
                    systemFeePaid: false,
                    systemFeeAmount: {
                        gt: 0
                    },
                    booking: {
                        companyId: company.id
                    }
                },
                _sum: {
                    systemFeeAmount: true
                }
            });

            return {
                id: company.id,
                name: company.name,
                code: company.code,
                type: company.type,
                email: company.email,
                phone: company.phone,
                unpaidSystemFeesCount,
                unpaidSystemFeesTotal: unpaidSystemFeesTotal._sum.systemFeeAmount || 0
            };
        }));

        return res.json({
            success: true,
            data: companiesWithTotals
        });
    } catch (error) {
        console.error("Error fetching unpaid system fees by company:", error);
        return res.status(500).json({ success: false, error: "Failed to fetch unpaid system fees by company" });
    }
};

/**
 * Get unpaid system fees for a specific company
 */
export const getCompanyUnpaidSystemFees = async (req: Request, res: Response) => {
    try {
        const { companyId } = req.params;

        // Get company details
        const company = await prisma.company.findFirst({
            where: {
                id: companyId
            }
        });

        if (!company) {
            return res.status(404).json({
                success: false,
                error: "Company not found"
            });
        }

        // Get unpaid system fees for this company
        const unpaidSystemFees = await prisma.ticket.findMany({
            where: {
                systemFeePaid: false,
                systemFeeAmount: {
                    gt: 0
                },
                booking: {
                    companyId: companyId
                }
            },
            include: {
                passenger: {
                    select: {
                        firstName: true,
                        lastName: true,
                        contactEmail: true,
                        contactPhone: true
                    }
                },
                flight: {
                    select: {
                        flightNumber: true,
                        origin: true,
                        destination: true,
                        estimatedTime: true,
                        company: {
                            select: {
                                name: true,
                                code: true
                            }
                        }
                    }
                },
                seat: {
                    select: {
                        seatNumber: true,
                        seatClass: true
                    }
                }
            },
            orderBy: {
                issueDate: "desc"
            }
        });

        // Calculate total unpaid amount
        const totalUnpaidAmount = unpaidSystemFees.reduce((sum, ticket) => sum + (ticket.systemFeeAmount || 0), 0);

        return res.json({
            success: true,
            data: {
                company: {
                    id: company.id,
                    name: company.name,
                    code: company.code,
                    type: company.type,
                    email: company.email,
                    phone: company.phone
                },
                unpaidSystemFees,
                totalUnpaidAmount,
                unpaidSystemFeesCount: unpaidSystemFees.length
            }
        });
    } catch (error) {
        console.error("Error fetching company unpaid system fees:", error);
        return res.status(500).json({ success: false, error: "Failed to fetch company unpaid system fees" });
    }
};

/**
 * Get recent system fee payments for dashboard
 */
export const getRecentSystemFeePayments = async (req: Request, res: Response) => {
    try {
        const payments = await prisma.ticketPayment.findMany({
            where: {
                paymentType: "SYSTEM_FEE"
            },
            include: {
                agency: {
                    select: {
                        id: true,
                        name: true,
                        code: true,
                        type: true
                    }
                },
                batchPayment: {
                    select: {
                        ticketPayments: {
                            select: {
                                id: true
                            }
                        }
                    }
                }
            },
            orderBy: { paidAt: "desc" },
            take: 10
        });

        const recentPayments = payments.map(payment => ({
            id: payment.id,
            paymentNumber: payment.paymentNumber,
            amount: payment.amount,
            status: payment.status,
            paymentType: payment.paymentType,
            agency: payment.agency,
            paidAt: payment.paidAt,
            ticketCount: payment.batchPayment?.ticketPayments.length || 1
        }));

        return res.json({
            success: true,
            data: recentPayments
        });
    } catch (error) {
        console.error("Error fetching recent system fee payments:", error);
        return res.status(500).json({ success: false, error: "Failed to fetch recent system fee payments" });
    }
};

/**
 * Get system fee payment analytics
 */
export const getSystemFeePaymentAnalytics = async (req: Request, res: Response) => {
    try {
        const currentUser = req.user;
        if (!currentUser) {
            return res.status(401).json({ success: false, error: "Unauthorized" });
        }

        // Get comprehensive analytics
        const [
            totalPayments,
            totalAmount,
            pendingPayments,
            completedPayments,
            failedPayments,
            unpaidFees,
            companiesWithUnpaidFees,
            monthlyTrends,
            companyTypeData,
            paymentMethodBreakdown,
            processingTimeData
        ] = await Promise.all([
            // Total payments count
            prisma.ticketPayment.count({
                where: { paymentType: "SYSTEM_FEE" }
            }),
            
            // Total amount
            prisma.ticketPayment.aggregate({
                where: { paymentType: "SYSTEM_FEE" },
                _sum: { amount: true }
            }),
            
            // Pending payments
            prisma.ticketPayment.count({
                where: { 
                    paymentType: "SYSTEM_FEE",
                    status: "PENDING"
                }
            }),
            
            // Completed payments
            prisma.ticketPayment.count({
                where: { 
                    paymentType: "SYSTEM_FEE",
                    status: "COMPLETED"
                }
            }),
            
            // Failed payments
            prisma.ticketPayment.count({
                where: { 
                    paymentType: "SYSTEM_FEE",
                    status: "FAILED"
                }
            }),
            
            // Unpaid system fees count
            prisma.ticket.count({
                where: { 
                    systemFeePaid: false,
                    systemFeeAmount: { gt: 0 }
                }
            }),
            
            // Companies with unpaid fees (simplified count)
            prisma.ticket.count({
                where: { 
                    systemFeePaid: false,
                    systemFeeAmount: { gt: 0 }
                }
            }),
            
            // Monthly trends (last 12 months)
            prisma.ticketPayment.groupBy({
                by: ['createdAt'],
                where: { paymentType: "SYSTEM_FEE" },
                _count: { id: true },
                _sum: { amount: true },
                orderBy: { createdAt: 'desc' },
                take: 12
            }),
            
            // Company type breakdown (using agency type)
            prisma.ticketPayment.findMany({
                where: { paymentType: "SYSTEM_FEE" },
                include: {
                    agency: true
                }
            }),
            
            // Payment method breakdown
            prisma.ticketPayment.groupBy({
                by: ['method'],
                where: { paymentType: "SYSTEM_FEE" },
                _count: { id: true },
                _sum: { amount: true }
            }),
            
            // Average processing time (using receivedBy as proxy)
            prisma.ticketPayment.aggregate({
                where: { 
                    paymentType: "SYSTEM_FEE",
                    status: "COMPLETED",
                    receivedById: { not: null }
                },
                _count: {
                    id: true
                }
            })
        ]);

        const analytics = {
            overview: {
                totalPayments,
                totalAmount: totalAmount._sum.amount || 0,
                pendingPayments,
                completedPayments,
                failedPayments,
                unpaidFees,
                companiesWithUnpaidFees: companiesWithUnpaidFees
            },
            trends: {
                monthly: monthlyTrends.map(trend => ({
                    month: trend.createdAt,
                    count: trend._count.id,
                    amount: trend._sum.amount || 0
                })),
                completionRate: totalPayments > 0 ? Math.round((completedPayments / totalPayments) * 100) : 0,
                failureRate: totalPayments > 0 ? Math.round((failedPayments / totalPayments) * 100) : 0
            },
            breakdown: {
                byCompanyType: companyTypeData.reduce((acc: any[], payment) => {
                    const type = payment.agency?.type || 'UNKNOWN';
                    const existing = acc.find(item => item.type === type);
                    if (existing) {
                        existing.count++;
                        existing.amount += payment.amount;
                    } else {
                        acc.push({
                            type,
                            count: 1,
                            amount: payment.amount
                        });
                    }
                    return acc;
                }, []).map(item => ({
                    ...item,
                    percentage: totalPayments > 0 ? Math.round((item.count / totalPayments) * 100) : 0
                })),
                byPaymentMethod: paymentMethodBreakdown.map(item => ({
                    method: item.method,
                    count: item._count.id,
                    amount: item._sum.amount || 0,
                    percentage: totalPayments > 0 ? Math.round((item._count.id / totalPayments) * 100) : 0
                }))
            },
            performance: {
                averageProcessingTime: processingTimeData._count.id || 0,
                averagePaymentAmount: totalPayments > 0 ? Math.round((totalAmount._sum.amount || 0) / totalPayments) : 0
            }
        };

        return res.json({
            success: true,
            data: analytics
        });
    } catch (error) {
        console.error("Error fetching system fee payment analytics:", error);
        return res.status(500).json({ success: false, error: "Failed to fetch analytics" });
    }
};

/**
 * Get system fee payment trends
 */
export const getSystemFeePaymentTrends = async (req: Request, res: Response) => {
    try {
        const currentUser = req.user;
        if (!currentUser) {
            return res.status(401).json({ success: false, error: "Unauthorized" });
        }

        const { period = '30d' } = req.query;

        // Calculate date range based on period
        const now = new Date();
        let startDate = new Date();
        
        switch (period) {
            case '7d':
                startDate.setDate(now.getDate() - 7);
                break;
            case '30d':
                startDate.setDate(now.getDate() - 30);
                break;
            case '90d':
                startDate.setDate(now.getDate() - 90);
                break;
            case '1y':
                startDate.setFullYear(now.getFullYear() - 1);
                break;
            default:
                startDate.setDate(now.getDate() - 30);
        }

        // Get daily trends
        const dailyTrends = await prisma.ticketPayment.groupBy({
            by: ['createdAt'],
            where: { 
                paymentType: "SYSTEM_FEE",
                createdAt: { gte: startDate }
            },
            _count: { id: true },
            _sum: { amount: true },
            orderBy: { createdAt: 'asc' }
        });

        // Get status trends
        const statusTrends = await prisma.ticketPayment.groupBy({
            by: ['status'],
            where: { 
                paymentType: "SYSTEM_FEE",
                createdAt: { gte: startDate }
            },
            _count: { id: true },
            _sum: { amount: true }
        });

        // Get company type trends (using agency data)
        const companyTypeTrendsData = await prisma.ticketPayment.findMany({
            where: { 
                paymentType: "SYSTEM_FEE",
                createdAt: { gte: startDate }
            },
            include: {
                agency: true
            }
        });

        const trends = {
            period,
            dateRange: {
                start: startDate,
                end: now
            },
            daily: dailyTrends.map(trend => ({
                date: trend.createdAt,
                count: trend._count.id,
                amount: trend._sum.amount || 0
            })),
            byStatus: statusTrends.map(trend => ({
                status: trend.status,
                count: trend._count.id,
                amount: trend._sum.amount || 0
            })),
            byCompanyType: companyTypeTrendsData.reduce((acc: any[], payment) => {
                const type = payment.agency?.type || 'UNKNOWN';
                const existing = acc.find(item => item.type === type);
                if (existing) {
                    existing.count++;
                    existing.amount += payment.amount;
                } else {
                    acc.push({
                        type,
                        count: 1,
                        amount: payment.amount
                    });
                }
                return acc;
            }, [])
        };

        return res.json({
            success: true,
            data: trends
        });
    } catch (error) {
        console.error("Error fetching system fee payment trends:", error);
        return res.status(500).json({ success: false, error: "Failed to fetch trends" });
    }
};

/**
 * Export system fee payments
 */
export const exportSystemFeePayments = async (req: Request, res: Response) => {
    try {
        const currentUser = req.user;
        if (!currentUser) {
            return res.status(401).json({ success: false, error: "Unauthorized" });
        }

        const { format = 'csv', startDate, endDate, status, companyType } = req.query;

        // Build where clause
        const whereClause: any = {
            paymentType: "SYSTEM_FEE"
        };

        if (startDate && endDate) {
            whereClause.createdAt = {
                gte: new Date(startDate as string),
                lte: new Date(endDate as string)
            };
        }

        if (status && status !== 'all') {
            whereClause.status = status;
        }

        // Note: companyType filtering would need to be implemented differently
        // since it's not a direct field on ticketPayment

        // Get payments with related data
        const payments = await prisma.ticketPayment.findMany({
            where: whereClause,
            include: {
                ticket: {
                    include: {
                        passenger: true,
                        flight: true
                    }
                },
                paidBy: {
                    select: {
                        id: true,
                        name: true,
                        email: true
                    }
                },
                receivedBy: {
                    select: {
                        id: true,
                        name: true,
                        email: true
                    }
                },
                agency: true
            },
            orderBy: { createdAt: 'desc' }
        });

        if (format === 'csv') {
            // Generate CSV
            const csvHeaders = [
                'Payment Number',
                'Company Name',
                'Company Code',
                'Company Type',
                'Amount',
                'Status',
                'Method',
                'Paid At',
                'Received At',
                'Ticket Number',
                'Passenger Name',
                'Flight Number',
                'Origin',
                'Destination',
                'Paid By',
                'Received By'
            ];

            const csvRows = payments.map(payment => [
                payment.paymentNumber,
                payment.agency?.name || 'N/A',
                payment.agency?.code || 'N/A',
                payment.agency?.type || 'N/A',
                payment.amount,
                payment.status,
                payment.method,
                payment.paidAt?.toISOString() || '',
                payment.receivedById ? 'Processed' : '',
                payment.ticket?.ticketNumber || 'N/A',
                payment.ticket?.passenger ? `${payment.ticket.passenger.firstName} ${payment.ticket.passenger.lastName}` : 'N/A',
                payment.ticket?.flight?.flightNumber || 'N/A',
                payment.ticket?.flight?.origin || 'N/A',
                payment.ticket?.flight?.destination || 'N/A',
                payment.paidBy?.name || 'N/A',
                payment.receivedBy?.name || 'N/A'
            ]);

            const csvContent = [csvHeaders, ...csvRows]
                .map(row => row.map(field => `"${field}"`).join(','))
                .join('\n');

            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', `attachment; filename="system-fee-payments-${new Date().toISOString().split('T')[0]}.csv"`);
            return res.send(csvContent);
        } else {
            // Return JSON
            return res.json({
                success: true,
                data: payments,
                meta: {
                    total: payments.length,
                    exportedAt: new Date().toISOString(),
                    filters: {
                        startDate,
                        endDate,
                        status,
                        companyType
                    }
                }
            });
        }
    } catch (error) {
        console.error("Error exporting system fee payments:", error);
        return res.status(500).json({ success: false, error: "Failed to export payments" });
    }
};

export const getSystemFeePaymentMethods = async (req: Request, res: Response) => {
    try {
        const paymentMethods = await prisma.ticketPayment.findMany({
            where: {
                paymentType: 'SYSTEM_FEE'
            },
            select: {
                method: true,
                amount: true
            }
        });

        // Group by payment method and calculate totals
        const methodBreakdown = paymentMethods.reduce((acc: any, payment) => {
            const method = payment.method || 'Unknown';
            if (!acc[method]) {
                acc[method] = { method, count: 0, total: 0 };
            }
            acc[method].count += 1;
            acc[method].total += payment.amount;
            return acc;
        }, {});

        const totalPayments = paymentMethods.length;
        const totalAmount = paymentMethods.reduce((sum, p) => sum + p.amount, 0);

        // Calculate percentages
        const methodStats = Object.values(methodBreakdown).map((method: any) => ({
            ...method,
            percentage: totalPayments > 0 ? Math.round((method.count / totalPayments) * 100) : 0
        }));

        res.json({
            success: true,
            data: {
                methods: methodStats,
                totalPayments,
                totalAmount
            }
        });
    } catch (error) {
        console.error('Error fetching payment methods:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch payment methods'
        });
    }
};
