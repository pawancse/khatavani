import { ApiProperty } from '@nestjs/swagger';
import { ShopRole } from '@prisma/client';

export class ShopMembershipUserDto {
  @ApiProperty({ description: 'Keycloak subject identifier' })
  keycloakSub!: string;

  @ApiProperty({ nullable: true, format: 'email' })
  email!: string | null;

  @ApiProperty({ nullable: true })
  fullName!: string | null;
}

export class ShopMembershipResponseDto {
  @ApiProperty({ format: 'uuid' })
  shopId!: string;

  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ enum: ShopRole })
  role!: ShopRole;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty({ format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: ShopMembershipUserDto })
  user!: ShopMembershipUserDto;
}
