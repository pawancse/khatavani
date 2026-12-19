import { ShopRole } from '@prisma/client';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Shop } from '@prisma/client';
import type { KeycloakTokenPayload } from '../../common/guards/keycloak-auth.guard';
import { ROLES_METADATA, SHOP_ROLES_METADATA } from '../../common/decorators/roles.decorator';
import { PrismaService } from '../../database/prisma.service';
import type { ShopMembership } from './shop.repository';
import { CreateShopDto } from './dto/create-shop.dto';
import { ShopService } from './shop.service';
import { ShopsController } from './shops.controller';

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

const makeUser = (overrides: Partial<KeycloakTokenPayload> = {}): KeycloakTokenPayload => ({
  sub: 'user-1',
  iss: 'https://identity.example',
  exp: 0,
  iat: 0,
  ...overrides,
});

const makeMembership = (): ShopMembership =>
  ({
    shopId: 'shop-1',
    userId: 'user-1',
    role: ShopRole.SHOPKEEPER,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    user: { keycloakSub: 'user-1', email: 'a@b.com', fullName: 'A' },
  }) as unknown as ShopMembership;

describe('ShopsController', () => {
  let controller: ShopsController;
  let shops: jest.Mocked<ShopService>;

  it.each(['update', 'remove', 'addMember', 'updateMember', 'removeMember'] as const)(
    'authorizes %s using the current shop role rather than a realm role',
    (method) => {
      const handler = ShopsController.prototype[method];
      expect(Reflect.getMetadata(SHOP_ROLES_METADATA, handler)).toEqual([
        ShopRole.SHOPKEEPER,
      ]);
      expect(Reflect.getMetadata(ROLES_METADATA, handler)).toBeUndefined();
    },
  );

  beforeEach(async () => {
    const mockService: jest.Mocked<ShopService> = {
      createShop: jest.fn(),
      findMyShops: jest.fn(),
      findShop: jest.fn(),
      updateShop: jest.fn(),
      deleteShop: jest.fn(),
      findMembers: jest.fn(),
      addMember: jest.fn(),
      updateMemberRole: jest.fn(),
      removeMember: jest.fn(),
    } as unknown as jest.Mocked<ShopService>;

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ShopsController],
      providers: [
        { provide: ShopService, useValue: mockService },
        {
          provide: PrismaService,
          useValue: { shopUser: { findFirst: jest.fn() } },
        },
      ],
    }).compile();

    controller = module.get(ShopsController);
    shops = module.get(ShopService);
  });

  // ── create ────────────────────────────────────────────────────────────────
  describe('create', () => {
    it('should pass the DTO and current user to the service', async () => {
      const dto = { name: 'Corner Shop', slug: 'corner-shop' } as CreateShopDto;
      const user = makeUser();
      const shop = makeShop();
      shops.createShop.mockResolvedValue(shop);

      await expect(controller.create(dto, user)).resolves.toBe(shop);
      expect(shops.createShop.mock.calls).toEqual([[dto, user]]);
    });
  });

  // ── findMine ──────────────────────────────────────────────────────────────
  describe('findMine', () => {
    it('should return all shops for the current user', async () => {
      const shopList = [makeShop()];
      shops.findMyShops.mockResolvedValue(shopList);
      const user = makeUser();

      await expect(controller.findMine(user)).resolves.toBe(shopList);
      expect(shops.findMyShops.mock.calls).toEqual([[user]]);
    });
  });

  // ── findOne ───────────────────────────────────────────────────────────────
  describe('findOne', () => {
    it('should return the shop by id', async () => {
      const shop = makeShop();
      shops.findShop.mockResolvedValue(shop);

      await expect(controller.findOne('shop-1')).resolves.toBe(shop);
      expect(shops.findShop.mock.calls).toEqual([['shop-1']]);
    });
  });

  // ── update ────────────────────────────────────────────────────────────────
  describe('update', () => {
    it('should pass the shop id and DTO to the service', async () => {
      const shop = makeShop({ name: 'New Name' });
      shops.updateShop.mockResolvedValue(shop);

      await expect(controller.update('shop-1', { name: 'New Name' })).resolves.toBe(shop);
      expect(shops.updateShop.mock.calls).toEqual([['shop-1', { name: 'New Name' }]]);
    });
  });

  // ── remove ────────────────────────────────────────────────────────────────
  describe('remove', () => {
    it('should resolve without a return value', async () => {
      shops.deleteShop.mockResolvedValue(undefined);

      await expect(controller.remove('shop-1')).resolves.toBeUndefined();
      expect(shops.deleteShop.mock.calls).toEqual([['shop-1']]);
    });
  });

  // ── findMembers ───────────────────────────────────────────────────────────
  describe('findMembers', () => {
    it('should return the member list for the shop', async () => {
      const members = [makeMembership()];
      shops.findMembers.mockResolvedValue(members);

      await expect(controller.findMembers('shop-1')).resolves.toBe(members);
      expect(shops.findMembers.mock.calls).toEqual([['shop-1']]);
    });
  });

  // ── addMember ─────────────────────────────────────────────────────────────
  describe('addMember', () => {
    it('should pass shopId, keycloakSub and role to the service', async () => {
      const membership = makeMembership();
      shops.addMember.mockResolvedValue(membership);

      await expect(
        controller.addMember('shop-1', {
          keycloakSub: 'user-1',
          role: ShopRole.SHOPKEEPER,
        }),
      ).resolves.toBe(membership);
      expect(shops.addMember.mock.calls).toEqual([['shop-1', 'user-1', ShopRole.SHOPKEEPER]]);
    });
  });

  // ── updateMember ──────────────────────────────────────────────────────────
  describe('updateMember', () => {
    it('should pass shopId, keycloakSub and new role to the service', async () => {
      const membership = makeMembership();
      shops.updateMemberRole.mockResolvedValue(membership);

      await expect(
        controller.updateMember('shop-1', 'user-1', { role: ShopRole.CUSTOMER }),
      ).resolves.toBe(membership);
      expect(shops.updateMemberRole.mock.calls).toEqual([['shop-1', 'user-1', ShopRole.CUSTOMER]]);
    });
  });

  // ── removeMember ──────────────────────────────────────────────────────────
  describe('removeMember', () => {
    it('should resolve without a return value', async () => {
      shops.removeMember.mockResolvedValue(undefined);

      await expect(controller.removeMember('shop-1', 'user-1')).resolves.toBeUndefined();
      expect(shops.removeMember.mock.calls).toEqual([['shop-1', 'user-1']]);
    });
  });
});
