import { ApiProperty } from '@nestjs/swagger';

export class ShopResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ maxLength: 200 })
  name!: string;

  @ApiProperty({ maxLength: 100 })
  slug!: string;

  @ApiProperty({ nullable: true, maxLength: 15 })
  gstin!: string | null;

  @ApiProperty({ nullable: true, maxLength: 20 })
  phone!: string | null;

  @ApiProperty({ nullable: true, maxLength: 2 })
  stateCode!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: Date;
}
