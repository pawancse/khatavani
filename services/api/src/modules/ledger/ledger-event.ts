export type InventoryLedgerEventType =
  'STOCK_RECEIVED' | 'STOCK_ADJUSTED' | 'SALE' | 'SALE_RETURN' | 'WASTAGE';

interface InventoryLedgerEventBase {
  /** DynamoDB partition key; matches the provisioned table key. */
  shopId: string;
  /** DynamoDB sort key. Use a unique ID; query chronology via the createdAt GSI. */
  eventId: string;
  eventType: InventoryLedgerEventType;
  productId: string;
  occurredAt: string;
  /** ISO-8601 timestamp used as the shopId-createdAt-index sort key. */
  createdAt: string;
  actorId?: string;
  billId?: string;
  idempotencyKey: string;
  source: 'api' | 'offline_sync';
  metadata?: Record<string, string | number | boolean | null>;
  /** Optional DynamoDB TTL value in Unix epoch seconds; omit for retained events. */
  expiresAt?: number;
}

/** Quantity deltas are signed integer values; positive adds stock, negative removes it. */
export type LedgerEvent =
  | (InventoryLedgerEventBase & {
      trackingMode: 'UNITS';
      quantityDeltaUnits: number;
      quantityDeltaGrams?: never;
    })
  | (InventoryLedgerEventBase & {
      trackingMode: 'GRAMS';
      quantityDeltaGrams: number;
      quantityDeltaUnits?: never;
    });
