import { ApiProperty } from '@nestjs/swagger';
import { ShopRole } from '@prisma/client';
import { IsEnum, IsIn } from 'class-validator';
import { ASSIGNABLE_SHOP_ROLES } from './create-shop-membership.dto';

export class UpdateShopMembershipDto {
  @ApiProperty({ enum: ASSIGNABLE_SHOP_ROLES })
  @IsEnum(ShopRole)
  @IsIn(ASSIGNABLE_SHOP_ROLES)
  role!: ShopRole;
}
