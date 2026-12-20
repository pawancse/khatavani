import { ApiProperty } from '@nestjs/swagger';
import { ShopRole } from '@prisma/client';
import { IsEnum, IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export const ASSIGNABLE_SHOP_ROLES = [
  ShopRole.SHOPKEEPER,
  ShopRole.CUSTOMER,
  ShopRole.CA_AUDITOR,
  ShopRole.MARKETING,
  ShopRole.SALES,
] as const;

export class CreateShopMembershipDto {
  @ApiProperty({
    description: 'Keycloak subject of an existing API user',
    example: 'b6f3a5b2-6d3e-4e81-9a9f-34aab2304194',
    maxLength: 255,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  keycloakSub!: string;

  @ApiProperty({ enum: ASSIGNABLE_SHOP_ROLES })
  @IsEnum(ShopRole)
  @IsIn(ASSIGNABLE_SHOP_ROLES)
  role!: ShopRole;
}
