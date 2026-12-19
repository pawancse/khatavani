import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_METADATA } from '../decorators/roles.decorator';
import type { AuthenticatedRequest } from './keycloak-auth.guard';

/**
 * Enforces the realm roles declared with `@Roles()`. A token is granted
 * access when it carries at least one of the required roles (any-of).
 *
 * Run KeycloakAuthGuard first so the payload is attached to the request:
 * `@UseGuards(KeycloakAuthGuard, RolesGuard)`
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<
      string[] | undefined
    >(ROLES_METADATA, [context.getHandler(), context.getClass()]);
    if (requiredRoles === undefined || requiredRoles.length === 0) {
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
    const hasRequiredRole = requiredRoles.some((role) =>
      tokenRoles.includes(role),
    );
    if (!hasRequiredRole) {
      throw new ForbiddenException(
        `Requires one of the following roles: ${requiredRoles.join(', ')}`,
      );
    }
    return true;
  }
}
