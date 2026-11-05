import { z } from 'zod';

// Complaint submission schema
export const submitComplaintSchema = z.object({
  fullName: z.string().min(2, 'Full name must be at least 2 characters'),
  passportNumber: z.string().min(1, 'Passport number is required'),
  email: z.string().email('Invalid email address'),
  phone: z.string().min(1, 'Phone number is required'),
  airline: z.string().optional(),
  flightNumber: z.string().optional(),
  dateOfIncident: z.string().optional().transform((val) => (val ? new Date(val) : undefined)),
  type: z.enum([
    'FLIGHT_DELAY',
    'FLIGHT_CANCELLATION',
    'DENIED_BOARDING',
    'BAGGAGE_DAMAGE',
    'BAGGAGE_LOSS',
    'BAGGAGE_DELAY',
    'SERVICE_QUALITY',
    'OTHER',
  ]),
  description: z.string().min(10, 'Description must be at least 10 characters'),
});

// Track complaint schema
export const trackComplaintSchema = z.object({
  complaintNumber: z.string().min(1, 'Complaint number is required'),
  lastName: z.string().min(1, 'Last name is required'),
});

// Update status schema
export const updateComplaintStatusSchema = z.object({
  status: z.enum(['SUBMITTED', 'UNDER_REVIEW', 'ACTION_TAKEN', 'RESOLVED', 'CLOSED', 'REJECTED']),
  notes: z.string().optional(),
});

// Assign complaint schema
export const assignComplaintSchema = z.object({
  officerId: z.string().min(1, 'Officer ID is required'),
  notes: z.string().optional(),
});

// Add resolution notes schema
export const addResolutionNotesSchema = z.object({
  notes: z.string().min(1, 'Notes are required'),
});

// Query parameters schema for listing complaints
export const listComplaintsQuerySchema = z.object({
  status: z
    .enum(['SUBMITTED', 'UNDER_REVIEW', 'ACTION_TAKEN', 'RESOLVED', 'CLOSED', 'REJECTED'])
    .optional(),
  type: z
    .enum([
      'FLIGHT_DELAY',
      'FLIGHT_CANCELLATION',
      'DENIED_BOARDING',
      'BAGGAGE_DAMAGE',
      'BAGGAGE_LOSS',
      'BAGGAGE_DELAY',
      'SERVICE_QUALITY',
      'OTHER',
    ])
    .optional(),
  assignedOfficerId: z.string().optional(),
  page: z.string().optional().default('1'),
  limit: z.string().optional().default('20'),
});
