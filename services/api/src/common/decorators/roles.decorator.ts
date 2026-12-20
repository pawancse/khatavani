import { SetMetadata, type CustomDecorator } from '@nestjs/common';
import type { ShopRole } from '@prisma/client';

export const ROLES_METADATA = 'khatavani:roles';
export const SHOP_ROLES_METADATA = 'khatavani:shop-roles';

/**
 * Declares the Keycloak realm roles allowed to access a route (any-of
 * semantics: the token must carry at least one of the listed roles).
 *
 * Authentication is global. For shop-role metadata, apply `TenantGuard` before
 * `RolesGuard` so the active membership is available.
 *
 * Example: `@Roles('shopkeeper', 'support')`
 */
export const Roles = (...roles: string[]): CustomDecorator<string> =>
  SetMetadata(ROLES_METADATA, roles);

export const ShopRoles = (...roles: ShopRole[]): CustomDecorator<string> =>
  SetMetadata(SHOP_ROLES_METADATA, roles);
