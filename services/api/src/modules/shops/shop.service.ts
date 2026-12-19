import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ShopRole } from '@prisma/client';
import type { Shop } from '@prisma/client';
import type { KeycloakTokenPayload } from '../../common/guards/keycloak-auth.guard';
import type { CreateShopDto } from './dto/create-shop.dto';
import type { UpdateShopDto } from './dto/update-shop.dto';
import { ShopRepository, type ShopMembership } from './shop.repository';

@Injectable()
export class ShopService {
  constructor(private readonly repository: ShopRepository) {}

  async createShop(data: CreateShopDto, profile: KeycloakTokenPayload): Promise<Shop> {
    try {
      return await this.repository.createShopForUser(data, profile);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('A shop with this slug or GSTIN already exists');
      }
      throw error;
    }
  }

  findMyShops(profile: KeycloakTokenPayload): Promise<Shop[]> {
    return this.repository.findShopsForUser(profile.sub);
  }

  async findShop(shopId: string): Promise<Shop> {
    const shop = await this.repository.findActiveShop(shopId);
    if (shop === null) {
      throw new NotFoundException('Shop not found');
    }
    return shop;
  }

  async updateShop(shopId: string, data: UpdateShopDto): Promise<Shop> {
    const updateData: Pick<
      Prisma.ShopUpdateInput,
      'name' | 'slug' | 'gstin' | 'phone' | 'stateCode'
    > = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.slug !== undefined) updateData.slug = data.slug;
    if (data.gstin !== undefined) updateData.gstin = data.gstin;
    if (data.phone !== undefined) updateData.phone = data.phone;
    if (data.stateCode !== undefined) updateData.stateCode = data.stateCode;
    if (Object.keys(updateData).length === 0) {
      throw new BadRequestException('At least one shop field must be provided');
    }

    try {
      const shop = await this.repository.updateActiveShop(shopId, updateData);
      if (shop === null || shop === undefined) {
        throw new NotFoundException('Shop not found');
      }
      return shop;
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      if (isUniqueConstraintError(error)) {
        throw new ConflictException('A shop with this slug or GSTIN already exists');
      }
      throw error;
    }
  }

  async deleteShop(shopId: string): Promise<void> {
    if (!(await this.repository.softDeleteShop(shopId))) {
      throw new NotFoundException('Shop not found');
    }
  }

  async findMembers(shopId: string): Promise<ShopMembership[]> {
    await this.findShop(shopId);
    return this.repository.findShopMemberships(shopId);
  }

  async addMember(shopId: string, keycloakSub: string, role: ShopRole): Promise<ShopMembership> {
    const result = await this.repository.addShopMembership(shopId, keycloakSub, role);
    if (result.status === 'shop-not-found') {
      throw new NotFoundException('Shop not found');
    }
    if (result.status === 'user-not-found') {
      throw new NotFoundException('User not found');
    }
    return result.membership;
  }

  async updateMemberRole(
    shopId: string,
    keycloakSub: string,
    role: ShopRole,
  ): Promise<ShopMembership> {
    const membership = await this.repository.updateShopMembership(shopId, keycloakSub, role);
    if (membership === undefined || membership === null) {
      throw new NotFoundException('Active shop membership not found');
    }
    return membership;
  }

  async removeMember(shopId: string, keycloakSub: string): Promise<void> {
    if (!(await this.repository.deactivateShopMembership(shopId, keycloakSub))) {
      throw new NotFoundException('Active shop membership not found');
    }
  }
}

function isUniqueConstraintError(error: unknown): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
