# API database

PostgreSQL is the source of truth for shops, users and memberships, products,
inventory balance projections, bills, payments, khata entries, and audit logs.
Amounts use `BIGINT` paise, and weights use integer grams. Inventory balances
are projections; immutable stock changes are recorded as DynamoDB ledger events.

Set `DATABASE_URL` in the environment before running Prisma commands. From the
repository root:

```sh
npm run db:generate --workspace=services/api
npm run db:migrate:dev --workspace=services/api
```

Deploy committed migrations without creating new migrations:

```sh
npm run db:migrate:deploy --workspace=services/api
```

The DynamoDB event contract is defined in
`src/modules/ledger/ledger-event.ts`. Its `shopId` and `eventId` fields match
the table partition and sort keys, and `createdAt` matches the existing
`shopId-createdAt-index` sort key. Events are append-only; `expiresAt` is
optional and expressed in Unix epoch seconds for DynamoDB TTL.
