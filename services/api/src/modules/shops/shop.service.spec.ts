import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma, ShopRole } from '@prisma/client';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Shop } from '@prisma/client';
import type { KeycloakTokenPayload } from '../../common/guards/keycloak-auth.guard';
import { ShopRepository, type ShopMembership } from './shop.repository';
import { ShopService } from './shop.service';

const makeShop = (overrides: Partial<Shop> = {}): Shop =>
  ({
    id: 'shop-1',
    name: 'Corner Shop',
    slug: 'corner-shop',
    gstin: null,
    phone: null,
    stateCode: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    ...overrides,
  }) as Shop;

const makeProfile = (overrides: Partial<KeycloakTokenPayload> = {}): KeycloakTokenPayload =>
  ({
    iss: 'https://identity.example/realms/khatavani',
    sub: 'keycloak-user-1',
    exp: 1_900_000_000,
    iat: 1_899_999_000,
    ...overrides,
  }) as KeycloakTokenPayload;

const makeMembership = (overrides: Partial<ShopMembership> = {}): ShopMembership =>
  ({
    shopId: 'shop-1',
    userId: 'user-1',
    role: ShopRole.CUSTOMER,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    user: { keycloakSub: 'user-1', email: 'a@b.com', fullName: 'A' },
    ...overrides,
  }) as ShopMembership;

describe('ShopService', () => {
  let service: ShopService;
  let repository: jest.Mocked<ShopRepository>;

  beforeEach(async () => {
    const mockRepository = {
      createShopForUser: jest.fn(),
      findShopsForUser: jest.fn(),
      findActiveShop: jest.fn(),
      updateActiveShop: jest.fn(),
      softDeleteShop: jest.fn(),
      findShopMemberships: jest.fn(),
      addShopMembership: jest.fn(),
      updateShopMembership: jest.fn(),
      deactivateShopMembership: jest.fn(),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [ShopService, { provide: ShopRepository, useValue: mockRepository }],
    }).compile();
    service = module.get(ShopService);
    repository = module.get(ShopRepository);
  });

  // ── createShop ────────────────────────────────────────────────────────────
  describe('createShop', () => {
    it('should delegate to the repository and return the created shop', async () => {
      const shop = makeShop();
      repository.createShopForUser.mockResolvedValue(shop);
      const result = await service.createShop(
        { name: 'Corner Shop', slug: 'corner-shop' },
        makeProfile(),
      );
      expect(result).toBe(shop);
    });

    it('should throw ConflictException when slug or GSTIN is already taken', async () => {
      repository.createShopForUser.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );
      await expect(
        service.createShop({ name: 'Corner Shop', slug: 'corner-shop' }, makeProfile()),
      ).rejects.toThrow(ConflictException);
    });

    it('should rethrow unexpected errors unchanged', async () => {
      repository.createShopForUser.mockRejectedValue(new Error('DB down'));
      await expect(service.createShop({ name: 'x', slug: 'x' }, makeProfile())).rejects.toThrow(
        'DB down',
      );
    });
  });

  // ── findMyShops ───────────────────────────────────────────────────────────
  describe('findMyShops', () => {
    it('should return shops for the authenticated user', async () => {
      const shops = [makeShop()];
      repository.findShopsForUser.mockResolvedValue(shops);
      const result = await service.findMyShops(makeProfile({ sub: 'user-1' }));
      expect(result).toBe(shops);
      expect(repository.findShopsForUser.mock.calls).toEqual([['user-1']]);
    });
  });

  // ── findShop ──────────────────────────────────────────────────────────────
  describe('findShop', () => {
    it('should return the shop when it exists', async () => {
      const shop = makeShop();
      repository.findActiveShop.mockResolvedValue(shop);
      await expect(service.findShop('shop-1')).resolves.toBe(shop);
    });

    it('should throw NotFoundException when the shop does not exist', async () => {
      repository.findActiveShop.mockResolvedValue(null);
      await expect(service.findShop('shop-1')).rejects.toThrow(NotFoundException);
    });
  });

  // ── updateShop ────────────────────────────────────────────────────────────
  describe('updateShop', () => {
    it('should throw BadRequestException when no fields are provided', async () => {
      await expect(service.updateShop('shop-1', {})).rejects.toThrow(BadRequestException);
    });

    it('should return the updated shop', async () => {
      const shop = makeShop({ name: 'New Name' });
      repository.updateActiveShop.mockResolvedValue(shop);
      await expect(service.updateShop('shop-1', { name: 'New Name' })).resolves.toBe(shop);
    });

    it('should pass every provided field to the repository', async () => {
      const shop = makeShop();
      repository.updateActiveShop.mockResolvedValue(shop);
      await expect(
        service.updateShop('shop-1', {
          name: 'New Name',
          slug: 'new-slug',
          gstin: '27ABCDE1234F1Z5',
          phone: '9876543210',
          stateCode: '27',
        }),
      ).resolves.toBe(shop);
      expect(repository.updateActiveShop.mock.calls).toEqual([
        [
          'shop-1',
          {
            name: 'New Name',
            slug: 'new-slug',
            gstin: '27ABCDE1234F1Z5',
            phone: '9876543210',
            stateCode: '27',
          },
        ],
      ]);
    });

    it('should throw NotFoundException when the shop does not exist', async () => {
      repository.updateActiveShop.mockResolvedValue(undefined);
      await expect(service.updateShop('shop-1', { name: 'New Name' })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should also throw NotFoundException when the repository returns null', async () => {
      repository.updateActiveShop.mockResolvedValue(null as never);
      await expect(service.updateShop('shop-1', { name: 'New Name' })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw ConflictException on slug or GSTIN collision', async () => {
      repository.updateActiveShop.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );
      await expect(service.updateShop('shop-1', { slug: 'taken-slug' })).rejects.toThrow(
        ConflictException,
      );
    });

    it('should rethrow unexpected errors from updateActiveShop', async () => {
      repository.updateActiveShop.mockRejectedValue(new Error('timeout'));
      await expect(service.updateShop('shop-1', { name: 'x' })).rejects.toThrow('timeout');
    });

    it('should preserve NotFoundException thrown by updateActiveShop', async () => {
      repository.updateActiveShop.mockRejectedValue(new NotFoundException('Shop not found'));
      await expect(service.updateShop('shop-1', { name: 'x' })).rejects.toThrow(NotFoundException);
    });
  });

  // ── deleteShop ────────────────────────────────────────────────────────────
  describe('deleteShop', () => {
    it('should resolve when the shop is archived', async () => {
      repository.softDeleteShop.mockResolvedValue(true);
      await expect(service.deleteShop('shop-1')).resolves.toBeUndefined();
    });

    it('should throw NotFoundException when the shop does not exist', async () => {
      repository.softDeleteShop.mockResolvedValue(false);
      await expect(service.deleteShop('shop-1')).rejects.toThrow(NotFoundException);
    });
  });

  // ── findMembers ───────────────────────────────────────────────────────────
  describe('findMembers', () => {
    it('should return memberships when the shop exists', async () => {
      repository.findActiveShop.mockResolvedValue(makeShop());
      repository.findShopMemberships.mockResolvedValue([]);
      await expect(service.findMembers('shop-1')).resolves.toEqual([]);
    });

    it('should throw NotFoundException when the shop does not exist', async () => {
      repository.findActiveShop.mockResolvedValue(null);
      await expect(service.findMembers('shop-1')).rejects.toThrow(NotFoundException);
    });
  });

  // ── addMember ─────────────────────────────────────────────────────────────
  describe('addMember', () => {
    it('should return the membership when the add succeeds', async () => {
      const membership = makeMembership();
      repository.addShopMembership.mockResolvedValue({ status: 'ok', membership });
      await expect(service.addMember('shop-1', 'user-1', ShopRole.CUSTOMER)).resolves.toBe(
        membership,
      );
    });

    it('should throw NotFoundException when the shop is not found', async () => {
      repository.addShopMembership.mockResolvedValue({ status: 'shop-not-found' });
      await expect(service.addMember('shop-1', 'user-1', ShopRole.CUSTOMER)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw NotFoundException when the user is not found', async () => {
      repository.addShopMembership.mockResolvedValue({ status: 'user-not-found' });
      await expect(service.addMember('shop-1', 'user-1', ShopRole.CUSTOMER)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ── updateMemberRole ──────────────────────────────────────────────────────
  describe('updateMemberRole', () => {
    it('should return the updated membership', async () => {
      const membership = makeMembership({ role: ShopRole.CA_AUDITOR });
      repository.updateShopMembership.mockResolvedValue(membership);
      await expect(service.updateMemberRole('shop-1', 'user-1', ShopRole.CA_AUDITOR)).resolves.toBe(
        membership,
      );
    });

    it('should throw NotFoundException when no active membership is found', async () => {
      repository.updateShopMembership.mockResolvedValue(undefined);
      await expect(
        service.updateMemberRole('shop-1', 'user-1', ShopRole.CA_AUDITOR),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw NotFoundException when the membership result is null', async () => {
      repository.updateShopMembership.mockResolvedValue(null as never);
      await expect(
        service.updateMemberRole('shop-1', 'user-1', ShopRole.CA_AUDITOR),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ── removeMember ──────────────────────────────────────────────────────────
  describe('removeMember', () => {
    it('should resolve when the membership is deactivated', async () => {
      repository.deactivateShopMembership.mockResolvedValue(true);
      await expect(service.removeMember('shop-1', 'user-1')).resolves.toBeUndefined();
    });

    it('should throw NotFoundException when no active membership is found', async () => {
      repository.deactivateShopMembership.mockResolvedValue(false);
      await expect(service.removeMember('shop-1', 'user-1')).rejects.toThrow(NotFoundException);
    });
  });
});
