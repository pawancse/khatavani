import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ShopRole } from '@prisma/client';
import type { Shop } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles, ShopRoles } from '../../common/decorators/roles.decorator';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import type { KeycloakTokenPayload } from '../../common/guards/keycloak-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { TenantGuard } from '../../common/guards/tenant.guard';
import { CreateShopMembershipDto } from './dto/create-shop-membership.dto';
import { CreateShopDto } from './dto/create-shop.dto';
import { ShopMembershipResponseDto } from './dto/shop-membership-response.dto';
import { ShopResponseDto } from './dto/shop-response.dto';
import { UpdateShopMembershipDto } from './dto/update-shop-membership.dto';
import { UpdateShopDto } from './dto/update-shop.dto';
import type { ShopMembership } from './shop.repository';
import { ShopService } from './shop.service';

const SHOP_ADMIN_ROLES = ['shopkeeper', 'support', 'super_admin'];

@ApiTags('shops')
@ApiBearerAuth()
@UseGuards(TenantGuard, RolesGuard)
@Controller('shops')
export class ShopsController {
  constructor(private readonly shops: ShopService) {}

  @Post()
  @Roles(...SHOP_ADMIN_ROLES)
  @ApiOperation({ summary: 'Create a shop and add the current user as owner' })
  @ApiCreatedResponse({ type: ShopResponseDto })
  @ApiBadRequestResponse({ description: 'Shop details are invalid' })
  @ApiConflictResponse({ description: 'Slug or GSTIN is already in use' })
  @ApiForbiddenResponse({ description: 'A shop administrator role is required' })
  @ApiUnauthorizedResponse({ description: 'A valid bearer token is required' })
  create(@Body() data: CreateShopDto, @CurrentUser() user: KeycloakTokenPayload): Promise<Shop> {
    return this.shops.createShop(data, user);
  }

  @Get()
  @ApiOperation({ summary: 'List shops the current user belongs to' })
  @ApiOkResponse({ type: ShopResponseDto, isArray: true })
  @ApiUnauthorizedResponse({ description: 'A valid bearer token is required' })
  findMine(@CurrentUser() user: KeycloakTokenPayload): Promise<Shop[]> {
    return this.shops.findMyShops(user);
  }

  @Get(':shopId')
  @TenantId('shopId')
  @ApiOperation({ summary: 'Get a shop by identifier' })
  @ApiParam({ name: 'shopId', format: 'uuid' })
  @ApiOkResponse({ type: ShopResponseDto })
  @ApiBadRequestResponse({ description: 'Shop identifier is not a UUID' })
  @ApiForbiddenResponse({ description: 'Cross-tenant access is denied' })
  @ApiNotFoundResponse({ description: 'Shop not found' })
  @ApiUnauthorizedResponse({ description: 'A valid bearer token is required' })
  findOne(@Param('shopId', ParseUUIDPipe) shopId: string): Promise<Shop> {
    return this.shops.findShop(shopId);
  }

  @Patch(':shopId')
  @TenantId('shopId')
  @Roles(...SHOP_ADMIN_ROLES)
  @ShopRoles(ShopRole.SHOPKEEPER)
  @ApiOperation({ summary: 'Update shop details' })
  @ApiParam({ name: 'shopId', format: 'uuid' })
  @ApiOkResponse({ type: ShopResponseDto })
  @ApiBadRequestResponse({ description: 'Shop identifier or details are invalid' })
  @ApiConflictResponse({ description: 'Slug or GSTIN is already in use' })
  @ApiForbiddenResponse({ description: 'Shop access or role is insufficient' })
  @ApiNotFoundResponse({ description: 'Shop not found' })
  @ApiUnauthorizedResponse({ description: 'A valid bearer token is required' })
  update(
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @Body() data: UpdateShopDto,
  ): Promise<Shop> {
    return this.shops.updateShop(shopId, data);
  }

  @Delete(':shopId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @TenantId('shopId')
  @Roles(...SHOP_ADMIN_ROLES)
  @ShopRoles(ShopRole.SHOPKEEPER)
  @ApiOperation({ summary: 'Archive a shop and deactivate its memberships' })
  @ApiParam({ name: 'shopId', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Shop archived' })
  @ApiBadRequestResponse({ description: 'Shop identifier is not a UUID' })
  @ApiForbiddenResponse({ description: 'Shop access or role is insufficient' })
  @ApiNotFoundResponse({ description: 'Shop not found' })
  @ApiUnauthorizedResponse({ description: 'A valid bearer token is required' })
  async remove(@Param('shopId', ParseUUIDPipe) shopId: string): Promise<void> {
    await this.shops.deleteShop(shopId);
  }

  @Get(':shopId/members')
  @TenantId('shopId')
  @ApiOperation({ summary: 'List active shop memberships' })
  @ApiParam({ name: 'shopId', format: 'uuid' })
  @ApiOkResponse({ type: ShopMembershipResponseDto, isArray: true })
  @ApiBadRequestResponse({ description: 'Shop identifier is not a UUID' })
  @ApiForbiddenResponse({ description: 'Cross-tenant access is denied' })
  @ApiNotFoundResponse({ description: 'Shop not found' })
  @ApiUnauthorizedResponse({ description: 'A valid bearer token is required' })
  findMembers(@Param('shopId', ParseUUIDPipe) shopId: string): Promise<ShopMembership[]> {
    return this.shops.findMembers(shopId);
  }

  @Post(':shopId/members')
  @TenantId('shopId')
  @Roles(...SHOP_ADMIN_ROLES)
  @ShopRoles(ShopRole.SHOPKEEPER)
  @ApiOperation({ summary: 'Add or reactivate a user membership' })
  @ApiParam({ name: 'shopId', format: 'uuid' })
  @ApiCreatedResponse({ type: ShopMembershipResponseDto })
  @ApiBadRequestResponse({ description: 'Membership details are invalid' })
  @ApiForbiddenResponse({ description: 'Shop access or role is insufficient' })
  @ApiNotFoundResponse({ description: 'Shop or user not found' })
  @ApiUnauthorizedResponse({ description: 'A valid bearer token is required' })
  addMember(
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @Body() data: CreateShopMembershipDto,
  ): Promise<ShopMembership> {
    return this.shops.addMember(shopId, data.keycloakSub, data.role);
  }

  @Patch(':shopId/members/:keycloakSub')
  @TenantId('shopId')
  @Roles(...SHOP_ADMIN_ROLES)
  @ShopRoles(ShopRole.SHOPKEEPER)
  @ApiOperation({ summary: 'Change a shop member role' })
  @ApiParam({ name: 'shopId', format: 'uuid' })
  @ApiParam({ name: 'keycloakSub', description: 'Keycloak subject identifier' })
  @ApiOkResponse({ type: ShopMembershipResponseDto })
  @ApiBadRequestResponse({ description: 'Shop identifier is not a UUID' })
  @ApiForbiddenResponse({ description: 'Shop access or role is insufficient' })
  @ApiNotFoundResponse({ description: 'Active shop membership not found' })
  @ApiUnauthorizedResponse({ description: 'A valid bearer token is required' })
  updateMember(
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @Param('keycloakSub') keycloakSub: string,
    @Body() data: UpdateShopMembershipDto,
  ): Promise<ShopMembership> {
    return this.shops.updateMemberRole(shopId, keycloakSub, data.role);
  }

  @Delete(':shopId/members/:keycloakSub')
  @HttpCode(HttpStatus.NO_CONTENT)
  @TenantId('shopId')
  @Roles(...SHOP_ADMIN_ROLES)
  @ShopRoles(ShopRole.SHOPKEEPER)
  @ApiOperation({ summary: 'Deactivate a shop membership' })
  @ApiParam({ name: 'shopId', format: 'uuid' })
  @ApiParam({ name: 'keycloakSub', description: 'Keycloak subject identifier' })
  @ApiNoContentResponse({ description: 'Membership deactivated' })
  @ApiBadRequestResponse({ description: 'Shop identifier is not a UUID' })
  @ApiForbiddenResponse({ description: 'Shop access or role is insufficient' })
  @ApiNotFoundResponse({ description: 'Active shop membership not found' })
  @ApiUnauthorizedResponse({ description: 'A valid bearer token is required' })
  async removeMember(
    @Param('shopId', ParseUUIDPipe) shopId: string,
    @Param('keycloakSub') keycloakSub: string,
  ): Promise<void> {
    await this.shops.removeMember(shopId, keycloakSub);
  }
}
