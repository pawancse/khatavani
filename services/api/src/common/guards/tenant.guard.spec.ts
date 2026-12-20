import type { ExecutionContext } from '@nestjs/common';
import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ShopRole } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../../database/prisma.service';
import { TenantId } from '../decorators/tenant-id.decorator';
import { TenantGuard } from './tenant.guard';
import type {
  AuthenticatedRequest,
  KeycloakTokenPayload,
} from './keycloak-auth.guard';

const SHOP_ID = 'd9428888-122b-4b2a-8f5a-7acb3db10739';
const OTHER_SHOP_ID = '7d5133ef-21bc-49c3-b9e3-7d668942ce99';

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

function tokenPayload(
  overrides: Partial<KeycloakTokenPayload> = {},
): KeycloakTokenPayload {
  return {
    iss: 'http://localhost:8080/realms/khatavani',
    sub: 'user-1',
    exp: 0,
    iat: 0,
    realm_access: { roles: ['shopkeeper'] },
    ...overrides,
  };
}

describe('TenantGuard', () => {
  let reflector: Reflector;
  let guard: TenantGuard;
  type MembershipResult = { shopId: string; role: ShopRole } | null;
  let prisma: {
    shopUser: {
      findFirst: jest.Mock<
        Promise<MembershipResult>,
        [Prisma.ShopUserFindFirstArgs]
      >;
    };
  };

  beforeEach(() => {
    reflector = new Reflector();
    prisma = {
      shopUser: {
        findFirst: jest
          .fn<Promise<MembershipResult>, [Prisma.ShopUserFindFirstArgs]>()
          .mockResolvedValue({
          shopId: SHOP_ID,
          role: ShopRole.SHOPKEEPER,
          }),
      },
    };
    guard = new TenantGuard(reflector, prisma as unknown as PrismaService);
  });

  it('allows when no @TenantId() metadata is present', async () => {
    const context = makeContext(
      { user: tokenPayload(), params: {} },
      function noTenant() {},
    );
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(prisma.shopUser.findFirst).not.toHaveBeenCalled();
  });

  it('allows an active membership and attaches its role to the request', async () => {
    class Handler {
      @TenantId('shopId')
      handle(): void {}
    }
    const request: GuardTestRequest = {
      user: tokenPayload(),
      params: { shopId: SHOP_ID },
    };
    const context = makeContext(
      request,
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.shopMembership).toEqual({
      shopId: SHOP_ID,
      role: ShopRole.SHOPKEEPER,
    });
    const query = prisma.shopUser.findFirst.mock.calls[0]?.[0];
    expect(query?.where).toMatchObject({
      shopId: SHOP_ID,
      isActive: true,
      user: {
        keycloakSub: 'user-1',
        isActive: true,
        deletedAt: null,
      },
      shop: { deletedAt: null },
    });
  });

  it('denies access without an active membership', async () => {
    class Handler {
      @TenantId('shopId')
      handle(): void {}
    }
    prisma.shopUser.findFirst.mockResolvedValue(null);
    const context = makeContext(
      { user: tokenPayload(), params: { shopId: SHOP_ID } },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );

    await expect(guard.canActivate(context)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('denies a member from accessing a shop without membership', async () => {
    class Handler {
      @TenantId('shopId')
      handle(): void {}
    }
    prisma.shopUser.findFirst.mockResolvedValue(null);
    const context = makeContext(
      { user: tokenPayload(), params: { shopId: OTHER_SHOP_ID } },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );

    await expect(guard.canActivate(context)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('does not require a singular shop_id token claim for a valid membership', async () => {
    class Handler {
      @TenantId('shopId')
      handle(): void {}
    }
    const context = makeContext(
      { user: tokenPayload(), params: { shopId: SHOP_ID } },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );

    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('allows a support token to bypass membership checks', async () => {
    class Handler {
      @TenantId('shopId')
      handle(): void {}
    }
    const context = makeContext(
      {
        user: tokenPayload({ realm_access: { roles: ['support'] } }),
        params: { shopId: OTHER_SHOP_ID },
      },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(prisma.shopUser.findFirst).not.toHaveBeenCalled();
  });

  it('allows a super_admin token to bypass membership checks', async () => {
    class Handler {
      @TenantId('shopId')
      handle(): void {}
    }
    const context = makeContext(
      {
        user: tokenPayload({ realm_access: { roles: ['super_admin'] } }),
        params: { shopId: OTHER_SHOP_ID },
      },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(prisma.shopUser.findFirst).not.toHaveBeenCalled();
  });

  it('rejects invalid shop identifiers before querying the database', async () => {
    class Handler {
      @TenantId('shopId')
      handle(): void {}
    }
    const context = makeContext(
      { user: tokenPayload(), params: { shopId: 'not-a-uuid' } },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );

    await expect(guard.canActivate(context)).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.shopUser.findFirst).not.toHaveBeenCalled();
  });

  it('denies when authentication has not run', async () => {
    class Handler {
      @TenantId('shopId')
      handle(): void {}
    }
    const context = makeContext(
      { user: undefined, params: { shopId: SHOP_ID } },
      // eslint-disable-next-line @typescript-eslint/unbound-method
      Handler.prototype.handle,
    );

    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
