# Coding Standards

Full standards live in [`.kiro/steering/coding-standards.md`](https://github.com/khatavani-app/khatavani/blob/develop/.kiro/steering/coding-standards.md). This page summarises the rules most likely to trip up a contributor.

## Money and weight precision

```typescript
// ✅ Correct — money in paise
const totalPaise: number = 15000; // ₹150.00

// ✅ Correct — weight in grams
const quantityGrams: number = 500; // 500 g

// ❌ Forbidden
const totalRupees: number = 150.0;
const quantityKg: number = 0.5;
```

GST calculation — always use `packages/gst-utils`:

```typescript
// tax_rate_bps: 18% = 1800, 5% = 500, 12% = 1200, 28% = 2800
calculateGst(taxableValuePaise, taxRateBps) = Math.floor((taxableValuePaise * taxRateBps) / 10000);
```

## Database rules

- Money columns: `Int` in Prisma. Never `Float`, `Decimal`, or `Double`.
- Weight columns: `Int` in Prisma.
- Every table: `id`, `created_at`, `updated_at`, `deleted_at` (nullable — soft delete).
- Never hard-delete a finalized financial record.
- Ledger events (DynamoDB): append-only. No updates, no deletes, ever.

## API rules

- All endpoints under `/api/v1/`.
- Every controller method requires `@ApiOperation`, `@ApiResponse`, and `@ApiBearerAuth`.
- All DTOs require `class-validator` decorators.
- `KeycloakAuthGuard` is registered globally; shop-scoped routes apply `TenantGuard` before `RolesGuard` so membership roles are available to authorization.
- Error shape: `{ statusCode, message, error }`.

## Guard usage

```typescript
// ✅ Correct — authentication is global; tenant membership precedes role checks
@UseGuards(TenantGuard, RolesGuard)
@Roles('shopkeeper')
@ShopRoles(ShopRole.SHOPKEEPER)
@Get(':shopId/bills')
async getBills(@TenantId('shopId') shopId: string): Promise<BillDto[]> { ... }
```

## Logging

```typescript
// ✅ NestJS Logger only
private readonly logger = new Logger(BillingService.name);
this.logger.log('Bill created', { billId, shopId, totalPaise });

// ❌ console.log is banned — will fail lint
```

## Branch and commit format

Branches: `feature/KHAT-{n}-short-description`  
Commits: `feat(api): add GST calculation endpoint [KHAT-42]`

Types: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `security`, `perf`
