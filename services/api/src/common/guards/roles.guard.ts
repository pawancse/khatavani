import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { ShopRole } from '@prisma/client';
import { Reflector } from '@nestjs/core';
import {
  ROLES_METADATA,
  SHOP_ROLES_METADATA,
} from '../decorators/roles.decorator';
import type { AuthenticatedRequest } from './keycloak-auth.guard';
import { TENANT_BYPASS_ROLES } from './tenant.guard';

/**
 * Enforces `@Roles()` realm roles and `@ShopRoles()` membership roles.
 * Authentication is global; `TenantGuard` must precede this guard for
 * membership-role metadata.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<
      string[] | undefined
    >(ROLES_METADATA, [context.getHandler(), context.getClass()]);
    const requiredShopRoles = this.reflector.getAllAndOverride<
      ShopRole[] | undefined
    >(SHOP_ROLES_METADATA, [context.getHandler(), context.getClass()]);
    if (
      (requiredRoles === undefined || requiredRoles.length === 0) &&
      (requiredShopRoles === undefined || requiredShopRoles.length === 0)
    ) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const payload = request.user;
    if (payload === undefined) {
      throw new UnauthorizedException(
        'Authentication must run before role checks',
      );
    }

    const tokenRoles = payload.realm_access?.roles ?? [];
    const isPlatformStaff = TENANT_BYPASS_ROLES.some((role) =>
      tokenRoles.includes(role),
    );
    const hasRequiredRole =
      requiredRoles === undefined ||
      requiredRoles.length === 0 ||
      requiredRoles.some((role) => tokenRoles.includes(role));
    if (!hasRequiredRole) {
      throw new ForbiddenException(
        `Requires one of the following roles: ${requiredRoles?.join(', ')}`,
      );
    }

    if (
      !isPlatformStaff &&
      requiredShopRoles !== undefined &&
      requiredShopRoles.length > 0
    ) {
      const membership = request.shopMembership;
      if (membership === undefined) {
        throw new UnauthorizedException(
          'Tenant membership must be checked before shop role checks',
        );
      }
      if (!requiredShopRoles.includes(membership.role)) {
        throw new ForbiddenException(
          `Requires one of the following shop roles: ${requiredShopRoles.join(', ')}`,
        );
      }
    }

    return true;
  }
}
