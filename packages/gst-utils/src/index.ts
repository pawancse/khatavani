/**
 * Khatavani GST Utilities
 *
 * All money values are in PAISE (integer). Never use floats.
 * All weight values are in GRAMS (integer). Never use floats.
 *
 * GST rate is in BASIS POINTS (bps):
 *   5%  = 500 bps
 *   12% = 1200 bps
 *   18% = 1800 bps
 *   28% = 2800 bps
 */

/**
 * Calculate GST amount in paise.
 * Uses Math.floor to match GSTN rounding rules.
 *
 * @param taxableValuePaise - Taxable value in paise (integer)
 * @param taxRateBps - Tax rate in basis points (e.g. 1800 for 18%)
 * @returns GST amount in paise (integer)
 *
 * @example
 * calculateGst(10000, 1800) // => 1800 (18% of ₹100 = ₹18)
 * calculateGst(10001, 1800) // => 1800 (floor, not round)
 */
export function calculateGst(taxableValuePaise: number, taxRateBps: number): number {
  if (!Number.isInteger(taxableValuePaise) || taxableValuePaise < 0) {
    throw new Error(`taxableValuePaise must be a non-negative integer, got: ${taxableValuePaise}`);
  }
  validateTaxRate(taxRateBps);
  return Math.floor((taxableValuePaise * taxRateBps) / 10000);
}

function validateTaxRate(taxRateBps: number): void {
  if (!Number.isInteger(taxRateBps) || taxRateBps < 0 || taxRateBps > 10000) {
    throw new Error(`taxRateBps must be an integer between 0 and 10000, got: ${taxRateBps}`);
  }
}

/**
 * Split a GST-inclusive price into taxable value and GST amount.
 *
 * @param inclusivePricePaise - GST-inclusive price in paise
 * @param taxRateBps - Tax rate in basis points
 * @returns { taxableValuePaise, gstPaise }
 */
export function splitGstInclusive(
  inclusivePricePaise: number,
  taxRateBps: number,
): { taxableValuePaise: number; gstPaise: number } {
  if (!Number.isInteger(inclusivePricePaise) || inclusivePricePaise < 0) {
    throw new Error(`inclusivePricePaise must be a non-negative integer`);
  }
  validateTaxRate(taxRateBps);
  const taxableValuePaise = Math.floor((inclusivePricePaise * 10000) / (10000 + taxRateBps));
  const gstPaise = inclusivePricePaise - taxableValuePaise;
  return { taxableValuePaise, gstPaise };
}

/**
 * Format paise as a human-readable rupee string.
 * USE ONLY in UI/display layers — never for storage or calculation.
 *
 * @param paise - Amount in paise (integer)
 * @returns Formatted string e.g. "₹150.00"
 */
export function formatRupees(paise: number): string {
  if (!Number.isInteger(paise)) {
    throw new Error(`paise must be an integer, got: ${paise}`);
  }
  return `₹${(paise / 100).toFixed(2)}`;
}

/**
 * Convert grams to a human-readable weight string.
 * USE ONLY in UI/display layers — never for storage or calculation.
 *
 * @param grams - Weight in grams (integer)
 * @returns Formatted string e.g. "1.500 kg" or "500 g"
 */
export function formatWeight(grams: number): string {
  if (!Number.isInteger(grams) || grams < 0) {
    throw new Error(`grams must be a non-negative integer, got: ${grams}`);
  }
  if (grams >= 1000) {
    return `${(grams / 1000).toFixed(3)} kg`;
  }
  return `${grams} g`;
}

/**
 * Calculate the reverse loose-item quantity:
 * Given a budget in paise and a price per kg in paise, how many grams?
 *
 * @param budgetPaise - Customer's budget in paise (integer)
 * @param pricePerKgPaise - Price per kilogram in paise (integer)
 * @returns Quantity in grams (integer, floor)
 */
export function calculateLooseItemGrams(budgetPaise: number, pricePerKgPaise: number): number {
  if (!Number.isInteger(budgetPaise) || budgetPaise <= 0) {
    throw new Error(`budgetPaise must be a positive integer`);
  }
  if (!Number.isInteger(pricePerKgPaise) || pricePerKgPaise <= 0) {
    throw new Error(`pricePerKgPaise must be a positive integer`);
  }
  return Math.floor((budgetPaise * 1000) / pricePerKgPaise);
}

/**
 * GST rate basis points constants for common Indian GST slabs.
 */
export const GST_RATES = {
  EXEMPT: 0,
  FIVE_PERCENT: 500,
  TWELVE_PERCENT: 1200,
  EIGHTEEN_PERCENT: 1800,
  TWENTY_EIGHT_PERCENT: 2800,
} as const;

export type GstRateBps = (typeof GST_RATES)[keyof typeof GST_RATES];
