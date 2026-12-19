import { SetMetadata, type CustomDecorator } from '@nestjs/common';

export const ROLES_METADATA = 'khatavani:roles';

/**
 * Declares the Keycloak realm roles allowed to access a route (any-of
 * semantics: the token must carry at least one of the listed roles).
 *
 * Requires KeycloakAuthGuard to run first, e.g.
 * `@UseGuards(KeycloakAuthGuard, RolesGuard)`.
 *
 * Example: `@Roles('shopkeeper', 'support')`
 */
export const Roles = (...roles: string[]): CustomDecorator<string> =>
  SetMetadata(ROLES_METADATA, roles);
