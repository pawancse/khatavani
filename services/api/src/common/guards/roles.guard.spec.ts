import type { ExecutionContext } from '@nestjs/common';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ShopRole } from '@prisma/client';
import { Reflector } from '@nestjs/core';
import { Roles, ShopRoles } from '../decorators/roles.decorator';
import { RolesGuard } from './roles.guard';
import type {
  AuthenticatedRequest,
  KeycloakTokenPayload,
} from './keycloak-auth.guard';

type GuardTestRequest = Partial<Omit<AuthenticatedRequest, 'user'>> & {
  user?: KeycloakTokenPayload | undefined;
};

function makeContext(
  request: GuardTestRequest,
  handler: unknown,
): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => handler,
    getClass: () => RolesGuard,
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  let reflector: Reflector;
  let guard: RolesGuard;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new RolesGuard(reflector);
  });

  it('should allow when no @Roles() metadata is present', () => {
    const context = makeContext({ user: undefined }, function noRoles() {});
    expect(guard.canActivate(context)).toBe(true);
  });

  it('should allow when the token carries a required role', () => {
    class Handler {
      @Roles('shopkeeper', 'support')
      handle(): void {}
    }
    const context = makeContext(
      {
        user: {
          iss: 'http://localhost:8080/realms/khatavani',
          sub: 'user-1',
          exp: 0,
          iat: 0,
          realm_access: { roles: ['shopkeeper'] },
        },
      },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );
    expect(guard.canActivate(context)).toBe(true);
  });

  it('should deny when the token lacks every required role', () => {
    class Handler {
      @Roles('super_admin')
      handle(): void {}
    }
    const context = makeContext(
      {
        user: {
          iss: 'http://localhost:8080/realms/khatavani',
          sub: 'user-1',
          exp: 0,
          iat: 0,
          realm_access: { roles: ['customer'] },
        },
      },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('should deny when authentication has not run', () => {
    class Handler {
      @Roles('shopkeeper')
      handle(): void {}
    }
    const context = makeContext(
      { user: undefined },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('should allow a super_admin token (Keycloak expands composite roles)', () => {
    class Handler {
      @Roles('shopkeeper')
      handle(): void {}
    }
    const context = makeContext(
      {
        user: {
          iss: 'http://localhost:8080/realms/khatavani',
          sub: 'user-1',
          exp: 0,
          iat: 0,
          // Keycloak expands the super_admin composite into all realm roles,
          // so a real super_admin token carries every role it composites.
          realm_access: {
            roles: [
              'super_admin',
              'shopkeeper',
              'customer',
              'ca_auditor',
              'support',
              'marketing',
              'sales',
            ],
          },
        },
      },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );
    expect(guard.canActivate(context)).toBe(true);
  });

  it('requires the assigned shop role in addition to the realm role', () => {
    class Handler {
      @Roles('shopkeeper')
      @ShopRoles(ShopRole.SHOPKEEPER)
      handle(): void {}
    }
    const context = makeContext(
      {
        user: {
          iss: 'http://localhost:8080/realms/khatavani',
          sub: 'user-1',
          exp: 0,
          iat: 0,
          realm_access: { roles: ['shopkeeper'] },
        },
        shopMembership: { shopId: 'shop-1', role: ShopRole.SHOPKEEPER },
      },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );

    expect(guard.canActivate(context)).toBe(true);
  });

  it('denies a customer membership from shopkeeper-only actions', () => {
    class Handler {
      @Roles('shopkeeper')
      @ShopRoles(ShopRole.SHOPKEEPER)
      handle(): void {}
    }
    const context = makeContext(
      {
        user: {
          iss: 'http://localhost:8080/realms/khatavani',
          sub: 'user-1',
          exp: 0,
          iat: 0,
          realm_access: { roles: ['shopkeeper'] },
        },
        shopMembership: { shopId: 'shop-1', role: ShopRole.CUSTOMER },
      },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('allows a promoted shopkeeper without a shopkeeper realm role', () => {
    class Handler {
      @ShopRoles(ShopRole.SHOPKEEPER)
      handle(): void {}
    }
    const context = makeContext(
      {
        user: {
          iss: 'http://localhost:8080/realms/khatavani',
          sub: 'user-1',
          exp: 0,
          iat: 0,
          realm_access: { roles: ['customer'] },
        },
        shopMembership: { shopId: 'shop-1', role: ShopRole.SHOPKEEPER },
      },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );
    expect(guard.canActivate(context)).toBe(true);
  });

  it('requires TenantGuard to attach membership before shop role checks', () => {
    class Handler {
      @ShopRoles(ShopRole.SHOPKEEPER)
      handle(): void {}
    }
    const context = makeContext(
      {
        user: {
          iss: 'http://localhost:8080/realms/khatavani',
          sub: 'user-1',
          exp: 0,
          iat: 0,
          realm_access: { roles: ['shopkeeper'] },
        },
      },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('does not let platform staff bypass explicitly required realm roles', () => {
    class Handler {
      @Roles('shopkeeper')
      @ShopRoles(ShopRole.SHOPKEEPER)
      handle(): void {}
    }
    const context = makeContext(
      {
        user: {
          iss: 'http://localhost:8080/realms/khatavani',
          sub: 'user-1',
          exp: 0,
          iat: 0,
          realm_access: { roles: ['support'] },
        },
        shopMembership: { shopId: 'shop-1', role: ShopRole.SHOPKEEPER },
      },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });
});
