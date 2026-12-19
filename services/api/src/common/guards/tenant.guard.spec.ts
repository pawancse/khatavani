import type { ExecutionContext } from '@nestjs/common';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TenantId } from '../decorators/tenant-id.decorator';
import { TenantGuard } from './tenant.guard';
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
    getClass: () => TenantGuard,
  } as unknown as ExecutionContext;
}

function tokenPayload(overrides: Record<string, unknown> = {}): KeycloakTokenPayload {
  return {
    iss: 'http://localhost:8080/realms/khatavani',
    sub: 'user-1',
    exp: 0,
    iat: 0,
    realm_access: { roles: ['shopkeeper'] },
    shop_id: 'shop-1',
    ...overrides,
  };
}

describe('TenantGuard', () => {
  let reflector: Reflector;
  let guard: TenantGuard;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new TenantGuard(reflector);
  });

  it('should allow when no @TenantId() metadata is present', () => {
    const context = makeContext(
      { user: tokenPayload(), params: {} },
      function noTenant() {},
    );
    expect(guard.canActivate(context)).toBe(true);
  });

  it('should allow when the route shop id matches the token shop_id', () => {
    class Handler {
      @TenantId('shopId')
      handle(): void {}
    }
    const context = makeContext(
      { user: tokenPayload(), params: { shopId: 'shop-1' } },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );
    expect(guard.canActivate(context)).toBe(true);
  });

  it('should deny cross-tenant access', () => {
    class Handler {
      @TenantId('shopId')
      handle(): void {}
    }
    const context = makeContext(
      { user: tokenPayload(), params: { shopId: 'shop-2' } },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('should deny when the token has no shop_id claim', () => {
    class Handler {
      @TenantId('shopId')
      handle(): void {}
    }
    const context = makeContext(
      { user: tokenPayload({ shop_id: undefined }), params: { shopId: 'shop-1' } },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('should allow a support token to access any shop', () => {
    class Handler {
      @TenantId('shopId')
      handle(): void {}
    }
    const context = makeContext(
      {
        user: tokenPayload({
          realm_access: { roles: ['support'] },
          shop_id: undefined,
        }),
        params: { shopId: 'shop-2' },
      },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );
    expect(guard.canActivate(context)).toBe(true);
  });

  it('should allow a super_admin token to access any shop', () => {
    class Handler {
      @TenantId('shopId')
      handle(): void {}
    }
    const context = makeContext(
      {
        user: tokenPayload({
          realm_access: { roles: ['super_admin'] },
          shop_id: undefined,
        }),
        params: { shopId: 'shop-2' },
      },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );
    expect(guard.canActivate(context)).toBe(true);
  });

  it('should deny when authentication has not run', () => {
    class Handler {
      @TenantId('shopId')
      handle(): void {}
    }
    const context = makeContext(
      { user: undefined, params: { shopId: 'shop-1' } },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });
});
