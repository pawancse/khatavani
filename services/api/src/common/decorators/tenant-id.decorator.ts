import { SetMetadata, type CustomDecorator } from '@nestjs/common';

export const TENANT_ID_METADATA = 'khatavani:tenant-id';

/**
 * Names the route parameter that carries the shop (tenant) id, so
 * TenantGuard can compare it against the token's `shop_id` claim.
 *
 * Requires KeycloakAuthGuard to run first, e.g.
 * `@UseGuards(KeycloakAuthGuard, TenantGuard)`.
 *
 * Example: `@Get(':shopId')` combined with `@TenantId('shopId')`
 */
export const TenantId = (paramName: string): CustomDecorator<string> =>
  SetMetadata(TENANT_ID_METADATA, paramName);
