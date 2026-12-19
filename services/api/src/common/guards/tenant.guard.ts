import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../database/prisma.service';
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
 * Requires an active shop membership for the route's shop id. Platform staff
 * roles may bypass this membership check.
 *
 * Run KeycloakAuthGuard first so the payload is attached to the request.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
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

    // tenantParamName comes from developer-controlled @TenantId() metadata,
    // not user input, so this object access is safe.
    // eslint-disable-next-line security/detect-object-injection
    const requestedShopId = request.params[tenantParamName];
    if (typeof requestedShopId !== 'string' || !isUUID(requestedShopId, 'all')) {
      throw new BadRequestException('Shop identifier must be a UUID');
    }

    const tokenRoles = payload.realm_access?.roles ?? [];
    if (TENANT_BYPASS_ROLES.some((role) => tokenRoles.includes(role))) {
      return true;
    }

    const membership = await this.prisma.shopUser.findFirst({
      where: {
        shopId: requestedShopId,
        isActive: true,
        user: {
          keycloakSub: payload.sub,
          isActive: true,
          deletedAt: null,
        },
        shop: { deletedAt: null },
      },
      select: { shopId: true, role: true },
    });
    if (membership === null) {
      throw new ForbiddenException('Active shop membership required');
    }

    request.shopMembership = membership;
    return true;
  }
}
