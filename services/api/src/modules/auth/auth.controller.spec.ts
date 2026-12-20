import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import type { KeycloakTokenPayload } from '../../common/guards/keycloak-auth.guard';
import { AuthService } from './auth.service';

describe('AuthController', () => {
  let controller: AuthController;
  const auth = {
    syncUser: jest.fn(),
  };

  beforeEach(async () => {
    auth.syncUser.mockClear();
    auth.syncUser.mockResolvedValue({ id: 'database-user-1' });
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: auth }],
    }).compile();
    controller = module.get(AuthController);
  });

  it('syncs and returns the authenticated user profile without exposing other token claims', async () => {
    const user: KeycloakTokenPayload = {
      iss: 'https://identity.example/realms/khatavani',
      sub: 'user-123',
      exp: 1_900_000_000,
      iat: 1_899_999_000,
      email: 'shopkeeper@example.com',
      preferred_username: 'shopkeeper',
      realm_access: { roles: ['shopkeeper'] },
      shop_id: 'shop-123',
    };

    await expect(controller.getCurrentUser(user)).resolves.toEqual({
      id: 'database-user-1',
      sub: 'user-123',
      email: 'shopkeeper@example.com',
      username: 'shopkeeper',
      roles: ['shopkeeper'],
      shopId: 'shop-123',
    });
    expect(auth.syncUser).toHaveBeenCalledWith(user);
  });

  it('returns an empty role list when the token has no realm roles', async () => {
    const user: KeycloakTokenPayload = {
      iss: 'https://identity.example/realms/khatavani',
      sub: 'user-123',
      exp: 1_900_000_000,
      iat: 1_899_999_000,
    };

    await expect(controller.getCurrentUser(user)).resolves.toEqual({
      id: 'database-user-1',
      sub: 'user-123',
      roles: [],
    });
  });
});
