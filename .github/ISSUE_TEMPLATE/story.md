---
name: "📖 Story"
about: "A user-facing feature with spec, API contract, and test requirements"
labels: ["story"]
---

## Story: [Title]

**Parent Epic:** #
**Branch:** `feature/KHAT-{issue-number}-short-description`

### User Story
As a **[role]**, I want to **[action]** so that **[benefit]**.

### OpenAPI Spec Snippet
```yaml
# Paste the relevant endpoint spec here before implementation begins
# Example:
# POST /api/v1/bills
# Request: { shop_id, items: [{ product_id, quantity_grams, price_paise }] }
# Response: { bill_id, invoice_number, total_paise, gst_breakup }
```

### Acceptance Criteria
- [ ]
- [ ]

### Implementation Notes
<!-- NestJS module affected, Prisma schema changes, DynamoDB tables, relevant guards -->

### Test Requirements
- [ ] Unit tests: (describe what to test)
- [ ] Integration tests: (describe what to test)
- [ ] E2E tests: (if applicable)
- [ ] Coverage target: ≥ 80%

### Demo
<!-- How will this be demonstrated when complete? Be specific. -->

### Definition of Done
- [ ] Code implemented
- [ ] Implementation checks and CI passing; final lite review handled in the final-stage ticket
- [ ] Unit tests passing (coverage ≥ 80%)
- [ ] OpenAPI documentation updated (all new endpoints decorated)
- [ ] ADR created if an architecture decision was made
- [ ] Deployed to dev environment
- [ ] Demo recorded or described in PR
