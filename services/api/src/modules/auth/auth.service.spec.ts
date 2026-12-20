import { Test, TestingModule } from '@nestjs/testing';
import type { KeycloakTokenPayload } from '../../common/guards/keycloak-auth.guard';
import { PrismaService } from '../../database/prisma.service';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  const prisma = {
    user: {
      upsert: jest.fn(),
    },
  };

  beforeEach(async () => {
    prisma.user.upsert.mockReset();
    const module: TestingModule = await Test.createTestingModule({
      providers: [AuthService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get(AuthService);
  });

  it('creates or refreshes the database user using the verified Keycloak profile', async () => {
    const profile: KeycloakTokenPayload = {
      iss: 'https://identity.example/realms/khatavani',
      sub: 'user-123',
      exp: 1_900_000_000,
      iat: 1_899_999_000,
      email: 'shopkeeper@example.com',
      name: 'Shop Keeper',
    };
    const user = { id: 'database-user-1', keycloakSub: profile.sub };
    prisma.user.upsert.mockResolvedValue(user);

    await expect(service.syncUser(profile)).resolves.toBe(user);
    expect(prisma.user.upsert).toHaveBeenCalledWith({
      where: { keycloakSub: 'user-123' },
      update: { email: 'shopkeeper@example.com', fullName: 'Shop Keeper' },
      create: {
        keycloakSub: 'user-123',
        email: 'shopkeeper@example.com',
        fullName: 'Shop Keeper',
      },
    });
  });
});
