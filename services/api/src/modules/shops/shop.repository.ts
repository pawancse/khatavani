import { Injectable } from '@nestjs/common';
import { Prisma, ShopRole } from '@prisma/client';
import type { Shop } from '@prisma/client';
import type { KeycloakTokenPayload } from '../../common/guards/keycloak-auth.guard';
import { PrismaService } from '../../database/prisma.service';

type ShopFields = Pick<Prisma.ShopCreateInput, 'name' | 'slug' | 'gstin' | 'phone' | 'stateCode'>;
type ShopUpdateFields = Pick<
  Prisma.ShopUpdateInput,
  'name' | 'slug' | 'gstin' | 'phone' | 'stateCode'
>;

const membershipWithUser = {
  user: {
    select: {
      keycloakSub: true,
      email: true,
      fullName: true,
    },
  },
} satisfies Prisma.ShopUserInclude;

export type ShopMembership = Prisma.ShopUserGetPayload<{
  include: typeof membershipWithUser;
}>;

type AddMembershipResult =
  | { status: 'shop-not-found' }
  | { status: 'user-not-found' }
  | { status: 'ok'; membership: ShopMembership };

@Injectable()
export class ShopRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createShopForUser(data: ShopFields, profile: KeycloakTokenPayload): Promise<Shop> {
    return this.prisma.$transaction(async (transaction) => {
      const fullName = profile.name ?? profile.preferred_username;
      const user = await transaction.user.upsert({
        where: { keycloakSub: profile.sub },
        update: {
          ...(profile.email !== undefined ? { email: profile.email } : {}),
          ...(fullName !== undefined ? { fullName } : {}),
        },
        create: {
          keycloakSub: profile.sub,
          ...(profile.email !== undefined ? { email: profile.email } : {}),
          ...(fullName !== undefined ? { fullName } : {}),
        },
      });

      return transaction.shop.create({
        data: {
          ...data,
          memberships: {
            create: {
              role: ShopRole.SHOPKEEPER,
              user: { connect: { id: user.id } },
            },
          },
        },
      });
    });
  }

  async findShopsForUser(keycloakSub: string): Promise<Shop[]> {
    const memberships = await this.prisma.shopUser.findMany({
      where: {
        isActive: true,
        user: { keycloakSub, isActive: true, deletedAt: null },
        shop: { deletedAt: null },
      },
      select: { shop: true },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map(({ shop }) => shop);
  }

  findActiveShop(id: string): Promise<Shop | null> {
    return this.prisma.shop.findFirst({
      where: { id, deletedAt: null },
    });
  }

  async updateActiveShop(id: string, data: ShopUpdateFields): Promise<Shop | undefined> {
    const result = await this.prisma.shop.updateMany({
      where: { id, deletedAt: null },
      data,
    });
    if (result.count === 0) {
      return undefined;
    }
    return (await this.findActiveShop(id)) ?? undefined;
  }

  async softDeleteShop(id: string): Promise<boolean> {
    return this.prisma.$transaction(async (transaction) => {
      const result = await transaction.shop.updateMany({
        where: { id, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      if (result.count === 0) {
        return false;
      }
      await transaction.shopUser.updateMany({
        where: { shopId: id, isActive: true },
        data: { isActive: false },
      });
      return true;
    });
  }

  findShopMemberships(shopId: string): Promise<ShopMembership[]> {
    return this.prisma.shopUser.findMany({
      where: {
        shopId,
        isActive: true,
        user: { isActive: true, deletedAt: null },
      },
      include: membershipWithUser,
      orderBy: { createdAt: 'asc' },
    });
  }

  addShopMembership(
    shopId: string,
    keycloakSub: string,
    role: ShopRole,
  ): Promise<AddMembershipResult> {
    return this.prisma.$transaction(async (transaction) => {
      const shop = await transaction.shop.findFirst({
        where: { id: shopId, deletedAt: null },
        select: { id: true },
      });
      if (shop === null) {
        return { status: 'shop-not-found' };
      }

      const user = await transaction.user.findFirst({
        where: { keycloakSub, isActive: true, deletedAt: null },
        select: { id: true },
      });
      if (user === null) {
        return { status: 'user-not-found' };
      }

      const membership = await transaction.shopUser.upsert({
        where: { shopId_userId: { shopId, userId: user.id } },
        create: { shopId, userId: user.id, role },
        update: { role, isActive: true },
        include: membershipWithUser,
      });
      return { status: 'ok', membership };
    });
  }

  async updateShopMembership(
    shopId: string,
    keycloakSub: string,
    role: ShopRole,
  ): Promise<ShopMembership | undefined> {
    const result = await this.prisma.shopUser.updateMany({
      where: {
        shopId,
        isActive: true,
        user: { keycloakSub, isActive: true, deletedAt: null },
        shop: { deletedAt: null },
      },
      data: { role },
    });
    if (result.count === 0) {
      return undefined;
    }
    const membership = await this.prisma.shopUser.findFirst({
      where: {
        shopId,
        isActive: true,
        user: { keycloakSub, isActive: true, deletedAt: null },
      },
      include: membershipWithUser,
    });
    return membership ?? undefined;
  }

  async deactivateShopMembership(shopId: string, keycloakSub: string): Promise<boolean> {
    const result = await this.prisma.shopUser.updateMany({
      where: {
        shopId,
        isActive: true,
        user: { keycloakSub, isActive: true, deletedAt: null },
        shop: { deletedAt: null },
      },
      data: { isActive: false },
    });
    return result.count > 0;
  }
}
