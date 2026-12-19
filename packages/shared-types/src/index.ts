/**
 * Khatavani Shared Types
 * All monetary values are in paise (integer). All weights in grams (integer).
 */

// ── User Roles ────────────────────────────────────────────────────────────────
export enum UserRole {
  SHOPKEEPER = 'shopkeeper',
  CUSTOMER = 'customer',
  CA_AUDITOR = 'ca_auditor',
  SUPPORT = 'support',
  MARKETING = 'marketing',
  SALES = 'sales',
  SUPER_ADMIN = 'super_admin',
}

// ── Subscription Tiers ────────────────────────────────────────────────────────
export enum SubscriptionTier {
  FREE = 'free',
  PRO = 'pro',
  GROWTH = 'growth',
}

// ── GST Types ─────────────────────────────────────────────────────────────────
export enum GstType {
  CGST_SGST = 'cgst_sgst', // Intra-state
  IGST = 'igst',           // Inter-state
  EXEMPT = 'exempt',
}

export interface GstBreakup {
  taxableValuePaise: number;  // Integer paise
  cgstPaise: number;          // Integer paise (0 for IGST)
  sgstPaise: number;          // Integer paise (0 for IGST)
  igstPaise: number;          // Integer paise (0 for CGST/SGST)
  totalGstPaise: number;      // Integer paise
  taxRateBps: number;         // Basis points (1800 = 18%)
}

// ── Bill Types ────────────────────────────────────────────────────────────────
export enum BillStatus {
  DRAFT = 'draft',
  FINALIZED = 'finalized',
  CANCELLED = 'cancelled',
  AMENDED = 'amended',
}

export enum PaymentMethod {
  CASH = 'cash',
  UPI = 'upi',
  CARD = 'card',
  CREDIT = 'credit',  // Khata / udhaar
}

// ── Pagination ────────────────────────────────────────────────────────────────
export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
}

// ── Standard API Error ────────────────────────────────────────────────────────
export interface ApiErrorResponse {
  statusCode: number;
  message: string;
  error: string;
}
