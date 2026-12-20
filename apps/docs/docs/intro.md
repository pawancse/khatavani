# Introduction

Khatavani is a zero-hardware, GST-ready POS and local commerce platform for Indian shopkeepers. Any Android or iOS phone becomes a full POS terminal — no dedicated hardware required.

## Target segments

| Segment                       | Status                  |
| ----------------------------- | ----------------------- |
| 🛒 Kirana & Mini-Mart         | Phase 0–2 primary focus |
| 💊 Pharmacy / Chemist         | Phase 2+                |
| 🍽️ Restaurant / Café / Bakery | Phase 3+                |
| 👕 Apparel & Footwear         | Phase 3+                |

## Core capabilities

- **Offline-first billing** — bills and inventory work without internet; WatermelonDB syncs to PostgreSQL via PowerSync when connectivity returns
- **GST-ready** — all money stored as paise (integers), GST calculated with basis-point precision, GSTR-1/3B export built in
- **Khata (credit ledger)** — double-entry udhaar ledger with WhatsApp/SMS reminders
- **Multi-tenant** — a single platform serves many shops; each shop's data is completely isolated

## Non-negotiable rules

These rules are enforced by ESLint, the Reviewer Agent, and CI on every PR:

1. **Money in paise.** ₹1.50 = `150`. Zero floats on financial fields.
2. **Weights in grams.** 1.5 kg = `1500`. Zero floats on weight fields.
3. **Soft deletes only.** GST mandates 6-year archival. No hard deletes on finalized records.
4. **Invoice numbers are gapless** per shop per financial year: `KH001/2024-25/000042`.
5. **Finalized bills are immutable.** Only amendment bills — no direct updates.
6. **All secrets in AWS Parameter Store.** Never in code or committed `.env` files.
7. **Every API endpoint has OpenAPI decorators.** Enforced by CI.

## Development phases

| Phase       | Description                | Status         |
| ----------- | -------------------------- | -------------- |
| **Phase 0** | Foundation & Tooling       | ✅ Complete    |
| **Phase 1** | Core API & Data Foundation | 🔄 In Progress |
| **Phase 2** | Mobile App (React Native)  | ⏳ Pending     |
| **Phase 3** | Desktop App & CA Portal    | ⏳ Pending     |
| **Phase 4** | Local Commerce Portal      | ⏳ Pending     |
| **Phase 5** | Monitoring & Security      | ⏳ Pending     |
| **Phase 6** | Beta Launch                | ⏳ Pending     |

## Next steps

- [Getting Started](./development/getting-started.md) — set up your local dev environment
- [Architecture Decisions](./adr/index.md) — understand why key decisions were made
- [API Reference](./api/index.md) — API overview and interactive RapiDoc reference
