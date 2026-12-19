# ADR-003: Financial Data Precision — Integer Paise and Grams

**Date:** 2024-12
**Status:** Accepted
**Deciders:** Pawan (Founder / Solo Developer)
**Tags:** financial, precision, database, gst

---

## Context

A POS system handles money (prices, taxes, totals) and weights (loose items like sugar, flour, pulses) constantly. Using floating-point numbers (`float`, `double`) for these values causes rounding errors that accumulate across transactions. In India's GST regime, even a 1-paise rounding error on a tax line can cause GSTR-1 reconciliation failures and CA sign-off rejections.

---

## Decision

**All monetary values are stored and computed as paise (integer).** ₹1.50 = 150 paise.
**All weight values are stored and computed as grams (integer).** 1.5 kg = 1500 grams.

### Rules enforced across the entire codebase:

1. **Database:** No `FLOAT`, `DOUBLE`, or `DECIMAL` columns for money or weight fields. Use `INTEGER` or `BIGINT` only.
2. **TypeScript types:** Money fields typed as `number` (integer paise). A custom ESLint rule prevents float literals on money/weight fields.
3. **API contracts:** All money fields in request/response are integers in paise. The API layer converts to/from display format (₹) only at the presentation boundary.
4. **GST calculation formula:**
   ```
   tax_amount_paise = Math.floor(taxable_value_paise * tax_rate_bps / 10000)
   ```
   Where `tax_rate_bps` is the tax rate in basis points (e.g., 18% GST = 1800 bps).
5. **Rounding:** Always `Math.floor` on tax amounts (matches GSTN rounding rules). Never `Math.round`.
6. **Display only:** Convert paise to rupees (`paise / 100`) only in UI components. The conversion must be explicitly labelled (e.g., `formatRupees(paise: number): string`).
7. **Loose items:** Weight entered as grams. The reverse calculator (amount-first mode) uses integer division: `grams = Math.floor(budget_paise * 1000 / price_per_kg_paise)`.

### Prisma schema enforcement:
```prisma
model BillItem {
  price_paise      Int    // ✅ Correct
  quantity_grams   Int    // ✅ Correct
  // price_rupees  Float  // ❌ FORBIDDEN — will fail Prisma lint
}
```

---

## Consequences

**Positive:**
- Zero floating-point drift on any financial or weight computation
- GST math is deterministic and reproducible (same inputs always produce same output)
- Passes CA audit and GSTN reconciliation without manual corrections
- Simpler to reason about: "this field is always an integer number of paise"

**Negative:**
- UI layer must always divide by 100 for display — a discipline the team (and AI agents) must maintain
- Developers unfamiliar with paise convention may introduce bugs — mitigated by ESLint rule and type aliases

## Implementation Checklist

- [ ] Custom ESLint rule added: no float literals assigned to fields ending in `_paise` or `_grams`
- [ ] `gst-utils` package contains the canonical `calculateGst(taxableValuePaise, taxRateBps)` function
- [ ] `formatRupees(paise: number): string` utility in `gst-utils`
- [ ] Prisma schema lint step in CI verifies no FLOAT/DOUBLE columns on money/weight fields
- [ ] CA sign-off on GST math against GSTN sample invoices (before Phase 1 go-live)

## References

- GSTN e-invoice schema: https://einvoice1.gst.gov.in/Others/Docs
- CBIC CGST rules on rounding: Rule 35, CGST Rules 2017
