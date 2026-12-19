import {
  calculateGst,
  splitGstInclusive,
  formatRupees,
  formatWeight,
  calculateLooseItemGrams,
  GST_RATES,
} from './index';

describe('gst-utils', () => {
  describe('calculateGst', () => {
    it('should calculate 18% GST as Math.floor(taxable * 1800 / 10000)', () => {
      expect(calculateGst(10000, 1800)).toBe(1800);
    });

    it('should use Math.floor not Math.round', () => {
      // 10001 * 1800 / 10000 = 1800.18 → floor = 1800
      expect(calculateGst(10001, 1800)).toBe(1800);
    });

    it('should calculate 5% GST correctly', () => {
      expect(calculateGst(10000, 500)).toBe(500);
    });

    it('should calculate 28% GST correctly', () => {
      expect(calculateGst(10000, 2800)).toBe(2800);
    });

    it('should return 0 for exempt items', () => {
      expect(calculateGst(10000, 0)).toBe(0);
    });

    it('should throw for negative taxable value', () => {
      expect(() => calculateGst(-100, 1800)).toThrow();
    });

    it('should throw for float taxable value', () => {
      expect(() => calculateGst(100.5, 1800)).toThrow();
    });

    it('should throw for invalid tax rate', () => {
      expect(() => calculateGst(10000, 15000)).toThrow();
    });
  });

  describe('splitGstInclusive', () => {
    it('should correctly split GST-inclusive price at 18%', () => {
      // ₹118 inclusive = ₹100 taxable + ₹18 GST
      const { taxableValuePaise, gstPaise } = splitGstInclusive(11800, 1800);
      expect(taxableValuePaise).toBe(10000);
      expect(gstPaise).toBe(1800);
    });

    it('should ensure taxable + gst = inclusive price', () => {
      const inclusive = 15000;
      const { taxableValuePaise, gstPaise } = splitGstInclusive(inclusive, 1800);
      expect(taxableValuePaise + gstPaise).toBe(inclusive);
    });

    it.each([-10000, -1, 10001, 1.5, NaN, Infinity])(
      'should reject invalid tax rate %s',
      (rate) => {
        expect(() => splitGstInclusive(10000, rate)).toThrow('taxRateBps');
      },
    );

    it.each([0, 10000])('should accept boundary tax rate %s', (rate) => {
      const { taxableValuePaise, gstPaise } = splitGstInclusive(10000, rate);
      expect(taxableValuePaise + gstPaise).toBe(10000);
    });
  });

  describe('formatRupees', () => {
    it('should format 15000 paise as ₹150.00', () => {
      expect(formatRupees(15000)).toBe('₹150.00');
    });

    it('should format 1 paise as ₹0.01', () => {
      expect(formatRupees(1)).toBe('₹0.01');
    });

    it('should format 0 paise as ₹0.00', () => {
      expect(formatRupees(0)).toBe('₹0.00');
    });

    it('should throw for float input', () => {
      expect(() => formatRupees(100.5)).toThrow();
    });
  });

  describe('formatWeight', () => {
    it('should format 500 grams as "500 g"', () => {
      expect(formatWeight(500)).toBe('500 g');
    });

    it('should format 1500 grams as "1.500 kg"', () => {
      expect(formatWeight(1500)).toBe('1.500 kg');
    });

    it('should format 1000 grams as "1.000 kg"', () => {
      expect(formatWeight(1000)).toBe('1.000 kg');
    });
  });

  describe('calculateLooseItemGrams', () => {
    it('should calculate grams from budget and price per kg', () => {
      // ₹50 budget, ₹100/kg → 500g
      expect(calculateLooseItemGrams(5000, 10000)).toBe(500);
    });

    it('should use floor for fractional grams', () => {
      // ₹51 budget, ₹100/kg → 510g exactly
      expect(calculateLooseItemGrams(5100, 10000)).toBe(510);
    });

    it('should throw for zero price', () => {
      expect(() => calculateLooseItemGrams(5000, 0)).toThrow();
    });
  });

  describe('GST_RATES constants', () => {
    it('should have correct basis point values', () => {
      expect(GST_RATES.FIVE_PERCENT).toBe(500);
      expect(GST_RATES.TWELVE_PERCENT).toBe(1200);
      expect(GST_RATES.EIGHTEEN_PERCENT).toBe(1800);
      expect(GST_RATES.TWENTY_EIGHT_PERCENT).toBe(2800);
      expect(GST_RATES.EXEMPT).toBe(0);
    });
  });
});
