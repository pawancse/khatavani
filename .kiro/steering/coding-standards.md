---
inclusion: always
---

# Khatavani — Coding Standards

These standards are enforced by ESLint and CI pipeline checks. Every agent and every PR must comply.
Do not run a full code-review pass after each implementation phase or story. A lite,
one-pass review is scheduled as a separate final-stage ticket after all implementation
phases are complete.

---

## 1. Financial & Weight Precision (Non-Negotiable)

```typescript
// ✅ CORRECT — money in paise (integer)
const totalPaise: number = 15000; // ₹150.00
const gstPaise: number = Math.floor((taxableValuePaise * 1800) / 10000); // 18% GST

// ✅ CORRECT — weight in grams (integer)
const quantityGrams: number = 500; // 500g

// ❌ FORBIDDEN — no floats on financial or weight fields
const totalRupees: number = 150.0; // NEVER
const quantityKg: number = 0.5; // NEVER on storage fields

// ✅ Display-only conversion (UI layer only)
function formatRupees(paise: number): string {
  return `₹${(paise / 100).toFixed(2)}`;
}
```

**GST formula (canonical — from `packages/gst-utils`):**

```typescript
// tax_rate_bps: basis points (18% = 1800, 5% = 500, 12% = 1200, 28% = 2800)
function calculateGst(taxableValuePaise: number, taxRateBps: number): number {
  return Math.floor((taxableValuePaise * taxRateBps) / 10000);
}
```

---

## 2. Database Rules

- All money columns: `Int` (Prisma) / `INTEGER` (SQL) — never `Float`, `Decimal`, `Double`
- All weight columns: `Int` — never `Float`
- Every table has: `id`, `created_at`, `updated_at`, `deleted_at` (nullable — soft delete)
- Never `DELETE` a finalized financial record. Set `deleted_at = NOW()` only.
- Ledger events (DynamoDB) remain append-only in every environment; application
  workflows must never update or delete them.
- Infrastructure teardown protects real-user data everywhere and all dev, QA,
  staging, and production data. Only separately approved removal of isolated,
  disposable sandbox infrastructure verified to contain exclusively synthetic
  data may discard its data. Never infer ownership or data classification from
  names or tags; stop and escalate if either is uncertain.
- Bill numbers format: `{SHOP_PREFIX}/{FINANCIAL_YEAR}/{SEQUENCE}` e.g. `KH001/2024-25/000042`

```prisma
// ✅ Correct Prisma money field
model BillItem {
  id              String   @id @default(cuid())
  price_paise     Int      // ₹ stored as paise — integer only
  quantity_grams  Int      // weight stored as grams — integer only
  gst_paise       Int      // GST amount in paise
  created_at      DateTime @default(now())
  updated_at      DateTime @updatedAt
  deleted_at      DateTime?
}
```

---

## 3. API Design Rules

- All APIs are RESTful under `/api/v1/` prefix
- Every controller method has these NestJS decorators:
  ```typescript
  @ApiOperation({ summary: 'Brief description' })
  @ApiResponse({ status: 200, description: 'Success', type: ResponseDto })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden (wrong role or tenant)' })
  @ApiBearerAuth()
  ```
- Every DTO has `class-validator` decorators:
  ```typescript
  export class CreateBillDto {
    @IsString()
    @IsNotEmpty()
    shop_id: string;

    @IsArray()
    @ValidateNested({ each: true })
    items: BillItemDto[];
  }
  ```
- Error response shape (always consistent):
  ```json
  { "statusCode": 400, "message": "Validation failed", "error": "Bad Request" }
  ```
- Pagination: all list endpoints support `?page=1&limit=20` and return `{ data: [], total, page, limit }`

---

## 4. Tenant Isolation

Every shop-scoped endpoint must use `TenantGuard`. The `shop_id` comes from the JWT, not from the request body.

```typescript
// ✅ Correct — shop_id from JWT context
@UseGuards(KeycloakAuthGuard, TenantGuard, RolesGuard)
@Roles('shopkeeper')
@Get('bills')
async getBills(@TenantId() shopId: string): Promise<BillDto[]> {
  return this.billsService.findAll(shopId);
}

// ❌ NEVER trust shop_id from request body for data access decisions
async getBills(@Body('shop_id') shopId: string) { ... } // FORBIDDEN
```

---

## 5. Secrets & Configuration

```typescript
// ✅ Read from AWS Parameter Store via config service
const dbUrl = this.configService.get<string>('DATABASE_URL');

// ❌ NEVER — hardcoded secrets
const dbUrl = 'postgresql://user:password@host:5432/db'; // FORBIDDEN
```

- Never commit `.env` files with real values
- `.env.example` with placeholder values is allowed and encouraged
- All runtime config comes from AWS Parameter Store (injected as environment variables on EC2)

---

## 6. Branch & Commit Conventions

**Branch naming:**

```
feature/KHAT-{issue-number}-short-description
fix/KHAT-{issue-number}-short-description
chore/KHAT-{issue-number}-short-description
docs/KHAT-{issue-number}-short-description
spike/KHAT-{issue-number}-short-description
release/v{major}.{minor}.{patch}
```

**Commit message format (Conventional Commits):**

```
feat(api): add GST calculation endpoint [KHAT-42]
fix(mobile): correct paise rounding on loose items [KHAT-67]
test(api): add unit tests for billing service [KHAT-42]
docs(adr): add ADR-003 financial precision decision [KHAT-12]
chore(infra): update Docker Compose resource limits [KHAT-55]
security(api): add rate limiting to public endpoints [KHAT-88]
```

**Types:** `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `security`, `perf`

---

## 7. Logging

```typescript
// ✅ Use NestJS Logger — structured JSON output to CloudWatch
import { Logger } from '@nestjs/common';
private readonly logger = new Logger(BillingService.name);

this.logger.log('Bill created', { billId, shopId, totalPaise });
this.logger.error('GST calculation failed', { error: err.message, billId });

// ❌ NEVER use console.log in production code
console.log('bill created'); // FORBIDDEN — will fail lint
```

Never log: passwords, tokens, full card numbers, Aadhaar numbers, PAN numbers.

---

## 8. Testing Standards

- **Unit tests:** co-located in `__tests__/` or `.spec.ts` alongside the file being tested
- **Integration tests:** in `test/` at service root, using Supertest + in-memory test DB
- **Coverage threshold:** At least 80% lines and 80% branches on all `services/api/` and `packages/`
- **Changed API modules:** report and meet per-file line, branch, and function coverage for each changed controller/service/guard implementation. Include the exact targeted Jest command and the suite/test count in the implementation or PR closeout.
- **Evidence format:** state each measured file and its line/branch/function percentages; do not report only an aggregate percentage.
- **Task 8 evidence:** targeted Shop module run (`npx jest --runInBand modules/shops/shop.service.spec.ts modules/shops/shops.controller.spec.ts --coverage --collectCoverageFrom=modules/shops/shop.service.ts --collectCoverageFrom=modules/shops/shops.controller.ts`) passed 35 tests across 2 suites; `ShopService` and `ShopsController` each measured 100% lines, branches, functions, and statements.
- **Test naming:**
  ```typescript
  it('should return 403 when shopkeeper accesses another shop\'s bills', async () => { ... });
  it('should calculate 18% GST as Math.floor(taxable * 1800 / 10000)', () => { ... });
  ```
- **No `any` in test files** — type everything properly

---

## 9. File & Folder Structure (NestJS)

```
services/api/src/
├── modules/
│   ├── billing/
│   │   ├── billing.module.ts
│   │   ├── billing.controller.ts
│   │   ├── billing.service.ts
│   │   ├── billing.repository.ts
│   │   ├── dto/
│   │   │   ├── create-bill.dto.ts
│   │   │   └── bill-response.dto.ts
│   │   ├── entities/
│   │   │   └── bill.entity.ts
│   │   └── __tests__/
│   │       ├── billing.service.spec.ts
│   │       └── billing.controller.spec.ts
├── common/
│   ├── guards/
│   ├── decorators/
│   ├── interceptors/
│   ├── filters/
│   └── pipes/
├── config/
└── main.ts
```

---

## 10. React Native Standards

- Use functional components only — no class components
- State management: React Query for server state, Zustand for local UI state
- All network calls go through the API client in `apps/mobile/src/api/`
- Never call an API endpoint directly from a component — always through a service/hook
- WatermelonDB queries in `apps/mobile/src/database/` — never inline in components
- Money display: always use `formatRupees(paise)` from `packages/gst-utils` — never inline division
