import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TENANT_ID_METADATA } from '../decorators/tenant-id.decorator';
import type { AuthenticatedRequest } from './keycloak-auth.guard';

/**
 * Realm roles that may access any shop's data (platform staff).
 * Phase 1 may narrow this list per endpoint.
 */
export const TENANT_BYPASS_ROLES: readonly string[] = [
  'super_admin',
  'support',
];

/**
 * Blocks cross-tenant access: the shop id in the route (declared with
 * `@TenantId('shopId')`) must match the token's `shop_id` claim, unless the
 * token carries one of TENANT_BYPASS_ROLES.
 *
 * Run KeycloakAuthGuard first so the payload is attached to the request:
 * `@UseGuards(KeycloakAuthGuard, TenantGuard)`
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const tenantParamName = this.reflector.getAllAndOverride<
      string | undefined
    >(TENANT_ID_METADATA, [context.getHandler(), context.getClass()]);
    if (tenantParamName === undefined) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const payload = request.user;
    if (payload === undefined) {
      throw new UnauthorizedException(
        'Authentication must run before tenant checks',
      );
    }

    const tokenRoles = payload.realm_access?.roles ?? [];
    if (TENANT_BYPASS_ROLES.some((role) => tokenRoles.includes(role))) {
      return true;
    }

    const tokenShopId = payload.shop_id;
    if (tokenShopId === undefined || tokenShopId.length === 0) {
      throw new ForbiddenException(
        'Token has no shop context (missing shop_id claim)',
      );
    }

    // tenantParamName comes from developer-controlled @TenantId() metadata,
    // not user input, so this object access is safe.
    // eslint-disable-next-line security/detect-object-injection
    const requestedShopId = request.params[tenantParamName];
    if (requestedShopId !== tokenShopId) {
      throw new ForbiddenException('Cross-tenant access denied');
    }
    return true;
  }
}
