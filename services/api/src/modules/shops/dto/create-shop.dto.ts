import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
import { IsShopSlug } from './shop-slug.validator';

export class CreateShopDto {
  @ApiProperty({ example: 'Pawan General Store', maxLength: 200 })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @ApiProperty({ example: 'pawan-general-store', maxLength: 100 })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @IsShopSlug()
  slug!: string;

  @ApiPropertyOptional({
    example: '27AAPFU0939F1ZV',
    nullable: true,
    minLength: 15,
    maxLength: 15,
  })
  @IsOptional()
  @IsString()
  @Matches(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/)
  gstin?: string | null;

  @ApiPropertyOptional({ example: '+919876543210', nullable: true, maxLength: 20 })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string | null;

  @ApiPropertyOptional({ example: '27', nullable: true, minLength: 2, maxLength: 2 })
  @IsOptional()
  @IsString()
  @Length(2, 2)
  @Matches(/^\d{2}$/)
  stateCode?: string | null;
}
